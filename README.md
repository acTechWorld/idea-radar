# Signal Found

Signal Found turns conversations on Reddit into evidence-linked project
opportunities. The local web app combines Reddit search, OpenCode-powered
analysis, a saved research board, and Markdown export.

Use the header theme switch to change between dark and light mode; the choice is
remembered in this browser.

## Stack

- React, TypeScript, Vite
- FastAPI and PRAW for Reddit API access
- OpenCode CLI in headless mode for synthesis
- Local browser storage for saved posts, project briefs, status, and notes
- Evidence-linked recurring-signal detection, search history, and validation checklists

## Requirements

- Python 3.11+
- Node.js 20+
- OpenCode CLI authenticated with a configured model provider
- Reddit API app credentials (read-only script app)

## Configure

Copy `.env.example` to `.env` and provide Reddit OAuth credentials. Set
`OPENCODE_MODEL` to a model available to your local OpenCode installation; by
default this uses `openai/gpt-6-luna-fast`. OpenCode may use a hosted provider,
so "headless" means no TUI, not necessarily local inference. No Reddit or AI
credentials are sent to the browser.

## Start locally

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
npm install

./dev.sh
```

Open the local Vite URL printed by npm (normally http://localhost:5173).
Search uses Reddit's official read-only OAuth API and can target selected
communities or all of Reddit. Leaving the query blank browses broad listings.
The app automatically runs a broad search with the default settings when it
opens. It never displays fabricated Reddit posts; if Reddit is unavailable,
you'll see an error or an empty state. Search history, saved searches,
opened-post markers, filters, and project-board data are stored locally in this
browser.

## API

- `GET /api/health` — provider and API status
- `GET /api/subreddits` — suggested communities
- `GET /api/subreddits/search?q=dev` — find public, non-NSFW community names
- `POST /api/search` — search selected communities or all Reddit by query,
  period, and sort; an empty query browses hot/new/top listings
- `POST /api/analyze` — ask OpenCode to cluster up to 25 posts into cited
  opportunity briefs

Analysis is evidence-first: the prompt instructs the model to cite supplied
posts only, suggest concrete validation steps, and not treat upvotes as proof
of demand. Repeated-signal groups are transparent wording matches, not an
AI-generated claim that separate posts describe the same underlying need.

## Test strategy

- `npm test` runs focused unit tests for search ranking and filters, repeated
  signal grouping, search history, date windows, saved-board validation
  checklists, storage recovery, and exports.
- `npm run test:coverage` enforces at least 90% statements, lines, functions,
  and branches for the pure business rules in `src/domain.ts`.
- `npm run test:e2e` launches the UI and runs Cypress browser workflows for
  broad/all-Reddit search, trends, saved searches, filtering/seen posts,
  creating evidence-backed briefs and validation plans, tracking status/notes,
  empty results, and downloads. Reddit/OpenCode are
  stubbed in these user journeys so the tests are repeatable; coverage is
  collected for the same business-rule module and checked against 90%.
- Python API unit tests run with
  `./.venv/bin/python -m unittest discover -s tests -v`.
