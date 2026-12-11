/* Solana Long-Tail Atlas
   Zero dependencies. The only network request this page ever makes is for
   ./data/snapshot.json sitting next to it. Every figure, finding and chart
   is computed here, at runtime, from that file — nothing is hardcoded.
   Descriptive analytics only: no scores, no verdicts, no recommendations. */

"use strict";

/* ---------------------------------------------------------------- helpers */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

function median(xs) {
  const a = xs.filter((x) => x !== null).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2,
});
const usdFull = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0,
});
const intFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function fmtUSD(v) {
  if (v === null) return "—";
  if (v !== 0 && Math.abs(v) < 0.01) return "<$0.01";
  if (v !== 0 && Math.abs(v) < 1) return "$" + v.toFixed(2);
  if (Math.abs(v) < 10000) return usdFull.format(v);
  return usdCompact.format(v);
}
function fmtPrice(v) {
  if (v === null) return "—";
  if (v === 0) return "$0";
  if (Math.abs(v) >= 1) return "$" + v.toLocaleString("en-US", { maximumFractionDigits: 4 });
  if (Math.abs(v) >= 0.0001) return "$" + v.toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
  return "$" + v.toFixed(10).replace(/0+$/, "").replace(/\.$/, "");
}
const fmtInt = (v) => (v === null ? "—" : intFmt.format(Math.round(v)));
const fmtPct = (v, digits = 1) =>
  v === null || !Number.isFinite(v) ? "—" : v.toFixed(digits).replace(/\.0+$/, "") + "%";
