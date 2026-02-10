from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import time
from datetime import datetime, timezone
from typing import Literal

import praw
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

load_dotenv()

app = FastAPI(title="Idea Radar API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DEFAULT_SUBREDDITS = [
    "SomebodyMakeThis",
    "SideProject",
    "InternetIsBeautiful",
    "Entrepreneur",
]
SORTS = {"relevance", "new", "top", "comments"}
PERIODS = {"day", "week", "month", "year", "all"}


class SearchRequest(BaseModel):
    query: str = Field(default="", max_length=200)
    subreddits: list[str] = Field(default_factory=lambda: DEFAULT_SUBREDDITS.copy())
    period: Literal["day", "week", "month", "year", "all"] = "month"
    sort: Literal["relevance", "new", "top", "comments"] = "relevance"
    limit: int = Field(default=25, ge=5, le=100)


class AnalyzeRequest(BaseModel):
    posts: list[dict] = Field(min_length=1, max_length=30)
    query: str = ""


def reddit_client() -> praw.Reddit:
    required = (
        os.getenv("REDDIT_CLIENT_ID"),
        os.getenv("REDDIT_CLIENT_SECRET"),
        os.getenv("REDDIT_USER_AGENT"),
    )
    if not all(required):
        raise HTTPException(
            status_code=503,
            detail="Reddit OAuth is not configured. Check the local .env file.",
        )
    return praw.Reddit(
        client_id=required[0],
        client_secret=required[1],
        user_agent=required[2],
    )


@app.get("/api/health")
async def health() -> dict:
    return {
        "status": "ok",
        "redditConfigured": all(
            os.getenv(key)
            for key in (
                "REDDIT_CLIENT_ID",
                "REDDIT_CLIENT_SECRET",
                "REDDIT_USER_AGENT",
            )
        ),
        "opencodeAvailable": shutil.which("opencode") is not None,
        "opencodeModel": os.getenv("OPENCODE_MODEL", "openai/gpt-6-luna-fast"),
    }


@app.get("/api/subreddits")
async def subreddits() -> dict:
    return {"items": DEFAULT_SUBREDDITS}


@app.get("/api/subreddits/search")
def search_subreddits(q: str = Query(min_length=2, max_length=40)) -> dict:
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(status_code=422, detail="Enter at least two characters.")
    try:
        matches = reddit_client().subreddits.search_by_name(
            query,
            include_nsfw=False,
            exact=False,
        )
        return {
            "items": [
                {
                    "name": subreddit.display_name,
                }
                for subreddit in matches[:10]
            ]
        }
    except Exception as error:
        raise HTTPException(
            status_code=502,
            detail=f"Reddit subreddit lookup failed: {error}",
        ) from error


@app.post("/api/search")
def search(request: SearchRequest) -> dict:
    client = reddit_client()
    query = request.query.strip()
    names = list(dict.fromkeys(
        re.sub(r"[^A-Za-z0-9_]", "", name.strip().removeprefix("r/"))
        for name in request.subreddits
    ))
    names = ["all"] if "all" in names else [name for name in names if name][:8]
    if not names:
        raise HTTPException(status_code=422, detail="Choose at least one subreddit.")

    results = []
    per_subreddit = max(1, min(request.limit, 100))
    for name in names:
        try:
            subreddit = client.subreddit(name)
            if query:
                listing = subreddit.search(
                    query,
                    sort=request.sort,
                    time_filter=request.period,
                    limit=per_subreddit,
                )
            elif request.sort == "new":
                listing = subreddit.new(limit=per_subreddit)
            elif request.sort in {"top", "comments"}:
                listing = subreddit.top(
                    time_filter=request.period,
                    limit=per_subreddit,
                )
            else:
                # An empty Reddit search query is unreliable; use each
                # community's hot listing for broad, keyword-free discovery.
                listing = subreddit.hot(limit=per_subreddit)
            for post in listing:
                results.append(
                    {
                        "id": post.id,
                        "subreddit": post.subreddit.display_name,
                        "title": post.title,
                        "text": post.selftext[:5000],
                        "url": f"https://www.reddit.com{post.permalink}",
                        "createdAt": datetime.fromtimestamp(
                            post.created_utc, timezone.utc
                        ).isoformat(),
                        "score": post.score,
                        "comments": post.num_comments,
                        "author": str(post.author) if post.author else "[deleted]",
                        "flair": post.link_flair_text,
                    }
                )
        except Exception as error:
            raise HTTPException(
                status_code=502,
                detail=f"Reddit search failed for r/{name}: {error}",
            ) from error

    if request.sort == "new":
        results.sort(key=lambda post: post["createdAt"], reverse=True)
    elif request.sort == "comments":
        results.sort(key=lambda post: (post["comments"], post["score"]), reverse=True)
    elif request.sort == "top":
        results.sort(key=lambda post: (post["score"], post["comments"]), reverse=True)
    else:
        results.sort(
            key=lambda post: (
                post["score"] + post["comments"],
                post["createdAt"],
            ),
            reverse=True,
        )
    return {
        "items": results[: request.limit],
        "total": len(results),
        "subreddits": names,
        "fetchedAt": datetime.now(timezone.utc).isoformat(),
    }


