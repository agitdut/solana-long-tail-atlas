#!/usr/bin/env node
// Solana Long-Tail Atlas — data refresh.
// Data by CoinGecko API (https://www.coingecko.com/en/api).
//
// Reads COINGECKO_API_KEY from the environment only. The key is sent in the
// x-cg-pro-api-key header and is never logged, written to the snapshot, or
// placed in a URL. Node standard library only; no dependencies.
//
// Usage:
//   COINGECKO_API_KEY=... node scripts/refresh-data.mjs
//
// The sample is deliberately stratified, not a census of Solana: trending
// pools, brand-new pools, the network pool list, and four CoinGecko
// megafilter slices (largest reserves among good-GT-score pools, highest
// 24h volume, established pools aged 30d+, and an active mid-tail band).
// See docs/data-methodology.md for definitions, bias, and limits.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "https://pro-api.coingecko.com/api/v3";
const NETWORK = "solana";
const INCLUDE = "base_token,quote_token,dex";
// Turnover is only defined when the denominator is economically meaningful.
// Drained pools in the unscreened volume slice can report reserves of a
// fraction of a cent against millions of dollars of 24h volume; dividing
// by dust yields ratios in the billions that measure a stale denominator,
// not activity. Those pools stay in the raw sample with reserve and volume
// exactly as reported; only turnover_24h is null below this floor.
const TURNOVER_MIN_RESERVE_USD = 1000;
const OUT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../public/data/snapshot.json",
);

const apiKey = (process.env.COINGECKO_API_KEY || "").trim();
if (!apiKey) {
  console.error("COINGECKO_API_KEY is not set (see .env.example)");
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Sampling plan -----------------------------------------------------------
// Each list is fetched page by page (CoinGecko returns 20 pools per page).
// `checks=good_gt_score` on the reserve slices is a transparent quality
// screen provided by CoinGecko itself: without it, sorting Solana by
// reserve_in_usd_desc is dominated by multi-billion-dollar concentrated-
// liquidity entries with near-zero volume (out-of-range / spoof-priced
// reserves). The volume, trending, new, and mid-tail slices are unscreened
// on purpose, so anomalies stay visible in the Atlas instead of being
// quietly deleted.

const LISTS = [
  {
    id: "trending",
    description: "CoinGecko trending Solana pools, pages 1-2",
    path: `/onchain/networks/${NETWORK}/trending_pools`,
    params: { include: INCLUDE },
    pages: [1, 2],
  },
  {
    id: "new",
    description: "Most recently created Solana pools, pages 1-2",
    path: `/onchain/networks/${NETWORK}/new_pools`,
    params: { include: INCLUDE },
    pages: [1, 2],
  },
  {
    id: "network_pools",
    description: "CoinGecko network pool list for Solana (API default order), pages 1-2",
    path: `/onchain/networks/${NETWORK}/pools`,
    params: { include: INCLUDE },
    pages: [1, 2],
  },
  {
    id: "megafilter_top_reserve",
    description:
      "Megafilter: Solana pools sorted by reserve_in_usd_desc with checks=good_gt_score, pages 1-3",
    path: "/onchain/pools/megafilter",
    params: {
      networks: NETWORK,
      include: INCLUDE,
      sort: "reserve_in_usd_desc",
      checks: "good_gt_score",
    },
    pages: [1, 2, 3],
  },
  {
    id: "megafilter_top_volume",
    description:
      "Megafilter: Solana pools sorted by h24_volume_usd_desc, unscreened, pages 1-3",
    path: "/onchain/pools/megafilter",
    params: { networks: NETWORK, include: INCLUDE, sort: "h24_volume_usd_desc" },
    pages: [1, 2, 3],
  },
  {
    id: "megafilter_established",
    description:
      "Megafilter: pools aged at least 720h (30 days), checks=good_gt_score, sorted by reserve_in_usd_desc, pages 1-2",
    path: "/onchain/pools/megafilter",
    params: {
      networks: NETWORK,
      include: INCLUDE,
      sort: "reserve_in_usd_desc",
      checks: "good_gt_score",
      pool_created_hour_min: 720,
    },
    pages: [1, 2],
  },
  {
    id: "megafilter_mid_tail",
    description:
      "Megafilter: pools aged at least 168h (7 days) with reserve between $1,000 and $50,000, sorted by h24_volume_usd_desc, pages 1-2",
    path: "/onchain/pools/megafilter",
    params: {
      networks: NETWORK,
      include: INCLUDE,
      sort: "h24_volume_usd_desc",
      pool_created_hour_min: 168,
      reserve_in_usd_min: 1000,
      reserve_in_usd_max: 50000,
    },
    pages: [1, 2],
  },
];

// --- Polite HTTP -------------------------------------------------------------
// Sequential requests with a fixed gap (far below Analyst-plan limits),
// a 20s timeout, and up to 3 attempts on 429/5xx or network errors,
// honouring Retry-After when present (capped). Error messages never include
// the response body or any credential.

let lastCallAt = 0;
async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    const gap = Date.now() - lastCallAt;
    if (gap < 400) await sleep(400 - gap);
    lastCallAt = Date.now();
    let res;
    try {
      res = await fetch(url, {
        headers: { "x-cg-pro-api-key": apiKey, accept: "application/json" },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      if (attempt < 3) {
        await sleep(1000 * 2 ** (attempt - 1));
        continue;
      }
      throw new Error(`network error after ${attempt} attempts: ${err.name}`);
    }
    if (res.ok) return res.json();
    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < 3) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const wait =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 30_000)
          : 1000 * 2 ** (attempt - 1);
      await sleep(wait);
      continue;
    }
    throw new Error(`CoinGecko HTTP ${res.status}`);
  }
}