const fmtSignedPct = (v) => {
  if (v === null) return "—";
  if (Math.abs(v) < 0.05) return "0.0%";
  return (v > 0 ? "+" : "") + (Math.abs(v) >= 1000 ? intFmt.format(Math.round(v)) : v.toFixed(1)) + "%";
};
const fmtTurnover = (v) =>
  v === null ? "—" : (v >= 100 ? intFmt.format(Math.round(v)) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + "×";

function fmtAge(hours) {
  if (hours === null) return "—";
  if (hours < 1) return Math.max(1, Math.round(hours * 60)) + " min";
  if (hours < 48) return (Math.round(hours * 10) / 10).toString().replace(/\.0$/, "") + " h";
  const days = hours / 24;
  if (days < 90) return (Math.round(days * 10) / 10).toString().replace(/\.0$/, "") + " days";
  if (days < 730) return Math.round(days / 30.44) + " mo";
  return (days / 365.25).toFixed(1) + " yrs";
}
const prettySource = (s) => String(s).replace(/^megafilter_/, "megafilter · ").replace(/_/g, " ");
const shortAddr = (a) => (!a ? "—" : a.length > 14 ? a.slice(0, 6) + "…" + a.slice(-4) : a);
const plural = (n, word) => `${fmtInt(n)} ${word}${n === 1 ? "" : "s"}`;

/* ------------------------------------------------------------------- state */

const state = {
  data: null,
  pools: [],
  stats: null,
  dexMeasure: "reserve",
  view: "table",
  shown: 40,
  filtered: [],
};
const PAGE = 40;

/* ------------------------------------------------------------- normalising */

function normalise(raw, i, generatedAt) {
  const reserve = num(raw.reserve_usd);
  const volume = num(raw.volume_24h_usd);
  /* Deliberately NOT recomputed when null: the snapshot nulls turnover below
     a reserve floor, because dividing real volume by dust invents monsters. */
  const turnover = num(raw.turnover_24h);

  let age = num(raw.age_hours);
  if (age === null && raw.created_at && generatedAt) {
    const t = Date.parse(raw.created_at);
    if (Number.isFinite(t)) age = Math.max(0, (generatedAt - t) / 3.6e6);
  }

  const base = raw.base_symbol || "?";
  const quote = raw.quote_symbol || "?";
  return {
    key: i,
    id: raw.id ?? null,
    address: raw.address || "",
    name: raw.name || `${base} / ${quote}`,
    dex: raw.dex || raw.dex_id || "Unknown venue",
    dexId: raw.dex_id || "",
    base, quote,
    baseName: raw.base_name || "",
    baseAddress: raw.base_address || "",
    quoteAddress: raw.quote_address || "",
    createdAt: raw.created_at || null,
    age, reserve, volume, turnover,
    tx: num(raw.transactions_24h),
    buyers: num(raw.buyers_24h),
    sellers: num(raw.sellers_24h),
    change: num(raw.price_change_24h_pct),
    price: num(raw.base_price_usd),
    fdv: num(raw.fdv_usd),
    mcap: num(raw.market_cap_usd),
    sources: Array.isArray(raw.source_lists) ? raw.source_lists.map(String) : [],
  };
}

function computeStats(pools, summary = {}) {
  const withReserve = pools.filter((p) => p.reserve !== null);
  const byReserve = [...withReserve].sort((a, b) => b.reserve - a.reserve);
  const totalReserve = sum(withReserve.map((p) => p.reserve)) || num(summary.total_reserve_usd) || 0;
  const totalVolume =
    sum(pools.filter((p) => p.volume !== null).map((p) => p.volume)) ||
    num(summary.total_volume_24h_usd) || 0;
  const shareOf = (n) =>
    totalReserve ? (sum(byReserve.slice(0, n).map((p) => p.reserve)) / totalReserve) * 100 : null;
  const poolsToReach = (pct) => {
    if (!totalReserve) return null;
    let acc = 0;
    for (let i = 0; i < byReserve.length; i++) {
      acc += byReserve[i].reserve;
      if ((acc / totalReserve) * 100 >= pct) return i + 1;
    }
    return byReserve.length;
  };

  const dexes = new Map();
  for (const p of pools) {
    if (!dexes.has(p.dex)) dexes.set(p.dex, { name: p.dex, pools: 0, reserve: 0, volume: 0 });
    const d = dexes.get(p.dex);
    d.pools += 1;
    d.reserve += p.reserve || 0;
    d.volume += p.volume || 0;
  }

  return {
    byReserve,
    totalReserve,
    totalVolume,
    dexes: [...dexes.values()],
    medianReserve: median(withReserve.map((p) => p.reserve)) ?? num(summary.median_reserve_usd),
    meanReserve: withReserve.length ? totalReserve / withReserve.length : null,
    medianAge: median(pools.map((p) => p.age)) ?? num(summary.median_age_hours),
    top10Share: shareOf(10) ?? num(summary.top10_reserve_share_pct),
    top1Share: shareOf(1),
    poolsTo50: poolsToReach(50),
    poolsTo90: poolsToReach(90),
    knownAge: pools.filter((p) => p.age !== null),
    maxReserve: byReserve.length ? byReserve[0].reserve : 0,
  };
}

/* ----------------------------------------------------------------- tooltip */

const tooltip = $("#tooltip");
function showTip(html, x, y) {
  tooltip.innerHTML = html;
  tooltip.hidden = false;
  moveTip(x, y);
}
function moveTip(x, y) {
  const r = tooltip.getBoundingClientRect();
  tooltip.style.left = clamp(x + 14, 8, innerWidth - r.width - 8) + "px";
  tooltip.style.top = clamp(y - r.height - 12, 8, innerHeight - r.height - 8) + "px";
}
const hideTip = () => { tooltip.hidden = true; };

function bindTip(el, html) {
  el.addEventListener("pointerenter", (e) => showTip(html, e.clientX, e.clientY));
  el.addEventListener("pointermove", (e) => moveTip(e.clientX, e.clientY));
  el.addEventListener("pointerleave", hideTip);
  el.addEventListener("focus", () => {
    const r = el.getBoundingClientRect();
    showTip(html, r.left + r.width / 2, r.top);
  });
  el.addEventListener("blur", hideTip);
}

/* ------------------------------------------------------------------- hero */

function renderHero() {
  const { data, pools, stats } = state;
  const t = data.generated_at ? Date.parse(data.generated_at) : NaN;
  if (Number.isFinite(t)) {
    const d = new Date(t);
    const stamp = new Intl.DateTimeFormat("en-GB", {
      day: "numeric", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false,
    }).format(d);
    const hoursAgo = (Date.now() - t) / 3.6e6;
    const rel = hoursAgo < 0.75 ? "just now"
      : hoursAgo < 48 ? `${Math.round(hoursAgo)}h before you opened this`
      : `${Math.round(hoursAgo / 24)} days before you opened this`;
    $("#snapshot-when").textContent = `${stamp} UTC`;
    $("#footer-snapshot").textContent =
      `Snapshot of ${stamp} UTC (${rel}). A static file, not a live feed — the market has moved since.`;
  } else {
    $("#snapshot-when").textContent = "Undated snapshot";
  }
  const net = data.network || "Solana";
  $("#snapshot-network").textContent = net.charAt(0).toUpperCase() + net.slice(1);
  $("#snapshot-count").textContent = fmtInt(pools.length);
  $("#snapshot-source").textContent = data.source || "CoinGecko API";

  /* The whole argument of the page, in one glyph: depth, deepest first. */
  const ranked = stats.byReserve.filter((p) => p.reserve > 0);
  const glyph = $("#tail-glyph");
  if (!ranked.length) { glyph.innerHTML = ""; return; }
  const BARS = Math.min(96, ranked.length);
  const lo = Math.log10(Math.max(1, ranked[ranked.length - 1].reserve));
  const hi = Math.log10(ranked[0].reserve);
  const span = Math.max(0.5, hi - lo);
  let html = "";
  for (let i = 0; i < BARS; i++) {
    const p = ranked[Math.round((i / Math.max(1, BARS - 1)) * (ranked.length - 1))];
    const h = 4 + 96 * clamp((Math.log10(Math.max(1, p.reserve)) - lo) / span, 0, 1);
    html += `<i class="${p.reserve < 10000 ? "thin" : ""}" style="height:${h.toFixed(1)}%"></i>`;
  }
  glyph.innerHTML = html;
  $("#glyph-caption").textContent =
    (ranked.length > BARS
      ? `${fmtInt(ranked.length)} pools sampled evenly, deepest first`
      : `One bar per pool, deepest first`) +
    ` — log scale, ${fmtUSD(ranked[0].reserve)} down to ${fmtUSD(ranked[ranked.length - 1].reserve)}.`;
}

function renderKpis() {
  const { pools, stats } = state;
  const young = stats.knownAge.filter((p) => p.age < 24 * 7).length;
  const set = (id, value, sub) => {
    $(id).textContent = value;
    $(id + "-sub").textContent = sub;
  };
  set("#kpi-pools", fmtInt(pools.length),
    stats.knownAge.length
      ? `${fmtPct((young / stats.knownAge.length) * 100, 0)} of dated sampled pools are under a week old`
      : "in this snapshot");
  set("#kpi-reserve", fmtUSD(stats.totalReserve),
    stats.top1Share !== null ? `deepest sampled pool alone: ${fmtPct(stats.top1Share)}` : "");
  set("#kpi-volume", fmtUSD(stats.totalVolume),
    stats.totalReserve ? `${fmtTurnover(stats.totalVolume / stats.totalReserve)} of sample reserves, in a day` : "");
  set("#kpi-median", fmtUSD(stats.medianReserve),
    stats.meanReserve && stats.medianReserve
      ? `mean is ${fmtUSD(stats.meanReserve)} — the head drags it up`
      : "half are thinner than this");
  set("#kpi-top10", fmtPct(stats.top10Share),
    stats.poolsTo90 ? `${plural(stats.poolsTo90, "pool")} reach 90% of sample reserves` : "");
  set("#kpi-dexes", fmtInt(stats.dexes.length),
    stats.medianAge !== null ? `median sampled pool age ${fmtAge(stats.medianAge)}` : "venues represented");
}

/* --------------------------------------------------------------- findings */

function renderFindings() {
  const { pools, stats } = state;
  const cards = [];

  /* 1 — concentration */
  if (stats.top10Share !== null && stats.poolsTo50) {
    const rest = pools.length - stats.poolsTo90;
    cards.push({
      label: "Concentration",
      stat: fmtPct(stats.top10Share),
      title: "of this sample's reserves sit in ten pools",
      body: `It takes just <strong>${plural(stats.poolsTo50, "pool")}</strong> to reach half of every ` +
        `dollar in this sample, and <strong>${fmtInt(stats.poolsTo90)}</strong> to reach 90%. ` +
        (rest > 0
          ? `The remaining <strong>${plural(rest, "pool")}</strong> — this sample's long tail — split the last tenth between them.`
          : `There is barely a tail beyond them in this snapshot.`),
      caveat: "A sample share, never a Solana-wide one — ranked lists flatter the head, and this page cannot measure the full chain.",
    });
  }

  /* 2 — how thin thin is */
  const withReserve = pools.filter((p) => p.reserve !== null);
  const under10k = withReserve.filter((p) => p.reserve < 10000);
  if (withReserve.length && under10k.length) {
    const theirShare = stats.totalReserve
      ? (sum(under10k.map((p) => p.reserve)) / stats.totalReserve) * 100 : null;
    cards.push({
      label: "The thin end",
      stat: fmtPct((under10k.length / withReserve.length) * 100, 0),
      title: "of sampled pools hold under $10,000",
      body: `That is <strong>${plural(under10k.length, "pool")}</strong> sharing ` +
        `<strong>${theirShare !== null && theirShare < 0.1 ? "under 0.1%" : fmtPct(theirShare)}</strong> of sample reserves. ` +
        `The median sampled pool holds <strong>${fmtUSD(stats.medianReserve)}</strong>; ` +
        ((stats.byReserve[stats.byReserve.length - 1]?.reserve ?? 1) < 1
          ? `and the thinnest in the sample is <strong>dust — under a dollar</strong>. `
          : `the thinnest in the sample holds <strong>${fmtUSD(stats.byReserve[stats.byReserve.length - 1]?.reserve ?? null)}</strong>. `) +
        `At that depth a single modest order is the price.`,
      caveat: "The source lists shape this mix (see methodology). Thin is a description, not a judgement — new pools start thin.",
    });
  } else if (stats.medianReserve !== null) {
    cards.push({
      label: "The thin end",
      stat: fmtUSD(stats.medianReserve),
      title: "is the median sampled pool",
      body: `Half the pools in this snapshot hold less than that, while the mean of ` +
        `<strong>${fmtUSD(stats.meanReserve)}</strong> shows how hard a few deep pools pull the average.`,
      caveat: "Within this sample, medians describe the typical pool; means describe the money.",
    });
  }

  /* 3 — age */
  if (stats.knownAge.length) {
    const day = stats.knownAge.filter((p) => p.age < 24);
    const week = stats.knownAge.filter((p) => p.age < 24 * 7);
    const old = stats.knownAge.filter((p) => p.age >= 24 * 30);
    const oldReserve = stats.totalReserve
      ? (sum(old.map((p) => p.reserve || 0)) / stats.totalReserve) * 100 : null;
    cards.push({
      label: "Age",
      stat: fmtPct((week.length / stats.knownAge.length) * 100, 0),
      title: "of dated sampled pools are under a week old",
      body: `<strong>${plural(day.length, "pool")}</strong> had not existed a day before the snapshot; ` +
        `the median dated sampled pool is <strong>${fmtAge(stats.medianAge)}</strong> old. ` +
        (old.length
          ? `Sampled pools over 30 days are <strong>${fmtPct((old.length / stats.knownAge.length) * 100, 0)}</strong> of the dated count` +
            (oldReserve !== null ? ` but hold <strong>${fmtPct(oldReserve, 0)}</strong> of sample reserves.` : `.`)
          : `Not one dated sampled pool has reached 30 days.`),
      caveat: `New-pool and established-pool lists both feed this sample, so the age mix is partly by design. ${fmtInt(stats.knownAge.length)} of ${fmtInt(pools.length)} pools report a creation time.`,
    });
  }

  /* 4 — churn anomalies */
  const withTurnover = pools.filter((p) => p.turnover !== null && p.reserve > 0);
  if (withTurnover.length) {
    const hot = withTurnover.filter((p) => p.turnover >= 1);
    const hottest = [...withTurnover].sort((a, b) => b.turnover - a.turnover)[0];
    cards.push({
      label: "Churn",
      stat: fmtInt(hot.length),
      title: hot.length === 1 ? "sampled pool traded its whole depth in a day" : "sampled pools traded their whole depth in a day",
      body: `<strong>${fmtPct((hot.length / withTurnover.length) * 100, 0)}</strong> of measurable sampled pools ` +
        `turned over at least 1.0× their reserves in 24h. The extreme is <strong>${esc(hottest.name)}</strong> ` +
        `on ${esc(hottest.dex)}: <strong>${fmtTurnover(hottest.turnover)}</strong> — ${fmtUSD(hottest.volume)} ` +
        `of volume through ${fmtUSD(hottest.reserve)} of liquidity.`,
      caveat: "Turnover this high is an anomaly, not applause: bot churn and wash volume look exactly like this.",
    });
  }

  $("#findings-grid").innerHTML = cards.length
    ? cards.map((c) => `
      <article class="finding">
        <p class="card-label">${esc(c.label)}</p>
        <p class="finding-stat">${esc(c.stat)}</p>
        <h3>${esc(c.title)}</h3>
        <p class="body">${c.body}</p>
        <p class="caveat">${esc(c.caveat)}</p>
      </article>`).join("")
    : `<p class="chart-empty">This snapshot does not carry enough fields to draw findings from.</p>`;
}

/* ------------------------------------------------------------------ charts */

const svgOpen = (w, h, label) =>
  `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">`;
const chartWidth = (el) => Math.max(300, Math.floor(el.clientWidth || 640));

function niceTicks(max, count = 5) {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const ticks = [];
  for (let v = 0; v <= max + step * 0.001; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return ticks;
}

/* --- cumulative concentration --- */
function chartConcentration() {
  const el = $("#chart-concentration");
  const { byReserve, totalReserve, poolsTo50, poolsTo90, top10Share } = state.stats;
  const ranked = byReserve.filter((p) => p.reserve > 0);
  if (ranked.length < 2 || !totalReserve) {
    el.innerHTML = `<p class="chart-empty">Not enough reserve data to draw a concentration curve.</p>`;
    return;
  }
  const W = chartWidth(el), H = W < 560 ? 300 : 360;
  const m = { t: 18, r: 16, b: 44, l: 52 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const n = ranked.length;

  let acc = 0;
  const pts = ranked.map((p, i) => {
    acc += p.reserve;
    return { rank: i + 1, pool: p, cum: (acc / totalReserve) * 100 };
  });
  const x = (rank) => m.l + (n === 1 ? 0 : ((rank - 1) / (n - 1)) * iw);
  const y = (pct) => m.t + ih - (pct / 100) * ih;

  /* Decimate for the path, keep every point for hover. */
  const step = Math.max(1, Math.floor(n / 400));
  const drawn = pts.filter((_, i) => i % step === 0 || i === n - 1);
  const line = drawn.map((p, i) => `${i ? "L" : "M"}${x(p.rank).toFixed(1)},${y(p.cum).toFixed(1)}`).join(" ");
  const area = `${line} L${x(n).toFixed(1)},${y(0)} L${x(1).toFixed(1)},${y(0)} Z`;

  let s = svgOpen(W, H,
    `Cumulative concentration curve for this snapshot. Its ten deepest pools hold ${fmtPct(top10Share)} of sample reserves; ` +
    `${poolsTo50} pools reach half and ${poolsTo90} reach ninety percent, out of ${n} pools.`);
  for (const t of [0, 25, 50, 75, 100]) {
    s += `<line class="grid-line" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/>
          <text class="tick-label" x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${t}%</text>`;
  }
  for (const t of niceTicks(n, W < 560 ? 4 : 6).filter((t) => t >= 1)) {
    s += `<text class="tick-label" x="${x(t)}" y="${H - m.b + 20}" text-anchor="middle">${fmtInt(t)}</text>`;
  }
  s += `<line class="parity" x1="${x(1)}" y1="${y(0)}" x2="${x(n)}" y2="${y(100)}"/>
        <text class="tick-label" x="${m.l + iw * 0.56}" y="${y(38)}">if liquidity were even</text>
        <path class="curve-area" d="${area}"/><path class="curve" d="${line}"/>`;

  const marker = (rank, label, dy) => {
    if (!rank || rank > n) return "";
    const p = pts[rank - 1];
    const anchor = x(rank) > W - 190 ? "end" : "start";
    const tx = anchor === "end" ? x(rank) - 10 : x(rank) + 10;
    return `<circle class="marker-dot" cx="${x(rank)}" cy="${y(p.cum)}" r="4.5"/>
            <text class="marker-text" x="${tx}" y="${clamp(y(p.cum) + dy, 16, H - m.b - 6)}" text-anchor="${anchor}">${esc(label)}</text>`;
  };
  s += marker(Math.min(10, n), `top 10 · ${fmtPct(top10Share)}`, -10);
  if (poolsTo90 && poolsTo90 > 14) s += marker(poolsTo90, `${fmtInt(poolsTo90)} pools · 90%`, 20);

  s += `<line class="axis-line" x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}"/>
        <text class="axis-label" x="${m.l + iw / 2}" y="${H - 4}" text-anchor="middle">Sampled pools, deepest first</text>
        <line class="hover-line" id="conc-hover" y1="${m.t}" y2="${y(0)}" hidden/>
        <circle class="marker-dot" id="conc-dot" r="5" hidden/>
        <rect id="conc-capture" x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent"/>
        </svg>`;
  el.innerHTML = s;

  const svg = el.querySelector("svg");
  const hover = $("#conc-hover", el), dot = $("#conc-dot", el);
  $("#conc-capture", el).addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const rank = clamp(Math.round(1 + ((px - m.l) / iw) * (n - 1)), 1, n);
    const p = pts[rank - 1];
    hover.hidden = dot.hidden = false;
    hover.setAttribute("x1", x(rank)); hover.setAttribute("x2", x(rank));
    dot.setAttribute("cx", x(rank)); dot.setAttribute("cy", y(p.cum));
    showTip(
      `<strong>#${fmtInt(rank)} · ${esc(p.pool.name)}</strong>` +
      `${fmtUSD(p.pool.reserve)} in reserves<br>` +
      `<span class="t-muted">Top ${fmtInt(rank)} together: ${fmtPct(p.cum)} of this sample\'s reserves</span>`,
      e.clientX, e.clientY);
  });
  $("#conc-capture", el).addEventListener("pointerleave", () => {
    hover.hidden = dot.hidden = true; hideTip();
  });
}

/* --- liquidity distribution, log buckets --- */
function chartDistribution() {
  const el = $("#chart-distribution");
  const pools = state.pools.filter((p) => p.reserve !== null);
  if (!pools.length) {
    el.innerHTML = `<p class="chart-empty">No reserve data in this snapshot.</p>`;
    return;
  }
  const edges = [0, 100, 1000, 10000, 100000, 1e6, 1e7, 1e8, Infinity];
  const labels = ["<$100", "$100", "$1k", "$10k", "$100k", "$1M", "$10M", "$100M+"];
  let buckets = labels.map((label, i) => ({
    label, lo: edges[i], hi: edges[i + 1],
    pools: pools.filter((p) => p.reserve >= edges[i] && p.reserve < edges[i + 1]),
  }));
  const first = buckets.findIndex((b) => b.pools.length);
  const last = buckets.length - 1 - [...buckets].reverse().findIndex((b) => b.pools.length);
  buckets = buckets.slice(first, last + 1);

  const W = chartWidth(el), H = 320;
  const m = { t: 26, r: 10, b: 48, l: 44 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;
  const max = Math.max(...buckets.map((b) => b.pools.length), 1);
  const band = iw / buckets.length;
  const bw = Math.min(64, band * 0.68);
  const y = (v) => m.t + ih - (v / max) * ih;
  const biggest = buckets.reduce((a, b) => (b.pools.length > a.pools.length ? b : a));

  let s = svgOpen(W, H,
    `Bar chart of sampled pool count by reserve size. The largest bucket is ${biggest.label} ` +
    `with ${biggest.pools.length} of ${pools.length} sampled pools.`);
  for (const t of niceTicks(max, 4)) {
    s += `<line class="grid-line" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/>
          <text class="tick-label" x="${m.l - 8}" y="${y(t) + 4}" text-anchor="end">${fmtInt(t)}</text>`;
  }
  buckets.forEach((b, i) => {
    const cx = m.l + band * i + band / 2;
    const h = Math.max(b.pools.length ? 3 : 0, (b.pools.length / max) * ih);
    s += `<rect class="bar ${b.hi <= 10000 ? "bar-rust" : b.lo >= 1e6 ? "" : "bar-dim"}" data-bucket="${i}"
            x="${(cx - bw / 2).toFixed(1)}" y="${(m.t + ih - h).toFixed(1)}" width="${bw.toFixed(1)}"
            height="${h.toFixed(1)}" rx="4" tabindex="0" role="button"
            aria-label="${esc(b.label)} bucket: ${b.pools.length} pools"/>
          <text class="marker-text" x="${cx}" y="${m.t + ih - h - 8}" text-anchor="middle">${b.pools.length || ""}</text>
          <text class="tick-label" x="${cx}" y="${H - m.b + 20}" text-anchor="middle">${esc(b.label)}</text>`;
  });
  s += `<line class="axis-line" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/>
        <text class="axis-label" x="${m.l + iw / 2}" y="${H - 4}" text-anchor="middle">Reserves per pool (log buckets)</text></svg>`;
  el.innerHTML = s;

  $$("[data-bucket]", el).forEach((rect) => {
    const b = buckets[Number(rect.dataset.bucket)];
    const range = b.hi === Infinity ? `${fmtUSD(b.lo)} and up` : `${fmtUSD(b.lo)} – ${fmtUSD(b.hi)}`;
    bindTip(rect,
      `<strong>${esc(range)}</strong>${plural(b.pools.length, "pool")} · ` +
      `${fmtPct((b.pools.length / pools.length) * 100)} of sampled pools<br>` +
      `<span class="t-muted">${fmtUSD(sum(b.pools.map((p) => p.reserve)))} combined reserves</span>`);
  });
}

/* --- DEX share --- */
function chartDex() {
  const el = $("#chart-dex");
  const measure = state.dexMeasure;
  const key = { reserve: "reserve", volume: "volume", pools: "pools" }[measure];
  const total = sum(state.stats.dexes.map((d) => d[key]));
  if (!total) {
    el.innerHTML = `<p class="chart-empty">No ${esc(measure)} data by venue in this snapshot.</p>`;
    return;
  }
  const ranked = [...state.stats.dexes].sort((a, b) => b[key] - a[key]);
  const rows = ranked.slice(0, 8);
  if (ranked.length > 8) {
    const rest = ranked.slice(8);
    rows.push({
      name: `Other (${rest.length} venues)`, other: true,
      pools: sum(rest.map((d) => d.pools)),
      reserve: sum(rest.map((d) => d.reserve)),
      volume: sum(rest.map((d) => d.volume)),
    });
  }
  const W = chartWidth(el);
  const rowH = 38, m = { t: 6, r: 118, b: 8, l: W < 520 ? 118 : 158 };
  const H = m.t + m.b + rows.length * rowH;
  const iw = Math.max(80, W - m.l - m.r);
  const max = Math.max(...rows.map((d) => d[key]), 1);
  const fmt = (v) => (measure === "pools" ? fmtInt(v) : fmtUSD(v));
  const leader = rows[0];

  let s = svgOpen(W, H,
    `Horizontal bars of this snapshot's ${measure} share by DEX. ${leader.name} leads the sample with ` +
    `${fmtPct((leader[key] / total) * 100)} of ${measure}.`);
  rows.forEach((d, i) => {
    const cy = m.t + i * rowH + rowH / 2;
    const w = Math.max(d[key] ? 3 : 0, (d[key] / max) * iw);
    const name = d.name.length > (W < 520 ? 15 : 21) ? d.name.slice(0, (W < 520 ? 14 : 20)) + "…" : d.name;
    s += `<text class="dex-name" x="${m.l - 12}" y="${cy + 4}" text-anchor="end">${esc(name)}</text>
          <rect class="bar ${d.other ? "bar-dim" : i === 0 ? "" : "bar-dim"}" data-dex="${i}"
            x="${m.l}" y="${cy - 11}" width="${w.toFixed(1)}" height="22" rx="5"
            tabindex="0" role="button" aria-label="${esc(d.name)}: ${fmt(d[key])}, ${fmtPct((d[key] / total) * 100)} of ${measure}${d.other ? "" : ". Activate to filter the explorer."}"/>
          <text class="dex-value" x="${m.l + w + 9}" y="${cy + 4}">${fmt(d[key])} · ${fmtPct((d[key] / total) * 100)}</text>`;
  });
  s += "</svg>";
  el.innerHTML = s;

  /* Dynamic caption: does the pool leader also hold the money? */
  const byPools = [...state.stats.dexes].sort((a, b) => b.pools - a.pools)[0];
  const byReserve = [...state.stats.dexes].sort((a, b) => b.reserve - a.reserve)[0];
  if (byPools && byReserve) {
    $("#chart-dex-note").innerHTML = byPools.name === byReserve.name
      ? `<strong>${esc(byReserve.name)}</strong> leads this sample on both counts — most sampled pools and most sample reserves. Switch the measure to see how the rest of the ranking moves. Click a bar to filter the explorer.`
      : `<strong>${esc(byPools.name)}</strong> hosts the most sampled pools, but <strong>${esc(byReserve.name)}</strong> holds the most sample reserves. That gap is this sample's long tail in one sentence. Click a bar to filter the explorer.`;
  }

  $$("[data-dex]", el).forEach((rect) => {
    const d = rows[Number(rect.dataset.dex)];
    bindTip(rect,
      `<strong>${esc(d.name)}</strong>${plural(d.pools, "pool")} · ${fmtUSD(d.reserve)} reserves<br>` +
      `<span class="t-muted">${fmtUSD(d.volume)} volume 24h${d.other ? "" : " · click to filter"}</span>`);
    if (!d.other) {
      const go = () => {
        $("#f-dex").value = d.name;
        applyFilters();
        $("#explorer").scrollIntoView({ behavior: "smooth", block: "start" });
      };
      rect.addEventListener("click", go);
      rect.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    }
  });
}

/* --- age vs depth scatter --- */
const RAMP = [[46, 125, 114], [200, 241, 105], [226, 154, 38], [224, 104, 58]];
function turnoverColour(t) {
  if (t === null) return "#6b6d60";
  const v = clamp((Math.log10(Math.max(0.01, t)) + 2) / 3, 0, 1) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(v)), f = v - i;
  const c = RAMP[i].map((a, j) => Math.round(a + (RAMP[i + 1][j] - a) * f));
  return `rgb(${c.join(",")})`;
}

function chartScatter() {
  const el = $("#chart-scatter");
  const pools = state.pools.filter((p) => p.age !== null && p.age > 0 && p.reserve > 0);
  if (pools.length < 3) {
    el.innerHTML = `<p class="chart-empty">Too few pools report both an age and reserves to plot.</p>`;
    return;
  }
  const W = chartWidth(el), H = W < 560 ? 320 : 400;
  const m = { t: 16, r: 18, b: 46, l: 66 };
  const iw = W - m.l - m.r, ih = H - m.t - m.b;

  const ages = pools.map((p) => Math.log10(p.age));
  const depths = pools.map((p) => Math.log10(p.reserve));
  const xLo = Math.floor(Math.min(...ages) * 2) / 2, xHi = Math.ceil(Math.max(...ages) * 2) / 2;
  const yLo = Math.floor(Math.min(...depths)), yHi = Math.ceil(Math.max(...depths));
  const x = (h) => m.l + ((Math.log10(h) - xLo) / Math.max(0.5, xHi - xLo)) * iw;
  const y = (v) => m.t + ih - ((Math.log10(v) - yLo) / Math.max(1, yHi - yLo)) * ih;

  const young = pools.filter((p) => p.age < 24 * 7);
  let s = svgOpen(W, H,
    `Scatter plot of ${pools.length} sampled pools by age and reserves, both log scales. ` +
    `${young.length} are under a week old. The same pools are listed in the explorer below.`);

  for (let e = yLo; e <= yHi; e++) {
    s += `<line class="grid-line" x1="${m.l}" x2="${W - m.r}" y1="${y(10 ** e)}" y2="${y(10 ** e)}"/>
          <text class="tick-label" x="${m.l - 8}" y="${y(10 ** e) + 4}" text-anchor="end">${e < 0 ? "$" + (10 ** e).toFixed(-e) : fmtUSD(10 ** e)}</text>`;
  }
  const ageTicks = [[1, "1h"], [6, "6h"], [24, "1 day"], [24 * 7, "1 wk"], [24 * 30, "1 mo"],
                    [24 * 90, "3 mo"], [24 * 365, "1 yr"], [24 * 365 * 3, "3 yrs"]];
  for (const [h, label] of ageTicks) {
    if (Math.log10(h) < xLo - 0.01 || Math.log10(h) > xHi + 0.01) continue;
    s += `<line class="grid-line" x1="${x(h)}" x2="${x(h)}" y1="${m.t}" y2="${m.t + ih}"/>
          <text class="tick-label" x="${x(h)}" y="${H - m.b + 20}" text-anchor="middle">${label}</text>`;
  }
  if (state.stats.medianReserve > 0) {
    s += `<line class="parity" x1="${m.l}" x2="${W - m.r}" y1="${y(state.stats.medianReserve)}" y2="${y(state.stats.medianReserve)}"/>
          <text class="tick-label" x="${W - m.r - 4}" y="${y(state.stats.medianReserve) - 6}" text-anchor="end">median sampled pool · ${fmtUSD(state.stats.medianReserve)}</text>`;
  }
  /* Quiet pools first so the churning ones stay visible on top. */
  const ordered = [...pools].sort((a, b) => (a.turnover ?? -1) - (b.turnover ?? -1));
  for (const p of ordered) {
    s += `<circle class="scatter-dot" data-pool="${p.key}" cx="${x(p.age).toFixed(1)}"
            cy="${y(p.reserve).toFixed(1)}" r="${p.turnover >= 1 ? 5 : 4}"
            fill="${turnoverColour(p.turnover)}" fill-opacity="0.85"/>`;
  }
  s += `<line class="axis-line" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/>
        <text class="axis-label" x="${m.l + iw / 2}" y="${H - 4}" text-anchor="middle">Pool age (log scale)</text></svg>`;
  el.innerHTML = s;

  $$("[data-pool]", el).forEach((dot) => {
    const p = state.pools[Number(dot.dataset.pool)];
    bindTip(dot,
      `<strong>${esc(p.name)}</strong>${esc(p.dex)} · ${fmtAge(p.age)} old<br>` +
      `${fmtUSD(p.reserve)} reserves · ${fmtTurnover(p.turnover)} turnover<br>` +
      `<span class="t-muted">Click for the full pool card</span>`);
    dot.addEventListener("click", () => { hideTip(); openDrawer(p, dot); });
  });
}

function renderCharts() {
  chartConcentration();
  chartDistribution();
  chartDex();
  chartScatter();
}

/* ---------------------------------------------------------------- explorer */

function populateFilters() {
  const dexSel = $("#f-dex");
  [...state.stats.dexes].sort((a, b) => b.pools - a.pools).forEach((d) => {
    const o = document.createElement("option");
    o.value = d.name;
    o.textContent = `${d.name} (${fmtInt(d.pools)})`;
    dexSel.append(o);
  });
  const sources = new Map();
  state.pools.forEach((p) => p.sources.forEach((s) => sources.set(s, (sources.get(s) || 0) + 1)));
  const srcSel = $("#f-source");
  [...sources.entries()].sort((a, b) => b[1] - a[1]).forEach(([name, n]) => {
    const o = document.createElement("option");
    o.value = name;
    o.textContent = `${prettySource(name)} (${fmtInt(n)})`;
    srcSel.append(o);
  });
  if (!sources.size) srcSel.closest(".control").hidden = true;
}

const AGE_BANDS = {
  day: (h) => h !== null && h < 24,
  week: (h) => h !== null && h >= 24 && h < 24 * 7,
  month: (h) => h !== null && h >= 24 * 7 && h < 24 * 30,
  old: (h) => h !== null && h >= 24 * 30,
  unknown: (h) => h === null,
};
const SORTS = {
  "reserve-desc": ["reserve", -1], "reserve-asc": ["reserve", 1],
  "volume-desc": ["volume", -1], "turnover-desc": ["turnover", -1],
  "age-asc": ["age", 1], "age-desc": ["age", -1],
  "tx-desc": ["tx", -1], "change-desc": ["change", -1],
};
const minReserve = () => {
  const v = Number($("#f-min").value);
  return v === 0 ? 0 : 10 ** (v / 10);
};

function applyFilters(keepShown = false) {
  if (!keepShown) state.shown = PAGE;
  const q = $("#f-search").value.trim().toLowerCase();
  const dex = $("#f-dex").value;
  const source = $("#f-source").value;
  const age = $("#f-age").value;
  const min = minReserve();
  const [field, dir] = SORTS[$("#f-sort").value] || SORTS["reserve-desc"];

  state.filtered = state.pools
    .filter((p) =>
      (!dex || p.dex === dex) &&
      (!source || p.sources.includes(source)) &&
      (!age || AGE_BANDS[age](p.age)) &&
      (!min || (p.reserve !== null && p.reserve >= min)) &&
      (!q || [p.name, p.base, p.quote, p.baseName, p.dex, p.address, p.baseAddress]
        .join(" ").toLowerCase().includes(q)))
    .sort((a, b) => {
      const av = a[field], bv = b[field];
      if (av === null && bv === null) return a.name.localeCompare(b.name);
      if (av === null) return 1;          /* missing always sinks, both ways */
      if (bv === null) return -1;
      return (av - bv) * dir || a.name.localeCompare(b.name);
    });
  renderResults();
}

const dash = `<span class="dash" title="Not reported in this snapshot">—</span>`;
const orDash = (v, fmt) => (v === null ? dash : esc(fmt(v)));

function changeCell(p) {
  if (p.change === null) return dash;
  return `<span class="${p.change > 0 ? "up" : p.change < 0 ? "down" : ""}">${esc(fmtSignedPct(p.change))}</span>`;
}
function depthBar(p) {
  if (!p.reserve || !state.stats.maxReserve) return "";
  const w = clamp((Math.log10(Math.max(1, p.reserve)) / Math.log10(state.stats.maxReserve)) * 100, 2, 100);
  return `<span class="depth-bar" aria-hidden="true"><i style="width:${w.toFixed(1)}%"></i></span>`;
}

function renderResults() {
  const { filtered, pools, shown } = state;
  const visible = filtered.slice(0, shown);
  const reserves = sum(filtered.map((p) => p.reserve || 0));
  $("#results-line").innerHTML = filtered.length
    ? `<strong>${fmtInt(filtered.length)}</strong> of ${fmtInt(pools.length)} pools · ` +
      `${fmtUSD(reserves)} combined reserves` +
      (state.stats.totalReserve ? ` (${fmtPct((reserves / state.stats.totalReserve) * 100)} of the snapshot)` : "") +
      (visible.length < filtered.length ? ` · showing ${fmtInt(visible.length)}` : "")
    : `No pools match.`;

  const more = $("#show-more");
  more.hidden = visible.length >= filtered.length;
  if (!more.hidden) more.textContent = `Show ${fmtInt(Math.min(PAGE, filtered.length - visible.length))} more pools`;

  const box = $("#results");
  if (!filtered.length) {
    box.innerHTML = `
      <div class="empty">
        <h3>Nothing out here.</h3>
        <p>No pool in this snapshot matches those filters. The tail is long, but it is not infinite — loosen one filter and try again.</p>
        <button class="button button-dark" type="button" id="empty-reset">Reset all filters</button>
      </div>`;
    $("#empty-reset").addEventListener("click", resetFilters);
    return;
  }

  box.innerHTML = state.view === "table" ? tableHtml(visible) : cardsHtml(visible);
  $$("[data-open]", box).forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      openDrawer(state.pools[Number(el.dataset.open)], el);
    });
  });
  $$("tbody tr[data-row]", box).forEach((row) => {
    row.addEventListener("click", () =>
      openDrawer(state.pools[Number(row.dataset.row)], row.querySelector("[data-open]")));
  });
}

