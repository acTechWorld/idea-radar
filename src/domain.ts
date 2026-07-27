export type Signal = {
  id: string;
  subreddit: string;
  title: string;
  text: string;
  url: string;
  createdAt: string;
  score: number;
  comments: number;
  author: string;
  flair?: string | null;
};

export type Opportunity = {
  name: string;
  problem: string;
  audience: string;
  evidence: { title: string; url: string; subreddit: string; score: number; comments: number }[];
  mvp: string[];
  portfolioAngle: string;
  validationScore: number;
  validationPlan?: string[];
};

export type SavedOpportunity = Opportunity & {
  id: string;
  stage: string;
  note: string;
  validationChecks: Record<string, boolean>;
};

export type Period = "day" | "week" | "month" | "year" | "all";
export type SortMode = "relevance" | "new" | "top" | "comments";
export type SearchRecord = {
  id: string;
  query: string;
  period: Period;
  sort: SortMode;
  subreddits: string[];
  saved: boolean;
  searchedAt: string;
};
export type SignalFilters = {
  minComments: number;
  maxAgeDays: number | null;
  hideSeen: boolean;
  seenIds: string[];
  now?: number;
};
export type SignalTrend = {
  key: string;
  posts: Signal[];
  subreddits: string[];
  commonTerms: string[];
};
export const defaultValidationPlan = [
  "Write down the riskiest assumption",
  "Talk to three people in the target audience",
  "Test a simple prototype or landing page",
];

export function readStorage<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

