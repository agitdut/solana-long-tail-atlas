#!/usr/bin/env node
// Zero-dependency sanity checks for the committed snapshot.
import { readFile } from "node:fs/promises";

const snapshot = JSON.parse(
  await readFile(new URL("../public/data/snapshot.json", import.meta.url), "utf8"),
);
const fail = (message) => { throw new Error(message); };

if (!snapshot.generated_at || snapshot.source !== "CoinGecko API") fail("missing provenance");
if (snapshot.network !== "solana") fail("network is not solana");
if (!Array.isArray(snapshot.pools) || snapshot.pools.length !== snapshot.summary.pool_count) {
  fail("pool count does not match summary");
}
if (new Set(snapshot.pools.map((p) => p.address)).size !== snapshot.pools.length) {
  fail("duplicate pool addresses");
}
const floor = snapshot.methodology.turnover_guard.min_reserve_usd;
for (const pool of snapshot.pools) {
  if ((pool.reserve_usd === null || pool.reserve_usd < floor) && pool.turnover_24h !== null) {
    fail(`turnover guard violated for ${pool.address}`);
  }
}
const reserve = snapshot.pools.reduce((sum, p) => sum + (p.reserve_usd ?? 0), 0);
if (Math.abs(reserve - snapshot.summary.total_reserve_usd) > 0.02) fail("reserve total mismatch");
console.log(`OK: ${snapshot.pools.length} unique Solana pools, snapshot ${snapshot.generated_at}`);