function tableHtml(rows) {
  return `
  <div class="table-wrap">
    <table>
      <caption class="visually-hidden">Pools in this snapshot, filtered and sorted as selected. Activate a pool name for its full card.</caption>
      <thead><tr>
        <th scope="col">#</th><th scope="col">Pool</th><th scope="col">DEX</th>
        <th scope="col">Age</th><th scope="col">Reserves</th><th scope="col">Volume 24h</th>
        <th scope="col">Turnover</th><th scope="col">Tx 24h</th><th scope="col">Price 24h</th>
      </tr></thead>
      <tbody>
      ${rows.map((p, i) => `
        <tr data-row="${p.key}">
          <td class="rank">${i + 1}</td>
          <td><span class="pool-cell">
            <button class="pool-open" type="button" data-open="${p.key}">${esc(p.name)}</button>
            <span class="pool-sub">${esc(shortAddr(p.address))}</span>
          </span></td>
          <td><span class="dex-chip">${esc(p.dex)}</span></td>
          <td>${orDash(p.age, fmtAge)}</td>
          <td><span class="num-strong">${orDash(p.reserve, fmtUSD)}</span>${depthBar(p)}</td>
          <td>${orDash(p.volume, fmtUSD)}</td>
          <td>${p.turnover === null ? dash : `<span class="${p.turnover >= 1 ? "turnover-hot" : ""}">${esc(fmtTurnover(p.turnover))}</span>`}</td>
          <td>${orDash(p.tx, fmtInt)}</td>
          <td>${changeCell(p)}</td>
        </tr>`).join("")}
      </tbody>
    </table>
  </div>`;
}

