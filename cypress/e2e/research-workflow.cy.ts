const parkingSignal = {
  id: "parking-now",
  subreddit: "SomebodyMakeThis",
  title: "A parking availability app for city shoppers",
  text: 'I waste twenty minutes circling for parking.\nA driver said, "show me live spaces" and let neighbors rent a driveway.',
  url: "https://www.reddit.com/r/SomebodyMakeThis/comments/parking-now/",
  createdAt: "2026-12-10T19:56:18Z",
  score: 18,
  comments: 12,
  author: "city_driver",
  flair: "Software",
};
const staleSignal = {
  ...parkingSignal,
  id: "bad-date",
  title: "People need a reliable city parking map",
  createdAt: "not-a-date",
  score: 3,
};
const tiedSignal = {
  ...parkingSignal,
  id: "parking-tie",
  title: "A map of shared city parking spots",
  createdAt: "2026-12-09T19:56:18Z",
};
const emptyTextSignal = {
  ...parkingSignal,
  id: "empty-description",
  title: "A parking map with an empty description",
  text: null as unknown as string,
  score: 0,
  comments: 0,
};

const opportunity = {
  name: "Neighbourhood parking exchange",
  problem: "Drivers waste time circling busy city blocks to find parking.",
  audience: "Urban drivers and people with unused private parking.",
  evidence: [{
    title: parkingSignal.title,
    url: parkingSignal.url,
    subreddit: parkingSignal.subreddit,
    score: parkingSignal.score,
    comments: parkingSignal.comments,
  }],
  mvp: [
    "Show nearby public and shared parking spots on a map.",
    "Let residents list a driveway with availability.",
    "Filter by walking distance and hourly price.",
  ],
  portfolioAngle: "A real-time map, availability states, and a renter-to-driver flow make a strong end-to-end product demo.",
  validationScore: 3,
  validationPlan: [
    "Interview five city drivers about where parking costs them time.",
    "Show a clickable availability map and ask what is missing.",
    "Test whether drivers would reserve a verified space.",
  ],
};
const sharedParkingSignal = {
  ...parkingSignal,
  id: "shared-parking",
  subreddit: "SideProject",
  title: "City shoppers need a parking availability map",
  text: "Drivers need live parking availability near busy city shops.",
  comments: 45,
};
const olderSignal = {
  ...parkingSignal,
  id: "older-parking",
  title: "Old downtown parking complaint",
  createdAt: "2026-10-01T12:00:00Z",
  comments: 60,
};
const secondOpportunity = {
  ...opportunity,
  name: "Driveway share",
  evidence: [{
    ...opportunity.evidence[0],
    title: "A resident offers an unused garage",
    url: "https://www.reddit.com/r/SomebodyMakeThis/comments/garage/",
  }],
};

