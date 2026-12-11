# Data methodology — Solana Long-Tail Atlas

Data by CoinGecko API. One script, `scripts/refresh-data.mjs` (Node
standard library only), fetches a stratified snapshot of Solana pools and
writes `public/data/snapshot.json`. The API key comes from the
`COINGECKO_API_KEY` environment variable, is sent only in the
`x-cg-pro-api-key` header, and never appears in URLs, logs, or the
snapshot.

## The snapshot in this repo

- Generated: **2026-12-11T06:37:32.517Z** (13:37 WIB)
- 16 sequential requests, 0 failures, 320 records returned,
  **254 unique pools** after dedupe by pool address, 16 DEXes
- Sample totals (this sample only, never Solana-wide):
  total reserve $449,061,462.82 · total 24h volume $940,799,752.17 ·
  median reserve $32,786.07 · median age 347.553h ·
  top-10 pools hold 55.1% of sample reserve
- DEX spread: PumpSwap 108, pump.fun 31, Orca 28, Meteora 26,
  Raydium CLMM 22, Raydium 20, PancakeSwap v3 (Solana) 5, and 9 more
  venues with 1–2 pools each
- 55 pools appear in more than one sampling list; `source_lists` records
  every list a pool came from

Re-running the script replaces these numbers; the JSON carries its own
`generated_at`, endpoint list, and methodology block, and this document
describes the run above.

## Sampling: seven lists, on purpose

CoinGecko returns 20 pools per page. No single list describes the long
tail, so the Atlas combines seven slices (all with
`include=base_token,quote_token,dex`):

| List | Endpoint (host `pro-api.coingecko.com/api/v3`) | Pages |
|---|---|---|
| `trending` | `/onchain/networks/solana/trending_pools` | 1–2 |
| `new` | `/onchain/networks/solana/new_pools` | 1–2 |
| `network_pools` | `/onchain/networks/solana/pools` (API default order) | 1–2 |
| `megafilter_top_reserve` | `/onchain/pools/megafilter?networks=solana&sort=reserve_in_usd_desc&checks=good_gt_score` | 1–3 |
| `megafilter_top_volume` | `/onchain/pools/megafilter?networks=solana&sort=h24_volume_usd_desc` | 1–3 |
| `megafilter_established` | megafilter, `pool_created_hour_min=720&checks=good_gt_score&sort=reserve_in_usd_desc` | 1–2 |
| `megafilter_mid_tail` | megafilter, `pool_created_hour_min=168&reserve_in_usd_min=1000&reserve_in_usd_max=50000&sort=h24_volume_usd_desc` | 1–2 |

The exact URLs fetched are in `snapshot.json` under `endpoints`.

**Why `checks=good_gt_score` on the reserve slices:** unscreened
`reserve_in_usd_desc` sorting on Solana is dominated by concentrated-
liquidity entries reporting multi-billion-dollar reserves with near-zero
volume (in a probe on 2026-12-11, the top unscreened entries reported
roughly $9.8B, $8.2B and $8.2B, the latter two with $0 24h volume).
`good_gt_score` is CoinGecko's own quality check, applied transparently
and named here — not a hand-picked blocklist. The volume, trending, new,
network and mid-tail slices are unscreened on purpose, so anomalies stay
visible instead of being quietly deleted.

Requests are sequential with a 400 ms minimum gap, a 20 s timeout, and at
most 3 attempts on 429/5xx (honouring `Retry-After`). A failed page is
recorded in `methodology.failed_requests` and the run continues; the
snapshot is only written if at least one pool came back.

## Dedupe and field definitions

Pools are deduplicated by pool address. The first sighting wins for
measured values (lists are fetched seconds apart); later sightings only
fill null fields and extend `source_lists`. Missing or unparsable API
fields stay `null` — nothing is estimated or borrowed from another
source.