function cardsHtml(rows) {
  return `<div class="cards">${rows.map((p) => `
    <article class="pool-card">
      <div class="top">
        <div>
          <h3>${esc(p.name)}</h3>
          <p class="addr">${esc(shortAddr(p.address))}</p>
        </div>
        <span class="dex-chip">${esc(p.dex)}</span>
      </div>
      <dl class="metric-grid">
        <div><dt>Reserves</dt><dd>${orDash(p.reserve, fmtUSD)}</dd></div>
        <div><dt>Volume 24h</dt><dd>${orDash(p.volume, fmtUSD)}</dd></div>
        <div><dt>Turnover</dt><dd>${p.turnover === null ? dash : `<span class="${p.turnover >= 1 ? "turnover-hot" : ""}">${esc(fmtTurnover(p.turnover))}</span>`}</dd></div>
        <div><dt>Age</dt><dd>${orDash(p.age, fmtAge)}</dd></div>
      </dl>
      ${depthBar(p)}
      <p class="open-row"><button class="text-button" type="button" data-open="${p.key}">Full pool card →</button></p>
    </article>`).join("")}</div>`;
}

function resetFilters() {
  $("#f-search").value = "";
  $("#f-dex").value = "";
  $("#f-source").value = "";
  $("#f-age").value = "";
  $("#f-sort").value = "reserve-desc";
  $("#f-min").value = "0";
  syncMinOutput();
  applyFilters();
}
function syncMinOutput() {
  const min = minReserve();
  $("#f-min-out").textContent = min ? "≥ " + fmtUSD(min) : "any";
}

