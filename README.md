# Solana Long-Tail Atlas

**Where does liquidity actually sit in Solana's long tail — and how much of the picture is an artefact of how you sampled it?**

The Solana Long-Tail Atlas is an exploratory analytics and media tool that maps one carefully documented, stratified snapshot of Solana DEX pools. It shows liquidity concentration, reserve distribution, venue share, pool age, and 24-hour turnover, then lets anyone filter and inspect every sampled pool.

It deliberately does **not** score pools, issue verdicts, recommend trades, or label anything safe. Its product is the shape of a sample — with the seams labelled.

> Data by **CoinGecko API**. The committed snapshot was generated at **2026-12-11T06:37:32.517Z**. It is a timestamped cached snapshot, not a live or real-time feed.

Built as a new project on **11 December 2026**, during the Long Tail hackathon, for the Analytics, Data & Media track.

- **Live demo:** https://agitdut.github.io/solana-long-tail-atlas/
- **Repository:** https://github.com/agitdut/solana-long-tail-atlas

![Atlas hero and snapshot totals](docs/screenshots/01-hero.png)

## What this snapshot shows

The committed sample contains **254 unique Solana pools across 16 DEXes**, deduplicated from 320 records returned by 16 CoinGecko requests (0 failed). All totals and shares below describe **this stratified sample only**, never Solana as a whole:

- Sample reserves: **$449,061,462.82**; sample 24h volume: **$940,799,752.17**
- Median sampled pool reserve: **$32,786.07**
- The 10 largest sampled pools hold **55.1%** of sample reserves; 53 pools reach about 90%
- **93 sampled pools (37%)** hold under $10,000
- **121 dated sampled pools** were under a week old; 102 were under 24 hours old
- **117 of 199 pools with measurable turnover** traded at least their reported reserve value in 24h

Those numbers come with an important warning. The largest entry, UBF/SOL on PumpSwap, was reported by CoinGecko with a **$95,684,149.6687 reserve beside a $2,163.76 FDV** and a −99.998% 24h price change. We did not silently edit or delete the source value: the Atlas shows it as reported, flags the inconsistency in the pool detail, and explains that this one pool is 21.31% of sample reserves, so the total and concentration share inherit its implausibility. That honesty is part of the project, not a footnote to hide.

## Features

- **Four data stories computed from the snapshot**: concentration, the thin end, age, and churn. Replace the snapshot and the findings rewrite themselves.
- **Four hand-built charts**, with no chart library:
  1. cumulative concentration curve;
  2. reserve distribution in log buckets;
  3. DEX share switchable between reserves, volume, and pool count;
  4. age-versus-depth scatter coloured by turnover.
- **Pool explorer** with text search, DEX/source-list/age filters, a log-scale minimum-reserve control, eight sorts, and table or card views.
- **Pool detail drawer** with reported metrics, source lists, copyable pool/token addresses, and descriptive anomaly notes (for example reserve/FDV inconsistency or dust reserves).
- **Methodology in the product**, generated from metadata in the snapshot itself: request counts, sampling lists, dedupe, turnover guard, endpoints, definitions, and blind spots.
- **Zero runtime dependencies**: plain HTML, CSS, and JavaScript. No trackers, fonts, CDNs, wallet connection, or browser-side API key.

![Concentration, distribution and venue charts](docs/screenshots/02-charts.png)

![Pool explorer](docs/screenshots/03-explorer.png)

![Methodology and blind spots](docs/screenshots/04-methodology.png)

## Run the demo locally

Requirements: Node.js 18+ (only for the optional refresh/test scripts) or any static file server. There is nothing to install.

```sh
git clone https://github.com/agitdut/solana-long-tail-atlas.git
cd solana-long-tail-atlas
npm run serve
```

Then open <http://127.0.0.1:4173/>. `npm run serve` uses Python's standard-library static server; equivalently:

```sh
python3 -m http.server 4173 --directory public --bind 127.0.0.1
```

The committed snapshot means the demo works immediately, without an API key. A public deployment is just the contents of `public/` on any static host.

## How CoinGecko API is used

CoinGecko is the sole market-data source and the core of the product. `scripts/refresh-data.mjs` calls the CoinGecko onchain API on `pro-api.coingecko.com/api/v3`, normalises the response, and writes the cached snapshot that the static site reads.

This is an explicit caching design, stated plainly: **the refresh script calls the API; the browser reads the resulting timestamped JSON.** The page does not claim to be real time, and no API key is exposed to visitors. The snapshot carries `generated_at`, the exact endpoint URLs (without credentials), request/failure counts, sampling lists, definitions, and caveats.

Seven slices are combined because no single ranked list describes a long tail (all requests use `include=base_token,quote_token,dex`; 20 pools per page):

| Slice | Endpoint | Pages |
|---|---|---:|
| Trending | `/onchain/networks/solana/trending_pools` | 1–2 |
| New | `/onchain/networks/solana/new_pools` | 1–2 |
| Network pools | `/onchain/networks/solana/pools` | 1–2 |
| Top reserve | `/onchain/pools/megafilter?networks=solana&sort=reserve_in_usd_desc&checks=good_gt_score` | 1–3 |
| Top volume | `/onchain/pools/megafilter?networks=solana&sort=h24_volume_usd_desc` | 1–3 |
| Established (30d+) | megafilter with `pool_created_hour_min=720&checks=good_gt_score&sort=reserve_in_usd_desc` | 1–2 |
| Mid-tail (7d+, $1k–$50k) | megafilter with `pool_created_hour_min=168&reserve_in_usd_min=1000&reserve_in_usd_max=50000&sort=h24_volume_usd_desc` | 1–2 |

