# Rules check — Long Tail: Analytics, Data & Media

Source checked 2026-12-11 (public listing text, no login):
https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data

This file separates what the fetched listing actually says from working
assumptions supplied by the project owner, so nobody later mistakes an
assumption for a verified rule.

## Verified on the public listing

- **Track:** dashboards, research tools, embeddable charts, newsletters,
  automated reports and data stories about Solana. "The bar is insight."
  Judging lens: is the insight original and accurate, and would people
  share it? A one-off article does not count — submit the tool that makes
  the output, with sample output.
- **Prizes (cash part):** 1st $3,000 USDC, 2nd $2,000 USDC, 3rd $1,250 USDC,
  each plus a 1-year CoinGecko API Lite plan. 4th and 5th get a 1-year
  Analyst plan only, no cash. Places can go unawarded.
- **Announcement date:** prize terms refer to "the 22 Dec announcement"
  (winners send their CoinGecko account email within 14 days of it).
- **What to submit:** a link to the live app or demo (repo link if there is
  no UI); a **public GitHub repo**; a **demo video of up to 3 minutes**
  (YouTube, Loom or X, viewable by anyone with the link); a **README** with
  setup steps, an **.env.example** (no real keys), a short "How CoinGecko
  API is used" section, a "How Solana is used" section, and **two to four
  screenshots or GIFs** (plus, for an existing project, what was built from
  1 Dec onwards).
- **Attribution:** CoinGecko API data must be attributed wherever it is
  shown, following CoinGecko's attribution guide.
- **Backend / static:** FAQ, verbatim substance — a backend is not needed;
  "a static site that calls the API, with caching, is fine." Note the exact
  wording: the listing blesses a static site calling the API with caching.
  It does not separately discuss a pre-generated snapshot file, so this
  project must make the refresh path obvious (one documented script that
  re-fetches from CoinGecko, timestamp shown in the UI) rather than claim
  the listing explicitly approved snapshots.
- **Core requirements:** CoinGecko API data must be a core part of the
  product (other APIs welcome); the project must use Solana (Solana onchain
  data qualifies on its own).
- **Eligibility:** open to individuals and teams worldwide (subject to
  Superteam Earn terms and CoinGecko regional eligibility). Projects must
  be built during the hackathon; an existing project may enter only with a
  new, clearly separate feature built from 1 Dec, described in the README.
- **One project, one track:** a team may enter several tracks with
  different projects and win once per track. This Atlas is a different
  project from Solana Pool Scout (a Telegram verdict bot in another
  track): different product, different question, different codebase.
- **AI tools:** the listing actively sets builders up with AI coding tools
  (CoinGecko MCP server, Docs MCP, Agent Skill, "so your coding agent
  knows the API"). It contains no prohibition on AI-assisted building; it
  also does not contain a standalone sentence saying "AI is allowed" —
  the encouragement of coding agents is what is actually on the page.
- **Keys and fabrication:** never commit API keys; leaked keys or
  fabricated results take an entry out of the running. Slides/mock-ups
  without a working build, name-only CoinGecko use, reskinned templates,
  and one project in several tracks are not considered for prizes.
- **Analyst access:** complimentary key via access form by 12 Dec 23:59
  UTC, free until 31 Dec 2026 (500k calls, 500 RPM), for your own
  hackathon project only; no sharing, resale, or rate-limit abuse.

## Not shown in the fetched listing text (owner-supplied working facts)

- **Submission deadline / internal target:** the fetched text says only
  "Submit here before the deadline" and does not include the deadline
  timestamp (it likely lives in listing metadata the text fetch did not
  return). Working target supplied by the owner: **submit before the
  morning of 16 Dec 2026 WIB**. Treat that as the operative deadline, but
  it is not verified from this fetch.
- "Static live demo is fine" as a blanket statement — see the exact FAQ
  wording above; our cached-snapshot design follows the caching clause
  and documents its refresh script.
- "Solo + AI allowed" as a single explicit rule — individuals are
  explicitly eligible and AI coding tools are explicitly encouraged, but
  the combined sentence is an owner summary, not listing text.