- `reserve_usd` — CoinGecko `reserve_in_usd`, copied as reported
- `volume_24h_usd` — `volume_usd.h24`
- `transactions_24h` — `transactions.h24.buys + sells` (null if either
  is missing); `buyers_24h` / `sellers_24h` as reported
- `price_change_24h_pct` — `price_change_percentage.h24`, base token in
  this pool
- `age_hours` — `generated_at − pool_created_at`, in hours
- `turnover_24h` — `volume_24h_usd / reserve_usd` (a ratio, not a
  percentage), **null when reserve is missing or below $1,000** (see
  below)
- `summary.top10_reserve_share_pct` — share of *this sample's* reserve in
  its 10 largest pools
- Token/DEX names and symbols come from the `included` base/quote/dex
  records; addresses fall back to the relationship id only if an included
  record is absent

## The turnover guard (drained pools)

The unscreened volume slice contains drained pools reporting reserves of
a fraction of a cent against millions of dollars of 24h volume — e.g. a
reserve of $0.0002 beside $7.4M of volume. Dividing by dust yields
"turnover" in the tens of billions, which measures a stale denominator,
not activity, and would destroy any chart scale.

Treatment, applied consistently in the script, the snapshot, and this
document: **those pools stay in the raw sample with reserve and volume
exactly as CoinGecko reports them; only `turnover_24h` is null when
reserve is missing or below $1,000.** In this snapshot that is 55 of 254
pools (`methodology.turnover_guard` in the JSON records the floor and
count). The highest surviving turnover is 1,375× — still an anomaly flag,
not a badge of health. Anyone who wants the unguarded ratio can recompute
it from the preserved raw fields.

## Bias and limits — read before quoting a number

- **Stratified snapshot, not a census.** Trending/new/top lists
  over-represent active and large pools; the mid-tail band is a filtered
  slice ($1k–$50k reserve, 7d+ old, volume-sorted), so quiet long-tail
  pools are under-sampled by construction. Totals and shares describe
  this sample only.
- **Reported reserves can be internally inconsistent.** The largest
  reserve in this snapshot, UBF/SOL on PumpSwap, is **$95,684,149.6687
  exactly as the CoinGecko API reported it** (`reserve_in_usd`, copied,
  not computed by us) — beside an FDV of $2,163.76 and a −99.998% 24h
  price change in the same record. That one entry is 21.31% of sample
  reserve, so the total and the 55.1% top-10 share inherit its
  implausibility. We show it as reported and flag it, rather than
  silently editing a source value; concentration claims should be read
  with this pool in mind (and ideally shown with/without flagged
  outliers in the UI).
- **Reserve semantics differ by venue.** Concentrated-liquidity reserves
  are not directly comparable to constant-product reserves, and
  `reserve_in_usd` depends on CoinGecko's token pricing.
- **Volume is not demand.** 24h volume and transaction counts can include
  wash trading and bots; several top-volume pools pair millions in volume
  with dust reserves. High turnover means "investigate", not "healthy".
- **Missing data is common in the long tail.** In this snapshot:
  `market_cap_usd` null for 130/254 pools, `fdv_usd` null for 18,
  `reserve_usd` null for 1. Nulls are preserved, never imputed.
- **Age caveats.** `pool_created_at` is CoinGecko's index timestamp; some
  established venues carry placeholder-like creation times (e.g. exactly
  midnight), so very old ages mean "at least this old in the index", not
  an exact launch moment. Ages here span 0.005h to 26,794h.
- **One moment in time.** New-pool pages churn in minutes; a refresh
  minutes later already returned a different pool count. The UI must show
  `generated_at` and present this as a timestamped snapshot that one
  documented script regenerates.
- **Overlap is information, not duplication.** A pool in both `trending`
  and `megafilter_top_volume` is telling you something; `source_lists`
  keeps that visible after dedupe.

## Reproducing

```sh
COINGECKO_API_KEY=your_key node scripts/refresh-data.mjs
```

Requires a CoinGecko plan with onchain megafilter access (Analyst or
above). 16 requests per refresh.
