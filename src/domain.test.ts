import { beforeEach, describe, expect, it } from "vitest";
import {
  clusterSignals,
  createSavedOpportunity,
  filterSignals,
  normalizeSubreddits,
  periodLabel,
  rankSignals,
  readStorage,
  relativeTime,
  savedPostSelection,
  toCsv,
  toMarkdown,
  toggleSavedPost,
  updateSavedOpportunity,
  upsertSearchRecord,
} from "./domain";
import type { Opportunity, SavedOpportunity, SearchRecord, Signal } from "./domain";

const signal = (id: string, score: number, comments: number, createdAt: string): Signal => ({
  id,
  subreddit: "SomebodyMakeThis",
  title: `Idea ${id}`,
  text: "A specific user problem",
  url: `https://reddit.com/${id}`,
  createdAt,
  score,
  comments,
  author: "builder",
});

const opportunity: Opportunity = {
  name: "Grocery route planner",
  problem: "Finding items in a store takes too long.",
  audience: "Busy shoppers",
  evidence: [{
    title: "Supermarket Navi",
    url: "https://reddit.com/supermarket",
    subreddit: "SomebodyMakeThis",
    score: 9,
    comments: 15,
  }],
  mvp: ["Create a list", "Map items to aisles"],
  portfolioAngle: "Interactive store map and route planner.",
  validationScore: 2,
  validationPlan: ["Interview three shoppers", "Test a clickable map"],
};