/* ------------------------------------------------------------------ drawer */

let lastFocused = null;

function interpretation(p) {
  const notes = [];
  if (p.reserve !== null && p.reserve < 10000)
    notes.push(`At ${fmtUSD(p.reserve)} of reserves, ordinary-sized orders move this price a lot, and quoted prices may not be executable.`);
  else if (p.reserve !== null && state.stats.medianReserve)
    notes.push(`Reserves are ${fmtTurnover(p.reserve / state.stats.medianReserve)} the snapshot median — a statement about this sample, not about quality.`);
  if (p.turnover !== null && p.turnover >= 1)
    notes.push(`Turnover of ${fmtTurnover(p.turnover)} means more value traded in 24h than the pool holds. Bot churn and wash volume produce this pattern too.`);
  if (p.age !== null && p.age < 24 * 7)
    notes.push(`This pool was ${fmtAge(p.age)} old at snapshot time; it has almost no history to read.`);
  if (p.age === null)
    notes.push(`The API reported no creation time, so age-based reading is not possible here.`);
  if (p.buyers !== null && p.sellers !== null && p.buyers + p.sellers > 0 && p.buyers + p.sellers < 50)
    notes.push(`Only ${fmtInt(p.buyers + p.sellers)} distinct buyers and sellers were reported in 24h — a handful of wallets can be the whole market.`);
  if (p.reserve !== null && p.fdv && p.reserve > p.fdv * 5)
    notes.push(`Reported reserves are ${fmtTurnover(p.reserve / p.fdv)} the token's reported fully-diluted value. As the snapshot caveats warn, reserves can be internally inconsistent after a collapse — read this figure as reported, not as depth you could trade against.`);
  notes.push(`Symbols are not identities and reserves can leave in one transaction. Verify the address and current state on-chain.`);
  return notes;
}

