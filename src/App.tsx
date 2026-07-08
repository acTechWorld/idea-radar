import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  clusterSignals, createSavedOpportunity, defaultValidationPlan, filterSignals, normalizeSubreddits, periodLabel,
  rankSignals, readStorage, relativeTime, savedPostSelection, toCsv, toMarkdown,
  toggleSavedPost, updateSavedOpportunity, upsertSearchRecord,
} from "./domain";
import type {
  Opportunity as Idea, Period, SavedOpportunity as SavedIdea, SearchRecord, Signal as Post,
  SortMode,
} from "./domain";
import {
  Activity, ArrowDownUp, ArrowRight, Bookmark, BookmarkCheck, Check,
  ChevronDown, CircleHelp, Clock3, Command, Download, ExternalLink, Flame,
  FolderHeart, Layers3, LoaderCircle, MessageCircle, Plus,
  Moon, Radar, Search, Settings2, Sparkles, Sun, TrendingUp, X,
} from "lucide-react";
import { currentCloudUser, deleteCloudRecord, firebaseConfigured, saveCloudRecord, signInWithGoogle, signOutGoogle, syncRecords, watchCloudUser, type CloudUser } from "./firebase";

const subreddits = ["SomebodyMakeThis", "SideProject", "InternetIsBeautiful", "Entrepreneur"];
const broadSearch = "all";
type SubredditMatch = { name: string };
type Theme = "light" | "dark";
const themeStorageKey = "idea-radar-theme";