describe("Signal Found domain rules", () => {
  beforeEach(() => localStorage.clear());

  it("reads missing, valid, and corrupted browser storage safely", () => {
    expect(readStorage("missing", ["fallback"])).toEqual(["fallback"]);
    localStorage.setItem("saved", '["one","two"]');
    expect(readStorage("saved", [])).toEqual(["one", "two"]);
    localStorage.setItem("broken", "{not-json");
    expect(readStorage("broken", ["safe"])).toEqual(["safe"]);
  });

  it("normalizes Reddit community names and removes duplicates or blanks", () => {
    expect(normalizeSubreddits(["r/SideProject", "SideProject", " /bad name ", "r/", ""])).toEqual([
      "SideProject", "badname",
    ]);
  });

  it("adds and removes saved posts without mutating the existing list", () => {
    const first = signal("one", 2, 1, "2026-12-01T00:00:00Z");
    const second = signal("two", 4, 3, "2026-12-02T00:00:00Z");
    const original = [first];
    expect(toggleSavedPost(original, second)).toEqual([first, second]);
    expect(toggleSavedPost(original, first)).toEqual([]);
    expect(original).toEqual([first]);
    expect(savedPostSelection([first, second], ["two"])).toEqual([second]);
  });

  it("ranks signals by recency, points, comments, and combined relevance", () => {
    const posts = [
      signal("old-high", 10, 1, "2026-12-01T00:00:00Z"),
      signal("new-low", 1, 2, "2026-12-03T00:00:00Z"),
      signal("comment-heavy", 4, 20, "2026-12-02T00:00:00Z"),
    ];
    expect(rankSignals(posts, "new").map((post) => post.id)).toEqual(["new-low", "comment-heavy", "old-high"]);
    expect(rankSignals(posts, "top")[0].id).toBe("old-high");
    expect(rankSignals(posts, "comments")[0].id).toBe("comment-heavy");
    expect(rankSignals(posts, "relevance")[0].id).toBe("comment-heavy");
    expect(rankSignals(posts, "relevance")).not.toBe(posts);
    const tied = [
      signal("older-tie", 5, 5, "2026-12-01T00:00:00Z"),
      signal("newer-tie", 5, 5, "2026-12-03T00:00:00Z"),
    ];
    expect(rankSignals(tied, "top").map((post) => post.id)).toEqual(["newer-tie", "older-tie"]);
    expect(rankSignals(tied, "comments").map((post) => post.id)).toEqual(["newer-tie", "older-tie"]);
    expect(rankSignals(tied, "relevance").map((post) => post.id)).toEqual(["newer-tie", "older-tie"]);
  });

  it("filters signals by reply count, age, and seen state", () => {
    const fresh = signal("fresh", 5, 25, "2026-12-10T00:00:00Z");
    const old = signal("old", 3, 100, "2026-10-01T00:00:00Z");
    const invalid = signal("invalid", 8, 50, "not-a-date");
    expect(filterSignals([fresh, old, invalid], {
      minComments: 20, maxAgeDays: 7, hideSeen: false, seenIds: [], now: Date.parse("2026-12-11T00:00:00Z"),
    })).toEqual([fresh]);
    expect(filterSignals([fresh, old], {
      minComments: 0, maxAgeDays: null, hideSeen: true, seenIds: ["fresh"],
    })).toEqual([old]);
    expect(filterSignals([fresh], {
      minComments: 30, maxAgeDays: null, hideSeen: false, seenIds: [],
    })).toEqual([]);
    expect(filterSignals([invalid], {
      minComments: 0, maxAgeDays: 30, hideSeen: false, seenIds: [], now: Date.now(),
    })).toEqual([]);
  });

  it("groups repeated wording and keeps post and community evidence", () => {
    const first = { ...signal("one", 8, 5, "2026-12-10T00:00:00Z"), title: "Shared parking spots for city drivers", subreddit: "Cities" };
    const second = { ...signal("two", 3, 9, "2026-12-09T00:00:00Z"), title: "Shared parking spaces for city drivers", subreddit: "SideProject" };
    const unrelated = { ...signal("three", 1, 0, "2026-12-08T00:00:00Z"), title: "Weekly recipes for better baking" };
    expect(clusterSignals([first, second, unrelated])).toEqual([{
      key: "city · drivers · parking",
      posts: [first, second],
      subreddits: ["Cities", "SideProject"],
      commonTerms: ["city", "drivers", "parking"],
    }]);
    expect(clusterSignals([unrelated])).toEqual([]);
  });

  it("deduplicates search history, preserves saved searches, and caps recents", () => {
    const record = (id: string, saved = false): SearchRecord => ({
      id, query: `topic ${id}`, period: "month", sort: "top", subreddits: ["All"],
      saved, searchedAt: `2026-12-${id.padStart(2, "0")}T00:00:00Z`,
    });
    const first = record("1");
    const second = record("2");
    const third = record("3");
    expect(upsertSearchRecord([first], { ...first, id: "updated", saved: false })).toEqual([
      { ...first, id: "updated" },
    ]);
    const capped = upsertSearchRecord([first, second], third, 1);
    expect(capped.map((item) => item.id)).toEqual(["3"]);
    const saved = upsertSearchRecord([{ ...first, saved: true }], { ...first, id: "again" });
    expect(saved[0]).toMatchObject({ id: "again", saved: true });
  });

  it("creates a backlog brief and only updates the selected brief", () => {
    const saved = createSavedOpportunity(opportunity, () => "generated-id");
    expect(saved).toMatchObject({
      id: "generated-id",
      stage: "Backlog",
      note: "",
      validationChecks: { "Interview three shoppers": false, "Test a clickable map": false },
    });
    const other: SavedOpportunity = { ...saved, id: "other-id", name: "Other" };
    expect(updateSavedOpportunity([saved, other], saved.id, {
      stage: "Building",
      note: "Test the aisle editor",
      validationChecks: { "Interview three shoppers": true, "Test a clickable map": false },
    })).toEqual([
      { ...saved, stage: "Building", note: "Test the aisle editor", validationChecks: { "Interview three shoppers": true, "Test a clickable map": false } },
      other,
    ]);
    expect(updateSavedOpportunity([saved], "missing", { stage: "Shipped" })).toEqual([saved]);
    expect(createSavedOpportunity({ ...opportunity, validationPlan: [] }, () => "default-plan").validationPlan).toHaveLength(3);
  });

  it("labels every supported search window", () => {
    expect(["day", "week", "month", "year", "all"].map((period) =>
      periodLabel(period as "day" | "week" | "month" | "year" | "all"),
    )).toEqual(["24 hours", "7 days", "30 days", "12 months", "All time"]);
  });

  it("formats valid dates and handles invalid or future timestamps", () => {
    const now = Date.parse("2026-12-11T12:00:00Z");
    expect(relativeTime("2026-12-11T11:00:00Z", now)).toBe("today");
    expect(relativeTime("2026-12-09T12:00:00Z", now)).toBe("2d ago");
    expect(relativeTime("2026-12-12T12:00:00Z", now)).toBe("today");
    expect(relativeTime("not-a-date", now)).toBe("unknown date");
  });

  it("exports CSV with escaped quotes, commas, and line breaks", () => {
    expect(toCsv([])).toBe("subreddit,title,text,score,comments,url");
    const post = { ...signal("one", 2, 1, "2026-12-01T00:00:00Z"), title: 'Idea, "one"', text: "line one\nline two" };
    expect(toCsv([post])).toContain('"SomebodyMakeThis","Idea, ""one""","line one line two","2","1","https://reddit.com/one"');
    const missingText = { ...signal("empty", 0, 0, "2026-12-01T00:00:00Z"), text: null as unknown as string };
    expect(toCsv([missingText])).toContain('"SomebodyMakeThis","Idea empty","","0","0","https://reddit.com/empty"');
  });

  it("exports source links and optional AI opportunity details to Markdown", () => {
    const source = signal("one", 9, 15, "2026-12-01T00:00:00Z");
    expect(toMarkdown([source])).toContain("[Idea one](https://reddit.com/one)");
    const report = toMarkdown([source], { summary: "Two signals point to a shopping pain.", clusters: [opportunity] });
    expect(report).toContain("Two signals point to a shopping pain.");
    expect(report).toContain("## Grocery route planner");
    expect(report).toContain("[Supermarket Navi](https://reddit.com/supermarket)");
    expect(report).toContain("- Create a list");
  });
});
