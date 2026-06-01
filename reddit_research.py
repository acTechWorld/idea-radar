"""Collect recent public Reddit submissions to help discover project ideas."""

import csv
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import praw
from dotenv import load_dotenv


SUBREDDITS = (
    "SideProject",
    "SomebodyMakeThis",
    "InternetIsBeautiful",
)
LOOKBACK_DAYS = 30
MAX_POSTS_PER_SUBREDDIT = 500
OUTPUT = Path("data/reddit_posts.csv")


def main() -> None:
    load_dotenv()
    client_id = os.getenv("REDDIT_CLIENT_ID")
    client_secret = os.getenv("REDDIT_CLIENT_SECRET")
    user_agent = os.getenv("REDDIT_USER_AGENT")
    if not all((client_id, client_secret, user_agent)):
        raise SystemExit(
            "Set REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET, and "
            "REDDIT_USER_AGENT in your .env file (see .env.example)."
        )

    reddit = praw.Reddit(
        client_id=client_id,
        client_secret=client_secret,
        user_agent=user_agent,
    )
    cutoff = time.time() - LOOKBACK_DAYS * 24 * 60 * 60
    posts = []

    for name in SUBREDDITS:
        subreddit = reddit.subreddit(name)
        print(f"Fetching r/{name}…")
        for post in subreddit.new(limit=MAX_POSTS_PER_SUBREDDIT):
            if post.created_utc < cutoff:
                # The listing is newest-first, so older posts can be skipped.
                break
            posts.append(
                {
                    "subreddit": name,
                    "created_utc": datetime.fromtimestamp(
                        post.created_utc, timezone.utc
                    ).isoformat(),
                    "title": post.title,
                    "selftext": post.selftext,
                    "score": post.score,
                    "num_comments": post.num_comments,
                    "url": f"https://www.reddit.com{post.permalink}",
                }
            )

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    columns = (
        "subreddit",
        "created_utc",
        "title",
        "selftext",
        "score",
        "num_comments",
        "url",
    )
    with OUTPUT.open("w", newline="", encoding="utf-8") as csvfile:
        writer = csv.DictWriter(csvfile, fieldnames=columns)
        writer.writeheader()
        writer.writerows(posts)

    print(f"Saved {len(posts)} posts from the last {LOOKBACK_DAYS} days to {OUTPUT}.")


if __name__ == "__main__":
    main()