function openDrawer(p, trigger) {
  lastFocused = trigger || document.activeElement;
  $("#drawer-dex").textContent = `${p.dex} · Solana pool`;
  const metric = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  const addressRow = (what, addr) => addr ? `
    <div class="address-row">
      <span class="what">${what}</span><code>${esc(addr)}</code>
      <button class="copy" type="button" data-copy="${esc(addr)}">Copy</button>
    </div>` : "";
  const created = p.createdAt && Number.isFinite(Date.parse(p.createdAt))
    ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false }).format(new Date(p.createdAt)) + " UTC"
    : null;
  const rank = state.stats.byReserve.findIndex((x) => x.key === p.key);

  $("#drawer-body").innerHTML = `
    <h2 id="drawer-title">${esc(p.name)}</h2>
    <p class="pair-line">
      ${esc(p.base)}${p.baseName ? ` (${esc(p.baseName)})` : ""} against ${esc(p.quote)}
      ${rank >= 0 ? ` · #${fmtInt(rank + 1)} of ${fmtInt(state.pools.length)} by reserves` : ""}
      ${created ? `<br>Created ${esc(created)}` : ""}
    </p>

    <dl class="headline-metrics">
      ${metric("Reserves", orDash(p.reserve, fmtUSD))}
      ${metric("Volume 24h", orDash(p.volume, fmtUSD))}
      ${metric("Turnover 24h", p.turnover === null ? dash : esc(fmtTurnover(p.turnover)))}
      ${metric("Age at snapshot", orDash(p.age, fmtAge))}
    </dl>

    <h3>Activity, 24h</h3>
    <dl class="metric-grid">
      ${metric("Transactions", orDash(p.tx, fmtInt))}
      ${metric("Buyers", orDash(p.buyers, fmtInt))}
      ${metric("Sellers", orDash(p.sellers, fmtInt))}
      ${metric("Price change", changeCell(p))}
      ${metric(`${esc(p.base)} price`, orDash(p.price, fmtPrice))}
      ${metric("Share of reserves", p.reserve !== null && state.stats.totalReserve
        ? esc(fmtPct((p.reserve / state.stats.totalReserve) * 100, 2)) : dash)}
    </dl>

    <h3>Token size, as reported</h3>
    <dl class="metric-grid">
      ${metric("Market cap", orDash(p.mcap, fmtUSD))}
      ${metric("Fully diluted", orDash(p.fdv, fmtUSD))}
      ${metric("Reserves / FDV", p.reserve !== null && p.fdv ? esc(fmtTurnover(p.reserve / p.fdv)) : dash)}
    </dl>

    <h3>Addresses</h3>
    ${addressRow("Pool", p.address)}
    ${addressRow(esc(p.base), p.baseAddress)}
    ${addressRow(esc(p.quote), p.quoteAddress)}

    ${p.sources.length ? `<h3>Seen on</h3>
      <p class="chip-row">${p.sources.map((s) => `<span class="dex-chip">${esc(prettySource(s))}</span>`).join("")}</p>` : ""}

    <h3>How far this card can be read</h3>
    <div class="interpretation">
      <strong>Descriptive, not a verdict.</strong> This atlas does not score pools or suggest trades.
      <ul>${interpretation(p).map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
    </div>`;

  $$("[data-copy]", $("#drawer-body")).forEach((btn) =>
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copy);
        btn.textContent = "Copied";
      } catch {
        btn.textContent = "Select it";
      }
      setTimeout(() => { btn.textContent = "Copy"; }, 1600);
    }));

  $("#drawer-scrim").hidden = false;
  const drawer = $("#drawer");
  drawer.hidden = false;
  drawer.scrollTop = 0;
  document.body.style.overflow = "hidden";
  $("#drawer-close").focus();
}

function closeDrawer() {
  $("#drawer").hidden = true;
  $("#drawer-scrim").hidden = true;
  document.body.style.overflow = "";
  if (lastFocused && document.contains(lastFocused)) lastFocused.focus?.();
}

/* ------------------------------------------------------------- methodology */

function renderMethodology() {
  const body = $("#methodology-body");
  const m = state.data.methodology;
  if (typeof m === "string" && m.trim()) {
    body.innerHTML = m.split(/\n\s*\n/).map((para) => `<p>${esc(para.trim())}</p>`).join("");
  } else if (Array.isArray(m) && m.length) {
    body.innerHTML = `<ul class="bias-list">${m.map((x) => `<li>${esc(typeof x === "string" ? x : JSON.stringify(x))}</li>`).join("")}</ul>`;
  } else if (m && typeof m === "object" && Object.keys(m).length) {
    const parts = [];
    if (m.request_count || m.records_seen_before_dedupe) {
      parts.push(`<p><strong>${fmtInt(num(m.request_count))} API requests</strong> returned ` +
        `<strong>${fmtInt(num(m.records_seen_before_dedupe))} records</strong> before deduplication, ` +
        `leaving <strong>${fmtInt(state.pools.length)} pools</strong>` +
        (Array.isArray(m.failed_requests)
          ? m.failed_requests.length
            ? ` — with ${plural(m.failed_requests.length, "failed request")} recorded in the snapshot.`
            : `, with no failed requests.`
          : `.`) + `</p>`);
    }
    if (Array.isArray(m.sampling_lists) && m.sampling_lists.length) {
      parts.push(`<h4>The lists that feed it</h4><dl class="definitions">` +
        m.sampling_lists.map((l) => `<div><dt>${esc(prettySource(l.id || "list"))}` +
          `${l.records_returned ? ` · ${fmtInt(num(l.records_returned))} records` : ""}</dt>` +
          `<dd>${esc(l.description || "")}</dd></div>`).join("") + `</dl>`);
    }
    if (m.dedupe) parts.push(`<h4>Deduplication</h4><p>${esc(m.dedupe)}</p>`);
    if (m.turnover_guard) {
      const g = m.turnover_guard;
      parts.push(`<h4>Turnover guard</h4><p>Turnover is left blank below ` +
        `<strong>${fmtUSD(num(g.min_reserve_usd))}</strong> of reserves` +
        `${g.pools_with_null_turnover !== undefined ? ` (${fmtInt(num(g.pools_with_null_turnover))} pools here)` : ""}. ` +
        `${esc(g.note || "")}</p>`);
    }
    const known = new Set(["collection_started_at","request_count","records_seen_before_dedupe",
      "failed_requests","turnover_guard","sampling_lists","dedupe","definitions","caveats"]);
    const extra = Object.entries(m).filter(([k]) => !known.has(k));
    if (extra.length) {
      parts.push(`<dl class="definitions">${extra.map(([k, v]) =>
        `<div><dt>${esc(k.replace(/_/g, " "))}</dt><dd>${esc(Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : v)}</dd></div>`).join("")}</dl>`);
    }
    body.innerHTML = parts.join("") || `<p>See the snapshot file for its methodology note.</p>`;
    /* The snapshot's own caveats outrank this page's generic ones. */
    if (Array.isArray(m.caveats) && m.caveats.length) {
      $("#bias-list").innerHTML = m.caveats.map((c) => {
        const text = String(c);
        const cut = text.indexOf(": ");
        return cut > 8 && cut < 70
          ? `<li><strong>${esc(text.slice(0, cut + 1))}</strong> ${esc(text.slice(cut + 2))}</li>`
          : `<li>${esc(text)}</li>`;
      }).join("");
    }
  } else {
    body.innerHTML = `<p>The snapshot file carries no methodology note. Treat its coverage as unknown:
      ${fmtInt(state.pools.length)} pools from ${esc(state.data.source || "the CoinGecko API")},
      assembled from the lists named in the explorer.</p>`;
  }

  /* Endpoints are shown for reproducibility — with any query string stripped,
     so a key can never ride along into the page. */
  const clean = (v) => String(v).split("?")[0].replace(/(api[_-]?key|token|secret)=[^\s&]+/gi, "$1=…");
  let endpoints = state.data.endpoints;
  if (typeof endpoints === "string") endpoints = [endpoints];
  else if (endpoints && !Array.isArray(endpoints)) {
    endpoints = Object.entries(endpoints).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`);
  }
  const unique = [...new Set((endpoints || []).map((e) =>
    clean(typeof e === "string" ? e : e.url || e.path || JSON.stringify(e))))];
  $("#endpoint-list").innerHTML = unique.length
    ? unique.map((e) => `<li>${esc(e)}</li>`).join("")
    : `<li>Not recorded in this snapshot</li>`;
}