export function normalizeSubreddits(names: string[]): string[] {
  return [...new Set(names.map((name) => name.trim().replace(/^r\//i, "").replace(/[^A-Za-z0-9_]/g, "")))].filter(Boolean);
}

export function toggleSavedPost(posts: Signal[], post: Signal): Signal[] {
  return posts.some((item) => item.id === post.id)
    ? posts.filter((item) => item.id !== post.id)
    : [...posts, post];
}

export function savedPostSelection(posts: Signal[], ids: string[]): Signal[] {
  const selected = new Set(ids);
  return posts.filter((post) => selected.has(post.id));
}

export function rankSignals(posts: Signal[], sort: SortMode): Signal[] {
  const ranked = [...posts];
  const byDate = (a: Signal, b: Signal) => Date.parse(b.createdAt) - Date.parse(a.createdAt);
  if (sort === "new") return ranked.sort(byDate);
  if (sort === "top") return ranked.sort((a, b) => b.score - a.score || byDate(a, b));
  if (sort === "comments") return ranked.sort((a, b) => b.comments - a.comments || byDate(a, b));
  return ranked.sort((a, b) => b.score + b.comments - a.score - a.comments || byDate(a, b));
}

export function filterSignals(posts: Signal[], filters: SignalFilters): Signal[] {
  const seen = new Set(filters.seenIds);
  return posts.filter((post) => {
    if (post.comments < filters.minComments) return false;
    if (filters.hideSeen && seen.has(post.id)) return false;
    if (filters.maxAgeDays !== null) {
      const created = Date.parse(post.createdAt);
      if (!Number.isFinite(created) || created < (filters.now ?? Date.now()) - filters.maxAgeDays * 86_400_000) return false;
    }
    return true;
  });
}

const trendStopWords = new Set([
  "about", "after", "again", "also", "been", "before", "being", "built", "could",
  "from", "have", "help", "into", "just", "make", "more", "need", "people",
  "that", "their", "there", "these", "they", "this", "through", "want", "what",
  "when", "where", "which", "with", "would", "your", "made", "using", "looking",
  "idea", "project", "someone", "something", "anyone", "does", "every", "specific",
  "problem", "problems", "user", "users", "app", "apps", "tool", "tools",
]);

function trendTokens(post: Signal): Set<string> {
  return new Set(`${post.title} ${post.text}`.toLowerCase().match(/[a-z]{4,}/g)
    ?.filter((word) => !trendStopWords.has(word)) ?? []);
}

export function clusterSignals(posts: Signal[]): SignalTrend[] {
  const groups: { posts: Signal[]; tokens: Set<string> }[] = [];
  for (const post of posts) {
    const tokens = trendTokens(post);
    let bestGroup: (typeof groups)[number] | undefined;
    let bestOverlap = 0;
    for (const group of groups) {
      const shared = [...tokens].filter((token) => group.tokens.has(token));
      const overlap = shared.length / Math.max(1, Math.min(tokens.size, group.tokens.size));
      if (overlap >= 0.34 && overlap > bestOverlap) {
        bestGroup = group;
        bestOverlap = overlap;
      }
    }
    if (!bestGroup) {
      groups.push({ posts: [post], tokens });
    } else {
      bestGroup.posts.push(post);
      tokens.forEach((token) => bestGroup!.tokens.add(token));
    }
  }
  return groups
    .filter((group) => group.posts.length > 1)
    .map((group) => {
      const frequencies = new Map<string, number>();
      group.posts.forEach((post) => trendTokens(post).forEach((token) => frequencies.set(token, (frequencies.get(token) ?? 0) + 1)));
      const commonTerms = [...frequencies]
        .filter(([, count]) => count > 1)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 3)
        .map(([term]) => term);
      return {
        key: commonTerms.join(" · ") || "Similar wording",
        posts: group.posts,
        subreddits: [...new Set(group.posts.map((post) => post.subreddit))],
        commonTerms,
      };
    })
    .sort((a, b) => b.posts.length - a.posts.length || b.subreddits.length - a.subreddits.length);
}

export function upsertSearchRecord(records: SearchRecord[], record: SearchRecord, maxRecent = 12): SearchRecord[] {
  const sameSearch = (item: SearchRecord) =>
    item.query.trim().toLowerCase() === record.query.trim().toLowerCase()
    && item.period === record.period
    && item.sort === record.sort
    && [...item.subreddits].sort().join(",") === [...record.subreddits].sort().join(",");
  const previous = records.find(sameSearch);
  const nextRecord = { ...record, saved: record.saved || Boolean(previous?.saved) };
  const next = [nextRecord, ...records.filter((item) => !sameSearch(item))];
  const saved = next.filter((item) => item.saved);
  const recent = next.filter((item) => !item.saved).slice(0, maxRecent);
  return [...saved, ...recent];
}

export function createSavedOpportunity(
  idea: Opportunity,
  createId: () => string,
): SavedOpportunity {
  const validationPlan = idea.validationPlan?.length ? idea.validationPlan : defaultValidationPlan;
  return {
    ...idea,
    id: createId(),
    stage: "Backlog",
    note: "",
    validationPlan,
    validationChecks: Object.fromEntries(validationPlan.map((task) => [task, false])),
  };
}

export function updateSavedOpportunity(
  ideas: SavedOpportunity[],
  id: string,
  updates: Partial<Pick<SavedOpportunity, "stage" | "note" | "validationChecks">>,
): SavedOpportunity[] {
  return ideas.map((idea) => idea.id === id ? { ...idea, ...updates } : idea);
}

export function periodLabel(period: Period): string {
  const labels: Record<Period, string> = {
    day: "24 hours",
    week: "7 days",
    month: "30 days",
    year: "12 months",
    all: "All time",
  };
  return labels[period];
}

export function relativeTime(date: string, now = Date.now()): string {
  const timestamp = Date.parse(date);
  if (!Number.isFinite(timestamp)) return "unknown date";
  const days = Math.max(0, Math.floor((now - timestamp) / 86_400_000));
  return days === 0 ? "today" : `${days}d ago`;
}

export function toCsv(posts: Signal[]): string {
  const columns: (keyof Signal)[] = ["subreddit", "title", "text", "score", "comments", "url"];
  const escape = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""').replaceAll(/\r?\n/g, " ")}"`;
  return [
    columns.join(","),
    ...posts.map((post) => columns.map((column) => escape(post[column])).join(",")),
  ].join("\n");
}

export function toMarkdown(
  posts: Signal[],
  analysis?: { summary: string; clusters: Opportunity[] } | null,
): string {
  const opportunities = analysis?.clusters ?? [];
  const reports = opportunities.map((idea) =>
    `## ${idea.name}\n\n${idea.problem}\n\n**Audience:** ${idea.audience}\n\n**MVP:**\n${idea.mvp.map((step) => `- ${step}`).join("\n")}\n\n**Evidence:**\n${idea.evidence.map((item) => `- [${item.title}](${item.url})`).join("\n")}`,
  ).join("\n\n");
  const sources = posts.map((post) =>
    `- [${post.title}](${post.url}) — r/${post.subreddit}, ${post.score} points`,
  ).join("\n");
  return `# Idea Radar — research export\n\n${analysis?.summary ?? "Saved Reddit signals"}\n\n${reports}\n\n## Source posts\n${sources}`;
}