function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(themeStorageKey);
    if (value === "light" || value === "dark") return value;
  } catch { /* Fall back to this app's original dark appearance. */ }
  return "dark";
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(storedTheme);
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState("");
  const [posts, setPosts] = useState<Post[]>([]);
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState<Period>("month");
  const [sort, setSort] = useState<SortMode>("top");
  const [selectedSubs, setSelectedSubs] = useState<string[]>(subreddits.slice(0, 3));
  const [subredditQuery, setSubredditQuery] = useState("");
  const [subredditResults, setSubredditResults] = useState<SubredditMatch[]>([]);
  const [subredditDropdownOpen, setSubredditDropdownOpen] = useState(false);
  const [subredditSearchBusy, setSubredditSearchBusy] = useState(false);
  const [subredditSearchError, setSubredditSearchError] = useState("");
  const [savedIds, setSavedIds] = useState<string[]>(() => readStorage<string[]>("idea-radar-saved", []));
  const [savedPostItems, setSavedPostItems] = useState<Post[]>(() => readStorage<Post[]>("idea-radar-posts", []));
  const [savedIdeas, setSavedIdeas] = useState<SavedIdea[]>(() => readStorage<SavedIdea[]>("idea-radar-briefs", []));
  const [searchLibrary, setSearchLibrary] = useState<SearchRecord[]>(() => readStorage<SearchRecord[]>("idea-radar-searches", []));
  const [seenIds, setSeenIds] = useState<string[]>(() => readStorage<string[]>("idea-radar-seen", []));
  const [minComments, setMinComments] = useState(0);
  const [maxAgeDays, setMaxAgeDays] = useState<number | null>(null);
  const [hideSeen, setHideSeen] = useState(false);
  const [view, setView] = useState<"discover" | "saved">("discover");
  const [busy, setBusy] = useState<"search" | "analyze" | null>(null);
  const [error, setError] = useState("");
  const [analysis, setAnalysis] = useState<{ summary: string; clusters: Idea[] } | null>(null);
  const [activePost, setActivePost] = useState<Post | null>(null);
  const [activeIdea, setActiveIdea] = useState<Idea | null>(null);
  const [notice, setNotice] = useState("");
  const [hasSearched, setHasSearched] = useState(false);
  const [apiOnline, setApiOnline] = useState(false);
  const [opencodeReady, setOpencodeReady] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const subredditLookup = useRef<HTMLDivElement>(null);
  const initialSearchStarted = useRef(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#10120f" : "#f5f6f2");
    try { localStorage.setItem(themeStorageKey, theme); } catch { /* Theme still applies for this session. */ }
  }, [theme]);

  useEffect(() => {
    fetch("/api/health")
      .then(async (response) => {
        setApiOnline(response.ok);
        if (response.ok) {
          const health = await response.json();
          setOpencodeReady(health.opencodeAvailable);
        }
      })
      .catch(() => { setApiOnline(false); setOpencodeReady(false); });
  }, []);
  useEffect(() => {
    if (initialSearchStarted.current) return;
    initialSearchStarted.current = true;
    void runSearch();
  }, []);
  useEffect(() => {
    const term = subredditQuery.trim();
    let active = true;
    if (term.length < 2) {
      setSubredditResults([]);
      setSubredditSearchBusy(false);
      setSubredditSearchError("");
      return () => { active = false; };
    }
    setSubredditResults([]);
    const timeout = window.setTimeout(async () => {
      setSubredditSearchBusy(true);
      setSubredditSearchError("");
      try {
        const response = await fetch(`/api/subreddits/search?q=${encodeURIComponent(term)}`);
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.detail || "Could not search Reddit communities.");
        if (active) setSubredditResults(payload.items);
      } catch (cause) {
        if (active) {
          setSubredditResults([]);
          setSubredditSearchError(cause instanceof Error ? cause.message : "Community search failed.");
        }
      } finally {
        if (active) setSubredditSearchBusy(false);
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [subredditQuery]);
  useEffect(() => {
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!subredditLookup.current?.contains(event.target as Node)) {
        setSubredditDropdownOpen(false);
      }
    };
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => document.removeEventListener("pointerdown", closeOnOutsideClick);
  }, []);
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInput.current?.focus();
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);
  const savedPosts = useMemo(() => savedPostSelection(savedPostItems, savedIds), [savedPostItems, savedIds]);
  const visiblePosts = useMemo(() => filterSignals(
    view === "saved" ? savedPosts : rankSignals(posts, sort),
    { minComments, maxAgeDays, hideSeen, seenIds },
  ), [posts, savedPosts, sort, view, minComments, maxAgeDays, hideSeen, seenIds]);
  const trends = useMemo(() => clusterSignals(visiblePosts), [visiblePosts]);
  const totalVotes = posts.reduce((sum, post) => sum + post.score, 0);

  const cloudSnapshot = (): Array<{ id: string; category: string; value: unknown; updatedAt: number }> => [
    ...savedIds.map((id) => ({ id: `saved-${id}`, category: "saved", value: id, updatedAt: 0 })),
    ...savedPostItems.map((value) => ({ id: `post-${value.id}`, category: "posts", value, updatedAt: Date.parse(value.createdAt) || 0 })),
    ...savedIdeas.map((value) => ({ id: `brief-${value.id}`, category: "briefs", value, updatedAt: 0 })),
    ...searchLibrary.map((value) => ({ id: `search-${value.id}`, category: "searches", value, updatedAt: Date.parse(value.searchedAt) || 0 })),
    ...seenIds.map((id) => ({ id: `seen-${id}`, category: "seen", value: id, updatedAt: 0 })),
  ];
  const saveCloudValue = (category: string, id: string, value: unknown, updatedAt = Date.now()) => {
    const user = currentCloudUser();
    if (user) void saveCloudRecord(user, "idea-radar", `${category}-${id}`, { category, value, updatedAt })
      .catch((cause: unknown) => setCloudError(cause instanceof Error ? cause.message : "Cloud sync failed."));
  };
  const deleteCloudValue = (category: string, id: string) => {
    void deleteCloudRecord(currentCloudUser(), "idea-radar", `${category}-${id}`)
      .catch((cause: unknown) => setCloudError(cause instanceof Error ? cause.message : "Cloud sync failed."));
  };

  useEffect(() => watchCloudUser((user) => {
    setCloudUser(user);
    if (!user) return;
    setCloudBusy(true);
    setCloudError("");
    void syncRecords(user, "idea-radar", cloudSnapshot(), async (records) => {
      const category = (name: string) => records.filter((record) => record.category === name);
      const nextSaved = category("saved").map((record) => record.value as string);
      const nextPosts = category("posts").map((record) => record.value as Post);
      const nextBriefs = category("briefs").map((record) => record.value as SavedIdea);
      const nextSearches = category("searches").map((record) => record.value as SearchRecord);
      const nextSeen = category("seen").map((record) => record.value as string);
      setSavedIds(nextSaved); setSavedPostItems(nextPosts); setSavedIdeas(nextBriefs); setSearchLibrary(nextSearches); setSeenIds(nextSeen);
      localStorage.setItem("idea-radar-saved", JSON.stringify(nextSaved));
      localStorage.setItem("idea-radar-posts", JSON.stringify(nextPosts));
      localStorage.setItem("idea-radar-briefs", JSON.stringify(nextBriefs));
      localStorage.setItem("idea-radar-searches", JSON.stringify(nextSearches));
      localStorage.setItem("idea-radar-seen", JSON.stringify(nextSeen));
    }).catch((cause: unknown) => setCloudError(cause instanceof Error ? cause.message : "Could not sync your research."))
      .finally(() => setCloudBusy(false));
  }), []);

  const toggleSave = (post: Post) => {
    const next = savedIds.includes(post.id) ? savedIds.filter((id) => id !== post.id) : [...savedIds, post.id];
    const currentItems = toggleSavedPost(savedPostItems, post);
    const nextItems = next.includes(post.id)
      ? currentItems
      : currentItems.filter((item) => item.id !== post.id);
    setSavedIds(next);
    setSavedPostItems(nextItems);
    localStorage.setItem("idea-radar-saved", JSON.stringify(next));
    localStorage.setItem("idea-radar-posts", JSON.stringify(nextItems));
    if (next.includes(post.id)) {
      saveCloudValue("saved", post.id, post.id);
      saveCloudValue("posts", post.id, post, Date.parse(post.createdAt) || 0);
    } else {
      deleteCloudValue("saved", post.id);
      deleteCloudValue("posts", post.id);
    }
    if (view === "saved" && next.includes(post.id)) setView("discover");
  };

  const saveBrief = (idea: Idea) => {
    if (savedIdeas.some((saved) => saved.name === idea.name)) {
      setNotice("This project brief is already on your board");
      setTimeout(() => setNotice(""), 2500);
      return;
    }
    const next = [createSavedOpportunity(idea, () => crypto.randomUUID()), ...savedIdeas];
    setSavedIdeas(next);
    localStorage.setItem("idea-radar-briefs", JSON.stringify(next));
    saveCloudValue("briefs", next[0].id, next[0]);
    setNotice("Project brief saved to your board");
    setTimeout(() => setNotice(""), 2500);
    setActiveIdea(null);
  };

  const updateSavedIdea = (id: string, updates: Partial<SavedIdea>) => {
    const next = updateSavedOpportunity(savedIdeas, id, updates);
    setSavedIdeas(next);
    localStorage.setItem("idea-radar-briefs", JSON.stringify(next));
    const updated = next.find((item) => item.id === id);
    if (updated) saveCloudValue("briefs", id, updated);
  };

  function rememberSearch(record: SearchRecord) {
    const next = upsertSearchRecord(searchLibrary, record);
    setSearchLibrary(next);
    localStorage.setItem("idea-radar-searches", JSON.stringify(next));
    saveCloudValue("searches", record.id, record, Date.parse(record.searchedAt) || Date.now());
  }

  function saveCurrentSearch() {
    const record: SearchRecord = {
      id: crypto.randomUUID(),
      query: query.trim(),
      period,
      sort,
      subreddits: normalizeSubreddits(selectedSubs),
      saved: true,
      searchedAt: new Date().toISOString(),
    };
    rememberSearch(record);
    setNotice("Search saved");
    setTimeout(() => setNotice(""), 2500);
  }

  function loadSearch(recordId: string) {
    const record = searchLibrary.find((item) => item.id === recordId);
    if (!record) return;
    setQuery(record.query);
    setPeriod(record.period);
    setSort(record.sort);
    setSelectedSubs(record.subreddits);
  }

  function markSeen(post: Post) {
    if (seenIds.includes(post.id)) return;
    const next = [...seenIds, post.id];
    setSeenIds(next);
    localStorage.setItem("idea-radar-seen", JSON.stringify(next));
    saveCloudValue("seen", post.id, post.id);
  }

  async function runSearch(event?: FormEvent) {
    event?.preventDefault();
    setBusy("search"); setError(""); setAnalysis(null);
    try {
      const response = await fetch("/api/search", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, period, sort, subreddits: normalizeSubreddits(selectedSubs), limit: 60 }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Reddit search failed.");
      setPosts(payload.items); setHasSearched(true);
      rememberSearch({
        id: crypto.randomUUID(),
        query: query.trim(),
        period,
        sort,
        subreddits: normalizeSubreddits(selectedSubs),
        saved: false,
        searchedAt: new Date().toISOString(),
      });
      if (!payload.items.length) setError("No posts found for this search. Try broader keywords or a longer time range.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reach the local API.");
    } finally { setBusy(null); }
  }

  async function analyzePosts() {
    if (!visiblePosts.length) return;
    setBusy("analyze"); setError("");
    try {
      const response = await fetch("/api/analyze", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, posts: visiblePosts.slice(0, 25) }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Analysis failed.");
      setAnalysis(payload); setNotice("Opportunity report generated"); setTimeout(() => setNotice(""), 2600);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not connect to OpenCode.");
    } finally { setBusy(null); }
  }

  async function loadMore() {
    if (!hasSearched) {
      setNotice("Run a Reddit search first to load more live signals");
      setTimeout(() => setNotice(""), 2500);
      return;
    }
    setBusy("search");
    try {
      const response = await fetch("/api/search", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, period, sort, subreddits: normalizeSubreddits(selectedSubs), limit: 100 }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.detail || "Could not load more posts.");
      setPosts(payload.items); setHasSearched(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load more posts.");
    } finally { setBusy(null); }
  }

  function exportMarkdown() {
    const content = toMarkdown(posts, analysis);
    const blob = new Blob([content], { type: "text/markdown" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a");
    link.href = url; link.download = "idea-radar-research.md"; link.click(); URL.revokeObjectURL(url);
  }

  function exportCsv() {
    const blob = new Blob([toCsv(posts)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a");
    link.href = url; link.download = "idea-radar-signals.csv"; link.click(); URL.revokeObjectURL(url);
  }

  function toggleSub(name: string) {
    setSelectedSubs((current) => {
      if (name === broadSearch) return current.includes(broadSearch) ? [] : [broadSearch];
      const selected = current.filter((item) => item !== broadSearch);
      return selected.includes(name) ? selected.filter((item) => item !== name) : [...selected, name];
    });
  }

  function chooseSubreddit(name: string) {
    if (selectedSubs.includes(name) || selectedSubs.includes(broadSearch)) {
      toggleSub(name);
      return;
    }
    if (selectedSubs.length >= 8) {
      setNotice("You can search up to eight communities at once");
      setTimeout(() => setNotice(""), 2500);
      return;
    }
    toggleSub(name);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={() => setView("discover")}>
          <span className="brand-mark"><Radar size={19} strokeWidth={2.3} /></span>
          <span>signal<span className="brand-dot">/</span>found</span>
          <span className="brand-beta">BETA</span>
        </a>
        <div className="workspace-switch" title="Personal workspace" aria-label="Personal workspace">
          <span className="workspace-avatar">A</span>
          <span className="workspace-name"><b>Personal workspace</b><small>Free plan</small></span>
          <ChevronDown size={14} />
        </div>
        <span className="nav-label">WORKSPACE</span>
        <button aria-label="Discover" className={`nav-item ${view === "discover" ? "selected" : ""}`} onClick={() => setView("discover")}><Radar size={17} /><span className="nav-text">Discover</span><span className="nav-shortcut">⌘ 1</span></button>
        <button aria-label="Saved ideas" data-cy="saved-nav" className={`nav-item ${view === "saved" ? "selected" : ""}`} onClick={() => setView("saved")}><FolderHeart size={17} /><span className="nav-text">Saved ideas</span><span className="nav-count">{savedIds.length + savedIdeas.length}</span></button>
        <span className="nav-label nav-label-spaced">YOUR RESEARCH</span>
        <div className="research-mini">
          <span className="mini-icon"><Activity size={14} /></span>
          <span><b>{searchLibrary[0] ? searchLibrary[0].query || "Broad Reddit browse" : "No searches yet"}</b><small>{searchLibrary[0] ? `Last searched · ${relativeTime(searchLibrary[0].searchedAt)}` : "Search history appears here"}</small></span>
          {searchLibrary.length > 0 && <span className="live-dot" />}
        </div>
        <button className="new-research" onClick={() => { setView("discover"); setQuery(""); setPeriod("month"); setSort("top"); setSelectedSubs(subreddits.slice(0, 3)); setMinComments(0); setMaxAgeDays(null); setHideSeen(false); setPosts([]); setHasSearched(false); setAnalysis(null); }}><Plus size={15} /> New research</button>
        <div className="sidebar-spacer" />
        <div className="privacy-card"><span className="privacy-icon"><Sparkles size={14} /></span><div><b>Provider-aware AI</b><p>Analysis uses OpenCode. Hosted providers may receive submitted post text.</p></div></div>
        <button className="nav-item muted-nav"><Settings2 size={16} />Settings</button>
        <div className="profile"><div className="profile-avatar">AC</div><div><b>Antoine Canard</b><small>Local workspace</small></div><ChevronDown size={14} /></div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><span className="crumb-slash">/</span><b>{view === "saved" ? "Saved ideas" : "Discover"}</b></div>
          <div className="top-actions"><span className={`api-status ${apiOnline ? "" : "offline"}`}><i />{apiOnline ? "API connected" : "API offline"}</span>{cloudUser ? <button className="cloud-button" title={cloudError || cloudUser.email || ""} onClick={() => void signOutGoogle()}>{cloudBusy ? "SYNCING…" : "GOOGLE · SIGN OUT"}</button> : <button className="cloud-button" disabled={!firebaseConfigured} title={cloudError || (!firebaseConfigured ? "Add Firebase web configuration to enable Google sign-in" : "Sign in with Google to sync")} onClick={() => void signInWithGoogle().catch((cause: unknown) => { const message = cause instanceof Error ? cause.message : "Google sign-in failed."; setCloudError(message); setError(message); })}>SIGN IN WITH GOOGLE</button>}<button className="icon-btn theme-toggle" onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>{theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}</button><button className="icon-btn" aria-label="Help"><CircleHelp size={17} /></button><span className="top-avatar">{cloudUser?.displayName?.slice(0, 2).toUpperCase() || "AC"}</span></div>
        </header>
        <div className="page-content">
          <section className="hero">
            <div className="hero-copy">
              <div className="eyebrow"><span className="eyebrow-line" /> REDDIT SIGNALS <span className="eyebrow-date">· LAST 30 DAYS</span></div>
              <h1>Find the next thing<br />worth <em>building.</em></h1>
              <p>Real frustrations. Repeated requests. Your next portfolio project is already out there.</p>
            </div>
            <div className="hero-stamp"><span>FIELD<br />NOTES</span><span className="stamp-line" /><span>NO. 001<br />2026</span><Radar size={40} strokeWidth={0.8} /></div>
          </section>

          <form className="search-panel" onSubmit={runSearch}>
            <div className="search-main"><Search size={19} /><input data-cy="search-input" ref={searchInput} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a topic, or leave blank to browse broadly" /><kbd><Command size={10} /> K</kbd></div>
            <div className="search-controls">
              <label className="select-wrap"><span>IN</span><select data-cy="period" value={period} onChange={(e) => setPeriod(e.target.value as Period)}><option value="day">Past 24 hours</option><option value="week">Past week</option><option value="month">Past month</option><option value="year">Past year</option><option value="all">Any time</option></select><ChevronDown size={13} /></label>
              <label className="select-wrap"><Layers3 size={13} /><select data-cy="sort" value={sort} onChange={(e) => setSort(e.target.value as SortMode)}><option value="top">Top signals</option><option value="relevance">Most relevant</option><option value="new">Newest first</option><option value="comments">Most discussed</option></select><ChevronDown size={13} /></label>
              <button data-cy="save-search" className="quiet-button save-search" type="button" onClick={saveCurrentSearch}><Bookmark size={12} />Save search</button>
              <button data-cy="search-submit" className="search-button" type="submit" disabled={busy !== null}>{busy === "search" ? <LoaderCircle className="spin" size={15} /> : <Search size={15} />}<span>Find signals</span><ArrowRight size={14} /></button>
            </div>
            <div className="subreddit-row">
              <span className="filter-label">PRESETS</span>
              <button data-cy="sub-all" type="button" onClick={() => toggleSub(broadSearch)} className={`sub-chip ${selectedSubs.includes(broadSearch) ? "active" : ""}`} aria-pressed={selectedSubs.includes(broadSearch)}>All Reddit</button>
              {subreddits.map((sub) => <button data-cy={`sub-${sub}`} type="button" key={sub} onClick={() => toggleSub(sub)} className={`sub-chip ${selectedSubs.includes(sub) ? "active" : ""}`} aria-pressed={selectedSubs.includes(sub)}><span className="sub-r">r/</span>{sub}</button>)}
              {selectedSubs.filter((sub) => sub !== broadSearch && !subreddits.includes(sub)).map((sub) => <button data-cy={`sub-custom-${sub}`} type="button" key={sub} onClick={() => toggleSub(sub)} className="sub-chip active custom-sub-chip" aria-pressed="true" title={`Remove r/${sub}`}><span className="sub-r">r/</span>{sub}<X size={11} /></button>)}
              <span className="source-count">{selectedSubs.includes(broadSearch) ? "All communities" : `${selectedSubs.length}/8 selected`}</span>
            </div>
            <div className="subreddit-lookup" ref={subredditLookup}>
              <label className="subreddit-lookup-input"><Search size={14} /><input data-cy="subreddit-search" value={subredditQuery} onChange={(event) => { setSubredditQuery(event.target.value); setSubredditDropdownOpen(true); }} onFocus={() => setSubredditDropdownOpen(true)} onKeyDown={(event) => { if (event.key === "Escape") setSubredditDropdownOpen(false); if (event.key === "Enter") { event.preventDefault(); if (subredditResults[0]) chooseSubreddit(subredditResults[0].name); } }} placeholder="Add a subreddit by name…" /><span>{subredditSearchBusy ? <LoaderCircle className="spin" size={13} /> : "REDDIT"}</span></label>
              {subredditQuery.trim().length < 2 && <small className="subreddit-hint">Type at least two characters to search Reddit communities.</small>}
              {subredditSearchError && <small className="subreddit-search-error">{subredditSearchError}</small>}
              {subredditQuery.trim().length >= 2 && !subredditSearchBusy && !subredditSearchError && subredditResults.length === 0 && <small className="subreddit-hint">No communities found. Try another name.</small>}
              {subredditDropdownOpen && subredditResults.length > 0 && <div className="subreddit-results" role="listbox" aria-label="Reddit community search results">
                {subredditResults.map((result) => {
                  const selected = selectedSubs.includes(result.name);
                  return <button data-cy={`subreddit-result-${result.name}`} type="button" role="option" aria-selected={selected} key={result.name} onClick={() => chooseSubreddit(result.name)} className={`subreddit-result ${selected ? "selected" : ""}`}>
                    <span><b>r/{result.name}</b><small>Reddit community name match</small></span>
                    {selected ? <Check size={14} /> : <Plus size={14} />}
                  </button>;
                })}
              </div>}
            </div>
            <div className="search-library-row">
              <label><Clock3 size={13} /><span>History & saved</span>
                <select data-cy="search-library" value="" onChange={(event) => loadSearch(event.target.value)}>
                  <option value="" disabled>Load a previous search…</option>
                  {searchLibrary.filter((item) => item.saved).length > 0 && <optgroup label="Saved searches">{searchLibrary.filter((item) => item.saved).map((item) => <option key={item.id} value={item.id}>{item.query || "All Reddit"} · {periodLabel(item.period)}</option>)}</optgroup>}
                  {searchLibrary.filter((item) => !item.saved).length > 0 && <optgroup label="Recent history">{searchLibrary.filter((item) => !item.saved).slice(0, 8).map((item) => <option key={item.id} value={item.id}>{item.query || "All Reddit"} · {periodLabel(item.period)}</option>)}</optgroup>}
                </select>
              </label>
              <span>{searchLibrary.length ? `${searchLibrary.length} searches stored on this device` : "Recent searches will appear here"}</span>
            </div>
          </form>

          <section className="metrics-row">
            <div className="metric"><span className="metric-icon orange"><Activity size={16} /></span><span><small>POSTS SCANNED</small><b>{posts.length.toLocaleString()} <i>↗</i></b></span></div>
            <div className="metric"><span className="metric-icon lilac"><MessageCircle size={16} /></span><span><small>COMMUNITY REPLIES</small><b>{posts.reduce((n, p) => n + p.comments, 0).toLocaleString()} <i>↗</i></b></span></div>
            <div className="metric"><span className="metric-icon green"><Flame size={16} /></span><span><small>UPVOTES IN SIGNAL</small><b>{totalVotes.toLocaleString()} <i>↗</i></b></span></div>
            <div className="metric metric-right"><span className="live-dot" /><span><small>DATA WINDOW</small><b>{periodLabel(period)}</b></span><button className="tiny-info" title="Change the data window in search"><CircleHelp size={14} /></button></div>
          </section>

          <button
            data-cy="analyze-mobile"
            className="mobile-ai-cta"
            onClick={analyzePosts}
            disabled={busy !== null || !posts.length}
          >
            <span className="mobile-ai-icon">{busy === "analyze" ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={17} />}</span>
            <span className="mobile-ai-copy">
              <b>{busy === "analyze" ? "Synthesizing opportunities…" : "Synthesize opportunities"}</b>
              <small>{posts.length ? `${posts.length} signals ready · evidence-linked project ideas` : "Search Reddit to load signals first"}</small>
            </span>
            {busy === "analyze" ? <LoaderCircle className="spin" size={15} /> : <ArrowRight size={16} />}
          </button>

          {error && <div className="error-banner"><CircleHelp size={15} />{error}<button onClick={() => setError("")}><X size={14} /></button></div>}
          <div className="result-filters">
            <label>MIN REPLIES <select data-cy="min-replies" value={minComments} onChange={(event) => setMinComments(Number(event.target.value))}><option value={0}>Any</option><option value={5}>5+</option><option value={20}>20+</option><option value={50}>50+</option></select></label>
            <label>POST AGE <select data-cy="max-age" value={maxAgeDays ?? ""} onChange={(event) => setMaxAgeDays(event.target.value ? Number(event.target.value) : null)}><option value="">Any time</option><option value={7}>7 days</option><option value={30}>30 days</option><option value={90}>90 days</option></select></label>
            <label className="hide-seen"><input data-cy="hide-seen" type="checkbox" checked={hideSeen} onChange={(event) => setHideSeen(event.target.checked)} />Hide opened ({seenIds.length})</label>
          </div>
          {view === "discover" && trends.length > 0 && <section className="trends-panel" data-cy="trends-panel">
            <div className="trends-heading"><div><span>REPEATED SIGNALS</span><small>Posts grouped by shared wording — a clue to investigate, not proof of demand.</small></div><b>{trends.length} patterns</b></div>
            <div className="trend-list">{trends.slice(0, 4).map((trend) => <article className="trend-item" key={trend.posts.map((post) => post.id).join("-")}>
              <div className="trend-topic">{trend.commonTerms.length ? trend.commonTerms.join(" · ") : "Similar wording"}</div>
              <div className="trend-meta">{trend.posts.length} posts · {trend.subreddits.length} communities {trend.subreddits.length > 1 ? "· cross-community" : ""}</div>
              <div className="trend-evidence">{trend.posts.slice(0, 3).map((post) => <a key={post.id} href={post.url} target="_blank" rel="noreferrer">{post.title}</a>)}</div>
            </article>)}</div>
          </section>}
          <section className="results-heading">
            <div><div className="section-kicker">THE SIGNAL FEED <span className="feed-count">{visiblePosts.length}</span></div><h2>{view === "saved" ? "Your saved ideas" : "Conversations worth a closer look"}</h2></div>
            <div className="feed-actions"><button data-cy="export-markdown" className="quiet-button" onClick={exportMarkdown}><Download size={14} />Brief</button><button data-cy="export-csv" className="quiet-button" onClick={exportCsv}>CSV</button><span className="sort-button"><ArrowDownUp size={14} />Signal strength</span></div>
          </section>
          <div className="content-grid">
            <section className="post-list" aria-label="Signal feed">
              <div className="signal-feed-scroll" data-cy="signal-feed">
              {view === "saved" && savedIdeas.map((idea) => (
                <article data-cy="saved-brief" className="post-card saved-brief" key={idea.id}>
                  <div className="post-rank"><Sparkles size={13} /></div>
            <div className="post-body">
                    <div className="post-meta"><span className="brief-tag">PROJECT BRIEF</span><span className="meta-dot">·</span><span>AI synthesis</span></div>
                    <button className="post-title" onClick={() => setActiveIdea(idea)}>{idea.name}</button>
                    <p className="post-excerpt">{idea.problem}</p>
                    <div className="validation-checklist" data-cy="validation-checklist">
                      <span>VALIDATION PLAN</span>
                      {(idea.validationPlan?.length ? idea.validationPlan : defaultValidationPlan).map((task) => <label key={task}><input type="checkbox" checked={Boolean(idea.validationChecks?.[task])} onChange={(event) => updateSavedIdea(idea.id, { validationPlan: idea.validationPlan?.length ? idea.validationPlan : defaultValidationPlan, validationChecks: { ...idea.validationChecks, [task]: event.target.checked } })} />{task}</label>)}
                    </div>
                    <div className="brief-controls">
                      <label>STATUS <select data-cy="brief-status" value={idea.stage} onChange={(event) => updateSavedIdea(idea.id, { stage: event.target.value })}><option>Backlog</option><option>Exploring</option><option>Building</option><option>Shipped</option></select></label>
                      <input data-cy="brief-note" value={idea.note} onChange={(event) => updateSavedIdea(idea.id, { note: event.target.value })} placeholder="Add a research note…" />
                    </div>
                  </div>
                  <button className="save-btn is-saved" aria-label="Remove brief" title="Remove brief" onClick={() => { const next = savedIdeas.filter((saved) => saved.id !== idea.id); setSavedIdeas(next); localStorage.setItem("idea-radar-briefs", JSON.stringify(next)); deleteCloudValue("briefs", idea.id); }}><BookmarkCheck size={16} /></button>
                </article>
              ))}
              {visiblePosts.map((post, index) => (
                <article data-cy="post-card" className="post-card" key={post.id} style={{ animationDelay: `${index * 55}ms` }}>
                  <div className="post-rank">{String(index + 1).padStart(2, "0")}</div>
                  <div className="post-body">
                    <div className="post-meta"><span className="reddit-mark">r/</span><b>{post.subreddit}</b><span className="meta-dot">·</span><span>{relativeTime(post.createdAt)}</span>{post.flair && <span className="post-flair">{post.flair}</span>}</div>
                    <button className="post-title" onClick={() => { markSeen(post); setActivePost(post); }}>{post.title}</button>
                    <p className="post-excerpt">{post.text}</p>
                    <div className="post-footer"><span className="post-stat"><TrendingUp size={13} />{post.score.toLocaleString()} <small>points</small></span><span className="post-stat"><MessageCircle size={13} />{post.comments} <small>replies</small></span><span className="post-author">by {post.author}</span><button className="open-source" onClick={() => { markSeen(post); window.open(post.url, "_blank", "noopener,noreferrer"); }}>Open thread <ExternalLink size={12} /></button></div>
                  </div>
                   <div className="post-actions"><button data-cy={`save-post-${post.id}`} className={`save-btn ${savedIds.includes(post.id) ? "is-saved" : ""}`} aria-label={savedIds.includes(post.id) ? "Remove saved post" : "Save post"} title={savedIds.includes(post.id) ? "Remove saved post" : "Save post"} onClick={() => toggleSave(post)}>{savedIds.includes(post.id) ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}</button><button className="more-btn" title="View post" aria-label="View post" onClick={() => { markSeen(post); setActivePost(post); }}><ArrowRight size={15} /></button></div>
                </article>
              ))}
              {visiblePosts.length === 0 && (view !== "saved" || savedIdeas.length === 0) && <div className="empty-state"><FolderHeart size={22} /><b>{view === "saved" ? "No saved signals yet" : busy === "search" ? "Searching Reddit…" : hasSearched ? "No signals match these filters" : "No Reddit posts loaded yet"}</b><p>{view === "saved" ? "Bookmark a post or an AI brief to keep it in your research board." : busy === "search" ? "Fetching live posts with your selected search settings." : hasSearched ? "Try widening the age or reply filters, or adjust your search." : "Choose your sources and time range, then run a search to load live Reddit posts."}</p></div>}
              </div>
              {view === "discover" && <button className="load-more" disabled={busy !== null || !hasSearched} onClick={loadMore}><Plus size={14} /> {busy === "search" ? "Loading…" : hasSearched ? "Load more signals" : "Search Reddit to load signals"}</button>}
            </section>

            <aside className="insight-column">
              <div className="ai-panel">
                <div className="ai-top"><span className="ai-orb"><Sparkles size={15} /></span><span className="ai-label">OPENCODE SYNTHESIS</span><span className={`ai-online ${opencodeReady ? "" : "offline"}`}><i /> {opencodeReady ? "READY" : "OFFLINE"}</span></div>
                <h3>Turn noise<br />into <em>opportunity.</em></h3>
                <p>Spot repeating pain points and shape them into buildable project briefs — with receipts.</p>
                 <button data-cy="analyze" className="analyze-button" onClick={analyzePosts} disabled={busy !== null || !visiblePosts.length}>{busy === "analyze" ? <><LoaderCircle className="spin" size={15} />Thinking through the signal…</> : <><Sparkles size={15} />Synthesize opportunities<ArrowRight size={14} /></>}</button>
                <div className="ai-foot"><span><Check size={12} /> Evidence-linked</span><span><Check size={12} /> Private by design</span></div>
              </div>
              {analysis ? <div className="opportunities-panel">
                <div className="panel-heading"><span>AI OPPORTUNITIES</span><button onClick={() => setAnalysis(null)}><X size={14} /></button></div>
                <p className="analysis-summary">{analysis.summary}</p>
                {analysis.clusters.map((idea) => <button data-cy="opportunity" className="opportunity-card" key={idea.name} onClick={() => setActiveIdea(idea)}><span className="opp-score">{idea.validationScore}<small>/5</small></span><span><b>{idea.name}</b><small>{idea.evidence.length} evidence posts · View brief</small></span><ArrowRight size={14} /></button>)}
              </div> : <div className="signal-note"><span className="note-pin" /><div><span className="note-label">A NOTE ON SIGNAL</span><p>Upvotes show attention, not demand. Look for repeated pain, specific context, and people asking for a workaround.</p><span className="note-sign">— field guide 01</span></div></div>}
               <div className="sources-card"><div className="sources-head"><span>YOUR SOURCES</span><button title="Edit sources" onClick={() => setNotice("Toggle sources above the feed")}><Settings2 size={13} /></button></div>{selectedSubs.includes(broadSearch) ? <div className="source-line"><span className="source-dot source-0" />All Reddit<span>{posts.length}</span></div> : selectedSubs.slice(0, 3).map((sub, index) => <div className="source-line" key={sub}><span className={`source-dot source-${index}`} />r/{sub}<span>{posts.filter((p) => p.subreddit === sub).length}</span></div>)}<button className="add-source" onClick={() => setSelectedSubs(subreddits)}>+ Add a community</button></div>
            </aside>
          </div>
          <footer className="page-footer"><span>IDEA RADAR <i>·</i> A LITTLE CURIOSITY GOES A LONG WAY</span><span>MADE FOR PEOPLE WHO BUILD <span className="footer-spark">✳</span></span></footer>
        </div>
      </main>

      {(activePost || activeIdea) && <div className="modal-backdrop" onClick={() => { setActivePost(null); setActiveIdea(null); }}><section className="detail-modal" onClick={(event) => event.stopPropagation()}>
        <button className="modal-close" onClick={() => { setActivePost(null); setActiveIdea(null); }}><X size={18} /></button>
        {activePost ? <>
          <div className="eyebrow"><span className="eyebrow-line" /> REDDIT SIGNAL · r/{activePost.subreddit}</div>
          <h2>{activePost.title}</h2><p className="modal-text">{activePost.text}</p>
          <div className="modal-stats"><span><TrendingUp size={14} /> {activePost.score} points</span><span><MessageCircle size={14} /> {activePost.comments} replies</span></div>
          <div className="modal-actions"><button className="quiet-button" onClick={() => toggleSave(activePost)}><Bookmark size={14} />{savedIds.includes(activePost.id) ? "Saved" : "Save to board"}</button><a className="search-button modal-link" href={activePost.url} target="_blank" rel="noreferrer">Read on Reddit <ExternalLink size={14} /></a></div>
        </> : activeIdea && <>
          <div className="eyebrow"><span className="eyebrow-line" /> AI-GENERATED PROJECT BRIEF</div>
          <h2>{activeIdea.name}</h2><p className="modal-text">{activeIdea.problem}</p>
          <h4>WHO IT HELPS</h4><p>{activeIdea.audience}</p><h4>A GOOD FIRST VERSION</h4><ul>{activeIdea.mvp.map((step) => <li key={step}>{step}</li>)}</ul>
          <h4>PORTFOLIO ANGLE</h4><p>{activeIdea.portfolioAngle}</p><h4>VALIDATE BEFORE BUILDING</h4><ul>{(activeIdea.validationPlan?.length ? activeIdea.validationPlan : defaultValidationPlan).map((step) => <li key={step}>{step}</li>)}</ul><h4>SUPPORTING SIGNALS</h4>
          {activeIdea.evidence.map((evidence) => <a className="evidence-link" key={evidence.url} href={evidence.url} target="_blank" rel="noreferrer">{evidence.title}<ExternalLink size={13} /></a>)}
          <button data-cy="save-brief" className="search-button modal-save-idea" onClick={() => saveBrief(activeIdea)}><Bookmark size={14} />Save project brief</button>
        </>}
      </section></div>}
      {notice && <div className="toast"><Check size={15} />{notice}</div>}
    </div>
  );
}