/* -------------------------------------------------------------------- boot */

function bindControls() {
  let searchTimer;
  $("#f-search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => applyFilters(), 140);
  });
  ["#f-dex", "#f-source", "#f-age", "#f-sort"].forEach((id) =>
    $(id).addEventListener("change", () => applyFilters()));
  $("#f-min").addEventListener("input", () => { syncMinOutput(); applyFilters(); });
  $("#f-reset").addEventListener("click", resetFilters);
  $("#controls").addEventListener("submit", (e) => e.preventDefault());
  $("#show-more").addEventListener("click", () => {
    state.shown += PAGE;
    renderResults();
  });

  $$("[data-view]").forEach((btn) => btn.addEventListener("click", () => {
    state.view = btn.dataset.view;
    $$("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    renderResults();
  }));
  $$("[data-dex-measure]").forEach((btn) => btn.addEventListener("click", () => {
    state.dexMeasure = btn.dataset.dexMeasure;
    $$("[data-dex-measure]").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    chartDex();
  }));

  $("#drawer-close").addEventListener("click", closeDrawer);
  $("#drawer-scrim").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if ($("#drawer").hidden) return;
    if (e.key === "Escape") closeDrawer();
    if (e.key === "Tab") {                       /* keep focus in the drawer */
      const focusable = $$("button, [href], input, select, [tabindex]:not([tabindex='-1'])", $("#drawer"))
        .filter((el) => !el.hidden && el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  let resizeTimer, lastWidth = innerWidth;
  addEventListener("resize", () => {
    if (Math.abs(innerWidth - lastWidth) < 24) return;
    lastWidth = innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderCharts, 180);
  });
}

async function load() {
  const stateBox = $("#state");
  stateBox.classList.remove("is-error");
  $("#state-retry").hidden = true;
  $("#state-title").textContent = "Drawing the atlas…";
  $("#state-body").textContent =
    "Reading the local snapshot. Nothing leaves this page — no keys, no trackers, no live calls.";
  try {
    const res = await fetch("./data/snapshot.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`snapshot.json answered ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.pools) || !data.pools.length)
      throw new Error("the snapshot contains no pools");

    state.data = data;
    const generatedAt = data.generated_at ? Date.parse(data.generated_at) : null;
    state.pools = data.pools.map((p, i) => normalise(p, i, generatedAt));
    state.stats = computeStats(state.pools, data.summary || {});

    stateBox.hidden = true;
    $("#app").hidden = false;
    renderHero();
    renderKpis();
    renderFindings();
    populateFilters();
    renderCharts();
    renderMethodology();
    syncMinOutput();
    applyFilters();
  } catch (err) {
    stateBox.hidden = false;
    stateBox.classList.add("is-error");
    $("#app").hidden = true;
    $("#state-title").textContent = "The snapshot is missing.";
    $("#state-body").textContent =
      `This atlas draws everything from data/snapshot.json, and it could not be read (${err.message}). ` +
      `Generate the snapshot, serve this folder over HTTP, and reload — there is no fallback data here, on purpose.`;
    $("#state-retry").hidden = false;
    $("#snapshot-when").textContent = "No snapshot loaded";
  }
}

bindControls();
$("#state-retry").addEventListener("click", load);
load();
