# Superteam submission fields — Solana Long-Tail Atlas

## Project name

Solana Long-Tail Atlas

## One-liner

An exploratory atlas of Solana's long tail that shows where sampled liquidity sits — and labels exactly how the sample can mislead you.

## Description

Solana creates DEX pools faster than liquidity can fill them, but most dashboards either show a ranked list or pretend a ranked list is the whole chain. The Solana Long-Tail Atlas asks a more honest question: in one documented, stratified snapshot, where does the money sit, how old are the pools, which venues hold the depth, how hard does the tail churn — and where do the data themselves break?

One Node script makes 16 CoinGecko onchain API requests across seven Solana slices: trending, new, network pools, top reserve, top volume, established pools aged 30 days or more, and an active $1k–$50k mid-tail band. It deduplicates by pool address, preserves nulls and source-list overlap, and writes a timestamped cached snapshot with its endpoints, definitions, failures, and caveats embedded. The committed snapshot (2026-12-11T06:37:32.517Z) contains 254 unique pools across 16 DEXes from 320 records, with no failed requests.

The zero-dependency static site turns that snapshot into four automatically computed findings, four hand-built charts (concentration curve, log-bucket reserve distribution, switchable DEX share, and age-versus-depth turnover scatter), a searchable/filterable/sortable pool explorer, detail drawers with copyable Solana addresses, and a methodology section generated from the snapshot metadata.

In this sample — and the product says “sample” everywhere, never Solana as a whole — the top 10 pools hold 55.1% of $449.06M in sample reserves, the median pool holds $32,786.07, 93 pools hold under $10,000, and 117 of 199 measurable pools traded at least their reserve value in 24 hours. It also surfaces the uncomfortable part: the largest reported reserve, UBF/SOL at $95.68M beside a $2,164 FDV, is internally inconsistent. We show it exactly as CoinGecko reported it, flag it in the UI, and explain its effect on the totals instead of quietly cleaning the story. Drained dust-reserve pools likewise stay in the raw data; only their meaningless turnover ratio is withheld below a $1,000 reserve floor.

This is descriptive analytics and media: no bot, no safety score, no verdict, and no trade recommendation. It is a different project, question, and codebase from Solana Pool Scout in another track.

## How CoinGecko API is used

CoinGecko is the sole market-data source. `scripts/refresh-data.mjs` calls the Solana trending, new, and network pool endpoints plus four onchain megafilter slices, using pool/token/DEX identity, addresses, creation time, reserves, 24h volume and transactions, traders, price change, price, FDV, and market cap. The API key comes only from `COINGECKO_API_KEY` in the environment and is sent in a header.

Honest caching note: the refresh script calls the API and caches a timestamped JSON snapshot; the static browser app reads that cache. This keeps the key out of the browser and makes provenance reproducible. The UI displays the snapshot time and never claims to be live or real time. Data by CoinGecko API, attributed in the hero and footer.

## How Solana is used

Every request is scoped to the Solana network and every record is a Solana DEX pool with Solana addresses and venue. The analysis is designed for Solana market structure: launchpad and AMM venues together, pools created minutes ago beside established pools, dust reserves beside deep liquidity, and different reserve semantics across concentrated-liquidity and constant-product venues. No wallet or transaction is required; addresses are provided for independent on-chain verification.

## Built during the hackathon

New project built for this track on 11 December 2026, during the hackathon: sampling design and refresh pipeline, snapshot schema and methodology, findings engine, four charts, explorer and detail UI, responsive design, screenshots, and demo video.

## Repository

https://github.com/agitdut/solana-long-tail-atlas

## Live demo

https://agitdut.github.io/solana-long-tail-atlas/

## Demo video

{{VIDEO_URL}}