def parse_json_output(output: str) -> dict:
    # OpenCode's JSON mode emits newline-delimited event objects. Pull together
    # any text parts so the structured answer can be decoded independently.
    chunks = []
    for line in output.splitlines():
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            chunks.append(line)
            continue
        if event.get("type") in {"text", "text.delta"}:
            part = event.get("part", {})
            chunks.append(part.get("text", event.get("text", "")))
    text = "\n".join(chunks).strip()
    if not text:
        text = output.strip()
    match = re.search(r"\{[\s\S]*\}", text)
    if not match:
        raise ValueError("OpenCode returned no JSON object.")
    return json.loads(match.group(0))


@app.post("/api/analyze")
async def analyze(request: AnalyzeRequest) -> dict:
    executable = shutil.which("opencode")
    if not executable:
        raise HTTPException(status_code=503, detail="OpenCode CLI was not found.")

    compact_posts = [
        {
            "subreddit": post.get("subreddit"),
            "title": post.get("title"),
            "text": (post.get("text") or "")[:1600],
            "url": post.get("url"),
            "score": post.get("score"),
            "comments": post.get("comments"),
        }
        for post in request.posts
    ]
    prompt = f"""You are an evidence-first product discovery analyst.
Analyze these public Reddit posts for portfolio project opportunities.
Search query: {request.query or "(none)"}

Return ONLY valid JSON, no markdown, using this shape:
{{
  "summary": "one concise overview",
  "clusters": [
    {{
      "name": "short project name",
      "problem": "specific user pain",
      "audience": "who has this problem",
      "evidence": [{{"title":"exact source title","url":"exact source URL","subreddit":"name","score":0,"comments":0}}],
      "mvp": ["3-5 concrete build steps"],
      "portfolioAngle": "what makes the UI/engineering impressive",
      "validationPlan": ["three concrete ways to validate the riskiest assumptions before building"],
      "validationScore": 1
    }}
  ]
}}
Rules: create 2-5 distinct project opportunities; cite only supplied posts,
never invent evidence or claim demand from votes alone; validationScore is a
rough 1-5 signal, not market validation. Favor ideas buildable as a polished
React/Vue web app. Input:
{json.dumps(compact_posts, ensure_ascii=False)}
"""
    model = os.getenv("OPENCODE_MODEL", "openai/gpt-6-luna-fast")
    try:
        process = await asyncio.create_subprocess_exec(
            executable,
            "run",
            "--model",
            model,
            "--format",
            "json",
            prompt,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, stderr = await asyncio.wait_for(process.communicate(), timeout=180)
    except asyncio.TimeoutError as error:
        raise HTTPException(status_code=504, detail="OpenCode analysis timed out.") from error
    except OSError as error:
        raise HTTPException(status_code=503, detail=f"Could not start OpenCode: {error}") from error

    if process.returncode:
        detail = stderr.decode("utf-8", errors="replace")[-1200:]
        raise HTTPException(status_code=502, detail=f"OpenCode failed: {detail}")
    try:
        return parse_json_output(stdout.decode("utf-8", errors="replace"))
    except (ValueError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=502, detail=f"Could not parse OpenCode response: {error}") from error