// --- Normalisation -----------------------------------------------------------
// Missing or unparsable API fields stay null. Nothing is estimated or filled
// in from another source.

function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function round(value, digits) {
  if (value === null) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

// Relationship ids look like "solana_<address>"; strip the network prefix
// only as a fallback when the included token record is absent.
function addressFromId(id) {
  if (!id) return null;
  return id.startsWith(`${NETWORK}_`) ? id.slice(NETWORK.length + 1) : id;
}

function normalisePool(item, includedById, listId) {
  const a = item.attributes || {};
  const rel = item.relationships || {};
  const baseId = rel.base_token?.data?.id ?? null;
  const quoteId = rel.quote_token?.data?.id ?? null;
  const dexId = rel.dex?.data?.id ?? null;
  const base = includedById.get(baseId)?.attributes || {};
  const quote = includedById.get(quoteId)?.attributes || {};
  const dex = includedById.get(dexId)?.attributes || {};
  const tx = a.transactions?.h24 || {};
  const buys = num(tx.buys);
  const sells = num(tx.sells);
  const reserve = num(a.reserve_in_usd);
  const volume = num(a.volume_usd?.h24);

  return {
    id: item.id ?? null,
    address: a.address ?? addressFromId(item.id),
    name: a.name ?? null,
    dex: dex.name ?? null,
    dex_id: dexId,
    base_symbol: base.symbol ?? null,
    base_name: base.name ?? null,
    base_address: base.address ?? addressFromId(baseId),
    quote_symbol: quote.symbol ?? null,
    quote_address: quote.address ?? addressFromId(quoteId),
    created_at: a.pool_created_at ?? null,
    age_hours: null, // filled after collection, relative to generated_at
    reserve_usd: reserve,
    volume_24h_usd: volume,
    transactions_24h: buys !== null && sells !== null ? buys + sells : null,
    buyers_24h: num(tx.buyers),
    sellers_24h: num(tx.sellers),
    price_change_24h_pct: num(a.price_change_percentage?.h24),
    base_price_usd: num(a.base_token_price_usd),
    fdv_usd: num(a.fdv_usd),
    market_cap_usd: num(a.market_cap_usd),
    turnover_24h:
      reserve !== null && reserve >= TURNOVER_MIN_RESERVE_USD && volume !== null
        ? round(volume / reserve, 6)
        : null,
    source_lists: [listId],
  };
}

function median(values) {
  const sorted = values.filter((v) => v !== null).sort((x, y) => x - y);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

// --- Main --------------------------------------------------------------------

async function main() {
  const collectionStartedAt = new Date().toISOString();
  const byAddress = new Map();
  const endpoints = [];
  const listReports = [];
  const failedRequests = [];
  let requestCount = 0;
  let recordsSeen = 0;

  for (const list of LISTS) {
    let listRecords = 0;
    for (const page of list.pages) {
      const url = new URL(BASE + list.path);
      for (const [k, v] of Object.entries(list.params)) {
        url.searchParams.set(k, String(v));
      }
      url.searchParams.set("page", String(page));
      const publicUrl = url.toString(); // no key: auth is header-only
      endpoints.push(publicUrl);
      requestCount++;
      let payload;
      try {
        payload = await getJson(url);
      } catch (err) {
        failedRequests.push({ list: list.id, page, url: publicUrl, error: err.message });
        console.error(`WARN ${list.id} page ${page}: ${err.message}`);
        continue;
      }
      const includedById = new Map(
        (payload.included || []).map((entry) => [entry.id, entry]),
      );
      const items = Array.isArray(payload.data) ? payload.data : [];
      listRecords += items.length;
      recordsSeen += items.length;
      for (const item of items) {
        const pool = normalisePool(item, includedById, list.id);
        if (!pool.address) continue;
        const existing = byAddress.get(pool.address);
        if (!existing) {
          byAddress.set(pool.address, pool);
          continue;
        }
        // First sighting wins for measured values (lists are fetched seconds
        // apart); later sightings only fill nulls and extend source_lists.
        for (const [k, v] of Object.entries(pool)) {
          if (k !== "source_lists" && existing[k] === null && v !== null) {
            existing[k] = v;
          }
        }
        if (!existing.source_lists.includes(list.id)) {
          existing.source_lists.push(list.id);
        }
      }
      console.log(`${list.id} page ${page}: ${items.length} pools`);
    }
    listReports.push({
      id: list.id,
      description: list.description,
      pages_requested: list.pages,
      records_returned: listRecords,
    });
  }

  if (!byAddress.size) {
    console.error("No pools returned by any endpoint; snapshot not written.");
    process.exit(1);
  }

  const generatedAt = new Date();
  const pools = [...byAddress.values()];
  for (const pool of pools) {
    const created = pool.created_at ? Date.parse(pool.created_at) : NaN;
    pool.age_hours = Number.isFinite(created)
      ? round((generatedAt.getTime() - created) / 3_600_000, 3)
      : null;
  }
  pools.sort((a, b) => (b.reserve_usd ?? -1) - (a.reserve_usd ?? -1));

  const reserves = pools.map((p) => p.reserve_usd).filter((v) => v !== null);
  const totalReserve = reserves.reduce((s, v) => s + v, 0);
  const top10Reserve = [...reserves]
    .sort((a, b) => b - a)
    .slice(0, 10)
    .reduce((s, v) => s + v, 0);

  const snapshot = {
    generated_at: generatedAt.toISOString(),
    source: "CoinGecko API",
    network: NETWORK,
    endpoints,
    methodology: {
      collection_started_at: collectionStartedAt,
      request_count: requestCount,
      records_seen_before_dedupe: recordsSeen,
      failed_requests: failedRequests,
      turnover_guard: {
        min_reserve_usd: TURNOVER_MIN_RESERVE_USD,
        pools_with_null_turnover: pools.filter((p) => p.turnover_24h === null).length,
        note: "Pools below the reserve floor (or with missing reserve) remain in the raw sample; only turnover_24h is null.",
      },
      sampling_lists: listReports,
      dedupe:
        "Pools are deduplicated by pool address. The first sighting wins for measured values; later sightings only fill null fields and add to source_lists.",
      definitions: {
        reserve_usd: "CoinGecko reserve_in_usd for the pool at fetch time.",
        volume_24h_usd: "CoinGecko volume_usd.h24.",
        transactions_24h: "transactions.h24.buys + transactions.h24.sells (null if either is missing).",
        buyers_24h: "transactions.h24.buyers as reported by CoinGecko.",
        sellers_24h: "transactions.h24.sellers as reported by CoinGecko.",
        price_change_24h_pct: "price_change_percentage.h24 for the base token in this pool.",
        age_hours: "(generated_at - pool_created_at) in hours.",
        turnover_24h: "volume_24h_usd / reserve_usd, a ratio not a percentage. Null when reserve is missing or below $1,000: drained pools can report sub-cent reserves against millions in 24h volume, and dividing by dust produces meaningless billion-scale ratios. The pools themselves stay in the sample with reserve and volume as reported.",
        top10_reserve_share_pct:
          "Share of this sample's total reserve held by its 10 largest-reserve pools. Sample share only, never a Solana-wide share.",
      },
      caveats: [
        "Stratified snapshot, not a census: trending/new/top lists over-represent active and large pools, and the mid-tail band is a filtered slice. Totals describe this sample only.",
        "Lists overlap by design; source_lists records every list a pool appeared in.",
        "Reserve slices use CoinGecko checks=good_gt_score because unscreened reserve sorting on Solana is dominated by multi-billion-dollar concentrated-liquidity entries with near-zero volume. Other slices are unscreened, so implausible reserves or volumes can still appear and are shown as reported.",
        "Concentrated-liquidity reserves are not directly comparable to constant-product reserves, and reserve_in_usd depends on CoinGecko token pricing.",
        "Reported reserves can be internally inconsistent after a collapse (for example a reserve orders of magnitude above the same pool's FDV, or a sub-cent reserve beside millions in 24h volume). Reserve and volume are shown exactly as CoinGecko reports them; turnover_24h is null below a $1,000 reserve floor, and sample totals/top-10 share include reported reserves, so one inconsistent large reserve can move them.",
        "24h volume and transaction counts can include wash trading and bot activity; high turnover is a flag to investigate, not proof of organic demand.",
        "Missing API fields stay null (market_cap_usd is frequently null for long-tail tokens).",
        "Pool age uses CoinGecko pool_created_at; some established venues carry placeholder-like creation timestamps, so very old ages should be read as 'at least this old in the index', not exact launch times.",
        "Values move quickly: this file is one timestamped snapshot, refreshed by re-running scripts/refresh-data.mjs.",
      ],
    },
    pools,
    summary: {
      pool_count: pools.length,
      total_reserve_usd: round(totalReserve, 2),
      total_volume_24h_usd: round(
        pools.reduce((s, p) => s + (p.volume_24h_usd ?? 0), 0),
        2,
      ),
      dex_count: new Set(pools.map((p) => p.dex_id).filter(Boolean)).size,
      median_reserve_usd: round(median(pools.map((p) => p.reserve_usd)), 2),
      median_age_hours: round(median(pools.map((p) => p.age_hours)), 3),
      top10_reserve_share_pct:
        totalReserve > 0 ? round((top10Reserve / totalReserve) * 100, 2) : null,
    },
  };

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(snapshot, null, 2) + "\n");
  console.log(
    `Wrote ${OUT}: ${pools.length} unique pools from ${recordsSeen} records, ` +
      `${requestCount} requests, ${failedRequests.length} failed.`,
  );
  console.log(JSON.stringify(snapshot.summary, null, 2));
}

await main();