Fields used include pool/token/DEX identity and addresses, creation time, `reserve_in_usd`, 24h volume, buys/sells and buyers/sellers, 24h price change, base-token price, FDV, and market cap. Requests are sequential, spaced by at least 400 ms, time out after 20 seconds, and retry 429/5xx responses at most three times while honouring `Retry-After`.

### Refresh the snapshot

A CoinGecko plan with onchain megafilter access (Analyst or above) is required. Copy `.env.example` as a reference, but pass the key through your shell or secret manager — the script reads only the environment and never loads or writes a key file:

```sh
COINGECKO_API_KEY=your_key_here npm run refresh
```

The key is sent only in the `x-cg-pro-api-key` header. It never appears in a URL, log line, error message, or the snapshot. A refresh makes 16 requests and replaces `public/data/snapshot.json`; review the new timestamp and methodology before publishing it.

## How Solana is used

Solana is the subject and the data domain, not a logo added afterwards. Every API request is scoped to the `solana` network; every record is a Solana DEX pool with its Solana pool and token addresses, venue (PumpSwap, pump.fun, Orca, Meteora, Raydium and others in the committed sample), creation time, reserves, and trading activity. The analysis is built around Solana-specific market structure: extremely fast pool creation, launchpad and AMM venues side by side, dust-reserve pools beside deep established pools, and reserve semantics that differ between concentrated-liquidity and constant-product venues.

No wallet, signing, RPC transaction, or on-chain write is needed for an analytics atlas, and none is performed. Addresses are shown so readers can verify a pool independently on-chain.

## Methodology and bias

The full account is in [docs/data-methodology.md](docs/data-methodology.md). The short version:

- **Stratified snapshot, not a census.** Trending, new, and top lists over-represent active and large pools. The mid-tail band is a filtered, volume-sorted slice, so quiet long-tail pools are under-sampled by construction.
- **Dedupe by pool address.** The first sighting wins for measured values; later sightings fill nulls and extend `source_lists`, because overlap between lists is information.
- **Quality screen named, not hidden.** Reserve slices use CoinGecko's `checks=good_gt_score`, because unscreened Solana reserve sorting was dominated in our 2026-12-11 probe by multi-billion-dollar concentrated-liquidity entries with near-zero volume. Volume, trending, new, network, and mid-tail slices remain unscreened so anomalies stay visible.
- **Turnover guard.** `turnover_24h = volume_24h_usd / reserve_usd`, but it is `null` when reserve is missing or below **$1,000**. Drained pools can report a fraction of a cent beside millions in volume; dividing by dust creates billion-scale nonsense. Those pools remain in the raw sample exactly as reported — only the derived ratio is withheld. In this snapshot, 55 of 254 pools have null turnover.
- **Nulls stay null.** Missing market cap, FDV, age, or trader fields are never estimated or borrowed from another source.
- **Volume is not demand.** Wash trading and bots can inflate volume, transactions, and turnover. High turnover means “investigate”, not “healthy”.
- **Reserves can be inconsistent or incomparable.** Reported values depend on CoinGecko pricing and venue type; a collapsed pool can retain an implausible reserve, as UBF/SOL demonstrates.
- **One moment in time.** New-pool pages churn in minutes. Always read the timestamp.

## How this differs from Solana Pool Scout

This is a separate project from Solana Pool Scout, entered in a different track. Pool Scout is a Telegram bot that evaluates an individual pool and returns a verdict. The Atlas is a static analytics/media publication about the distribution of many pools: no bot, no per-pool verdict, no safety score, no recommendation, and a different codebase and question.

## Project structure

```text
public/
  index.html              page structure and editorial copy
  styles.css              complete responsive design system
  app.js                  charts, findings, explorer, detail drawer
  data/snapshot.json      timestamped CoinGecko snapshot + methodology
scripts/
  refresh-data.mjs        16-request CoinGecko refresh (Node stdlib only)
docs/
  data-methodology.md     sampling, definitions, bias and limits
  rules-check.md          hackathon listing rules vs. working assumptions
  submission-draft.md     submission copy and video storyboard
  screenshots/            four screenshots of the working local site
```

## Tests

```sh
npm test
```

This syntax-checks the browser and refresh JavaScript, parses the snapshot, and checks its basic invariants (pool count, summary consistency, unique addresses, and the turnover guard). The interface was also rendered and inspected locally in Chromium at desktop and mobile sizes.

## Attribution and disclaimer

Data by **CoinGecko API** — <https://www.coingecko.com/en/api>. Attribution is shown in the hero snapshot card and footer wherever the data is presented. CoinGecko and Solana names belong to their respective owners; this independent project is not endorsed by either.

**Not financial advice.** This is descriptive analytics and media. Thin liquidity can mean violent price moves and no exit; reported reserves and volume may be stale, inconsistent, or manufactured. Verify everything on-chain before acting on any of it.

## License

MIT — see [LICENSE](LICENSE). The CoinGecko data snapshot remains subject to CoinGecko's applicable terms.