describe("researcher discovers and develops a project idea", () => {
  beforeEach(() => {
    cy.intercept("GET", "/api/health", {
      statusCode: 200,
      body: { status: "ok", redditConfigured: true, opencodeAvailable: true, opencodeModel: "openai/gpt-6-luna-fast" },
    });
    cy.intercept("POST", "/api/search", {
      statusCode: 200,
      body: { items: [], total: 0, subreddits: ["SomebodyMakeThis", "SideProject", "InternetIsBeautiful"] },
    }).as("initialSearch");
    cy.visit("/", {
      onBeforeLoad(window) {
        window.localStorage.clear();
      },
    });
    cy.wait("@initialSearch");
  });

  it("starts empty and automatically searches with the default settings", () => {
    cy.get("@initialSearch").its("request.body").should("deep.include", {
      query: "",
      period: "month",
      sort: "top",
      subreddits: ["SomebodyMakeThis", "SideProject", "InternetIsBeautiful"],
      limit: 60,
    });
    cy.get('[data-cy="search-input"]').should("have.value", "");
    cy.get('[data-cy="period"]').should("have.value", "month");
    cy.get('[data-cy="sort"]').should("have.value", "top");
    cy.get('[data-cy="post-card"]').should("not.exist");
    cy.contains("No signals match these filters").should("be.visible");
    cy.contains("SAMPLE DATA").should("not.exist");
  });

  it("keeps workspace identity and bookmark controls usable on mobile", () => {
    cy.viewport(390, 844);
    cy.get(".workspace-switch").should("be.visible").and("have.attr", "aria-label", "Personal workspace");
    cy.get(".workspace-switch .workspace-avatar").should("be.visible");
    cy.get(".workspace-switch .workspace-name").should("not.be.visible");
    cy.get(".sidebar .nav-item.selected").then(($button) => {
      const button = $button[0].getBoundingClientRect();
      const icon = $button.find("svg")[0].getBoundingClientRect();
      const sidebar = $button.closest(".sidebar")[0].getBoundingClientRect();
      expect(Math.abs((icon.left + icon.right) / 2 - (button.left + button.right) / 2)).to.be.lessThan(1);
      expect(Math.abs((button.left + button.right) / 2 - (sidebar.left + sidebar.right) / 2)).to.be.lessThan(1);
    });
    cy.intercept("POST", "/api/search", {
      statusCode: 200,
      body: { items: [parkingSignal], total: 1, subreddits: ["SomebodyMakeThis"] },
    }).as("bookmarkSearch");
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@bookmarkSearch");
    cy.get('[data-cy="save-post-parking-now"]')
      .should("be.visible")
      .and("have.attr", "aria-label", "Save post")
      .invoke("outerWidth")
      .should("be.gte", 36);
    cy.get('[data-cy="save-post-parking-now"]').then(($button) => {
      const card = $button.closest(".post-card")[0].getBoundingClientRect();
      const actions = $button.closest(".post-actions")[0].getBoundingClientRect();
      const button = $button[0].getBoundingClientRect();
      const icon = $button.find("svg")[0].getBoundingClientRect();
      expect(Math.abs((button.top + button.bottom) / 2 - (card.top + card.bottom) / 2)).to.be.lessThan(5);
      expect(Math.abs((icon.left + icon.right) / 2 - (button.left + button.right) / 2)).to.be.lessThan(1);
      expect(Math.abs((button.left + button.right) / 2 - (actions.left + actions.right) / 2)).to.be.lessThan(1);
    });
  });

  it("contains a long signal feed in a scrollable mobile panel", () => {
    cy.viewport(390, 844);
    cy.intercept("POST", "/api/search", {
      statusCode: 200,
      body: {
        items: Array.from({ length: 10 }, (_, index) => ({
          ...parkingSignal,
          id: `mobile-signal-${index}`,
          title: `${parkingSignal.title} ${index + 1}`,
        })),
        total: 10,
        subreddits: ["SomebodyMakeThis"],
      },
    }).as("longFeedSearch");
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@longFeedSearch");
    cy.get('[data-cy="signal-feed"]').should("have.css", "overflow-y", "auto").then(($feed) => {
      expect($feed[0].scrollHeight).to.be.greaterThan($feed[0].clientHeight);
    });
    cy.get('[data-cy="signal-feed"]').next(".load-more").should("be.visible");
  });

  it("finds Reddit communities by name and adds them alongside presets", () => {
    cy.intercept("GET", "/api/subreddits/search?q=dev", {
      statusCode: 200,
      body: { items: [{ name: "DevOps" }, { name: "devtools" }] },
    }).as("subredditLookup");
    cy.intercept("POST", "/api/search", (request) => {
      expect(request.body.subreddits).to.deep.equal([
        "SomebodyMakeThis",
        "SideProject",
        "InternetIsBeautiful",
        "DevOps",
      ]);
      request.reply({
        statusCode: 200,
        body: { items: [parkingSignal], total: 1, subreddits: request.body.subreddits },
      });
    }).as("searchWithCustomCommunity");

    cy.get('[data-cy="subreddit-search"]').type("dev");
    cy.wait("@subredditLookup");
    cy.contains("h1", "Find the next thing").click();
    cy.get('[role="listbox"][aria-label="Reddit community search results"]').should("not.exist");
    cy.get('[data-cy="subreddit-search"]').focus();
    cy.get('[role="listbox"][aria-label="Reddit community search results"]').should("be.visible");
    cy.get('[data-cy="subreddit-result-DevOps"]').should("be.visible").click();
    cy.get('[data-cy="sub-custom-DevOps"]').should("have.attr", "aria-pressed", "true");
    cy.get('[data-cy="sub-SideProject"]').should("have.class", "active");
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@searchWithCustomCommunity");
  });

  it("searches Reddit, checks the signal, and saves a source post to the board", () => {
    cy.screenshot("idea-radar-homepage", { capture: "viewport" });
    cy.intercept("POST", "/api/search", (request) => {
      expect(request.body).to.deep.include({
        query: "city parking",
        period: "month",
        sort: "top",
      });
      expect(request.body.subreddits).to.include("SomebodyMakeThis");
      request.reply({ statusCode: 200, body: { items: [parkingSignal, tiedSignal, staleSignal, emptyTextSignal], total: 4 } });
    }).as("search");

    cy.get('[data-cy="search-input"]').type("city parking");
    cy.get('[data-cy="period"]').select("month");
    cy.get('[data-cy="sort"]').select("top");
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@search");

    cy.get('[data-cy="post-card"]').should("have.length", 4);
    cy.contains("A parking availability app for city shoppers").should("be.visible");
    cy.contains("unknown date").should("be.visible");
    cy.contains("18").should("be.visible");
    cy.get('[data-cy="sort"]').select("comments");
    cy.get('[data-cy="sort"]').select("relevance");
    cy.get('[data-cy="sort"]').select("top");
    cy.get('[data-cy="export-csv"]').click();
    cy.readFile("cypress/downloads/idea-radar-signals.csv").should("contain", '"A parking map with an empty description","","0","0"');
    cy.get('[data-cy="save-post-parking-now"]').click();
    cy.get('[data-cy="saved-nav"]').click();
    cy.get('[data-cy="post-card"]').should("contain", "A parking availability app for city shoppers");
    cy.get('[data-cy="save-post-parking-now"]').click();
    cy.get('[data-cy="post-card"]').should("not.exist");
  });

  it("turns evidence into a cited brief, tracks its progress, and exports research", () => {
    cy.intercept("POST", "/api/search", {
      statusCode: 200,
      body: { items: [parkingSignal], total: 1, subreddits: ["SomebodyMakeThis"] },
    }).as("loadEvidence");
    cy.intercept("POST", "/api/analyze", (request) => {
      expect(request.body.posts).to.have.length(1);
      expect(request.body.posts[0].url).to.equal(parkingSignal.url);
      request.reply({
        statusCode: 200,
        body: {
          summary: "A specific city-parking pain appears in the source conversation.",
          clusters: [opportunity, secondOpportunity],
        },
      });
    }).as("analysis");

    cy.get('[data-cy="search-input"]').type("city parking");
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@loadEvidence");
    cy.get('[data-cy="analyze"]').click();
    cy.wait("@analysis");
    cy.contains('[data-cy="opportunity"]', "Neighbourhood parking exchange").click();
    cy.contains("SUPPORTING SIGNALS").should("be.visible");
    cy.contains("A parking availability app for city shoppers").should("be.visible");
    cy.get('[data-cy="save-brief"]').click();
    cy.contains('[data-cy="opportunity"]', "Driveway share").click();
    cy.get('[data-cy="save-brief"]').click();
    cy.get('[data-cy="saved-nav"]').click();
    cy.get('[data-cy="saved-brief"]').should("have.length", 2).and("contain", "Neighbourhood parking exchange");
    cy.get('[data-cy="validation-checklist"]').first().find("input").first().check();
    cy.get('[data-cy="brief-status"]').first().select("Building");
    cy.get('[data-cy="brief-note"]').first().type("Interview five city drivers before building the map.");
    cy.get('[data-cy="export-markdown"]').click();
    cy.readFile("cypress/downloads/idea-radar-research.md").should("contain", "Neighbourhood parking exchange");
    cy.get('[data-cy="export-csv"]').click();
    cy.readFile("cypress/downloads/idea-radar-signals.csv").should("contain", "A parking availability app for city shoppers");
    cy.readFile("cypress/downloads/idea-radar-signals.csv").should("contain", '""show me live spaces""');

    cy.reload();
    cy.get('[data-cy="saved-nav"]').click();
    cy.get('[data-cy="brief-status"]').first().should("have.value", "Building");
    cy.get('[data-cy="validation-checklist"]').first().find("input").first().should("be.checked");
    cy.get('[data-cy="brief-note"]').first().should("have.value", "Interview five city drivers before building the map.");
  });

  it("explains when a search returns no matching conversations", () => {
    cy.intercept("POST", "/api/search", {
      statusCode: 200,
      body: { items: [], total: 0, subreddits: ["SomebodyMakeThis"] },
    }).as("emptySearch");

    cy.get('[data-cy="search-input"]').type("very specific nonexistent problem");
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@emptySearch");
    cy.contains("No posts found for this search").should("be.visible");
    cy.get('[data-cy="post-card"]').should("not.exist");
    cy.get('[data-cy="export-markdown"]').click();
    cy.readFile("cypress/downloads/idea-radar-research.md").should("contain", "Saved Reddit signals");
    cy.get('[data-cy="export-csv"]').click();
    cy.readFile("cypress/downloads/idea-radar-signals.csv").should("eq", "subreddit,title,text,score,comments,url");
  });

  it("browses broad Reddit signals when the search box is left blank", () => {
    cy.intercept("POST", "/api/search", (request) => {
      expect(request.body.query).to.equal("");
      request.reply({
        statusCode: 200,
        body: { items: [parkingSignal], total: 1, subreddits: ["SomebodyMakeThis"] },
      });
    }).as("broadSearch");

    cy.get('[data-cy="search-input"]').should("have.value", "");
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@broadSearch");
    cy.get('[data-cy="post-card"]').should("contain", parkingSignal.title);
  });

  it("puts AI synthesis within easy reach on a phone-sized screen", () => {
    cy.viewport(390, 844);
    cy.intercept("POST", "/api/search", {
      statusCode: 200,
      body: { items: [parkingSignal], total: 1, subreddits: ["SomebodyMakeThis"] },
    }).as("mobileSearch");
    cy.intercept("POST", "/api/analyze", {
      statusCode: 200,
      body: { summary: "A recurring parking problem.", clusters: [opportunity] },
    }).as("mobileAnalysis");

    cy.get('[data-cy="search-input"]').type("parking");
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@mobileSearch");
    cy.get('[data-cy="analyze-mobile"]').should("be.visible").and("contain", "Synthesize opportunities").click();
    cy.wait("@mobileAnalysis");
    cy.contains("A recurring parking problem.").should("be.visible");
  });

  it("searches all Reddit, surfaces recurring wording, and saves a reusable search", () => {
    cy.intercept("POST", "/api/search", (request) => {
      expect(request.body.subreddits).to.deep.equal(["all"]);
      request.reply({
        statusCode: 200,
        body: { items: [parkingSignal, sharedParkingSignal], total: 2, subreddits: ["all"] },
      });
    }).as("allRedditSearch");

    cy.get('[data-cy="search-input"]').type("parking");
    cy.get('[data-cy="sub-all"]').click();
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@allRedditSearch");
    cy.get('[data-cy="trends-panel"]').should("contain", "REPEATED SIGNALS")
      .and("contain", "2 posts · 2 communities")
      .and("contain", "City shoppers need a parking availability map");
    cy.get('[data-cy="save-search"]').click();
    cy.get('[data-cy="search-library"] optgroup[label="Saved searches"]')
      .should("contain", "parking · 30 days");
    cy.get('[data-cy="search-library"] optgroup[label="Saved searches"] option')
      .invoke("val")
      .then((id) => cy.get('[data-cy="search-library"]').select(String(id)));
    cy.get('[data-cy="search-input"]').should("have.value", "parking");
    cy.get('[data-cy="sub-all"]').should("have.class", "active");
  });

  it("filters by replies and hides opened posts", () => {
    cy.intercept("POST", "/api/search", {
      statusCode: 200,
      body: { items: [parkingSignal, sharedParkingSignal, olderSignal], total: 3, subreddits: ["SomebodyMakeThis"] },
    }).as("filterSearch");
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@filterSearch");
    cy.get('[data-cy="post-card"]').should("have.length", 3);
    cy.get('[data-cy="min-replies"]').select("20");
    cy.get('[data-cy="post-card"]').should("have.length", 2);
    cy.get('[data-cy="max-age"]').select("30");
    cy.get('[data-cy="post-card"]').should("have.length", 1).and("contain", sharedParkingSignal.title);
    cy.get('[data-cy="hide-seen"]').check();
    cy.get(".post-title").click();
    cy.get('[data-cy="post-card"]').should("not.exist");
    cy.get('[data-cy="hide-seen"]').should("be.checked");
  });

  it("keeps the research controls usable after recovering a damaged local save", () => {
    cy.visit("/", {
      onBeforeLoad(window) {
        window.localStorage.setItem("idea-radar-saved", "{broken-json");
        window.localStorage.setItem("idea-radar-posts", JSON.stringify([parkingSignal]));
      },
    });
    cy.get('[data-cy="saved-nav"]').should("contain", "0");
    cy.get('[data-cy="period"]').select("day");
    cy.get('[data-cy="period"]').select("week");
    cy.get('[data-cy="period"]').select("year");
    cy.get('[data-cy="period"]').select("all");
    cy.get('[data-cy="sort"]').select("new");
    cy.get('[data-cy="sort"]').select("comments");
    cy.get('[data-cy="sort"]').select("relevance");
    cy.get('[data-cy="sort"]').select("top");
  });

  it("asks for a source community before searching", () => {
    cy.intercept("POST", "/api/search", {
      statusCode: 422,
      body: { detail: "Choose at least one subreddit." },
    }).as("noSources");
    cy.get('[data-cy="search-input"]').type("city parking");
    ["SomebodyMakeThis", "SideProject", "InternetIsBeautiful"].forEach((name) => {
      cy.get(`[data-cy="sub-${name}"]`).click();
    });
    cy.get('[data-cy="search-submit"]').click();
    cy.wait("@noSources").its("request.body.subreddits").should("deep.equal", []);
    cy.contains("Choose at least one subreddit").should("be.visible");
  });
});
