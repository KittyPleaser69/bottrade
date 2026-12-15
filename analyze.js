// Analýza po kvartálech + stresové testy 2022/2026 + atribuce zisku
// Použití: node analyze.js [adresář]  (výchozí "output")
const fs = require("fs");

const DIR = process.argv[2] || "output";

const eq = fs.readFileSync(`${DIR}/equity.csv`, "utf8").trim().split("\n").slice(1)
  .map(l => { const [d, e] = l.split(","); return { d, e: +e }; });
const tr = fs.readFileSync(`${DIR}/trades.csv`, "utf8").trim().split("\n").slice(1)
  .map(l => { const p = l.split(","); return { strat: p[1], asset: p[2], opened: p[4], closed: p[5], reason: p[6], pnl: +p[7] }; });

const quarter = d => { const [y, m] = d.split("-").map(Number); return `${y}Q${Math.ceil(m / 3)}`; };
const year = d => d.slice(0, 4);

// ===== Kvartální přehled =====
const qs = [];
let cur = null;
for (const r of eq) {
  const q = quarter(r.d);
  if (!cur || cur.name !== q) {
    if (cur) qs.push(cur);
    cur = { name: q, start: r.e, end: r.e, peak: r.e, maxDD: 0 };
  }
  cur.end = r.e;
  cur.peak = Math.max(cur.peak, r.e);
  cur.maxDD = Math.min(cur.maxDD, r.e / cur.peak - 1);
}
if (cur) qs.push(cur);

// Kill switche: 30denní flat úsek equity po poklesu
const killDates = [];
for (let i = 1; i < eq.length - 29; i++) {
  if (eq[i].e !== eq[i - 1].e && eq[i].e === eq[i + 29].e) {
    let flat = true;
    for (let k = 1; k <= 29; k++) if (eq[i + k].e !== eq[i].e) { flat = false; break; }
    if (flat) killDates.push(eq[i].d);
  }
}

const tq = {};
for (const t of tr) {
  const q = quarter(t.closed);
  tq[q] = tq[q] || { n: 0, w: 0, pnl: 0, strat: {} };
  tq[q].n++;
  if (t.pnl > 0) tq[q].w++;
  tq[q].pnl += t.pnl;
  tq[q].strat[t.strat] = (tq[q].strat[t.strat] || 0) + t.pnl;
}

// Tržní kontext: kvartální výnosy BTC / SPY / NVDA
function qret(file) {
  const rows = JSON.parse(fs.readFileSync("data/" + file, "utf8")).filter(r => r.date >= "2020-01-01" && r.date < "2026-12-15");
  const byQ = {};
  for (const r of rows) {
    const q = quarter(r.date);
    byQ[q] = byQ[q] || { first: r.c, last: r.c };
    byQ[q].last = r.c;
  }
  const out = {};
  for (const [q, v] of Object.entries(byQ)) out[q] = v.last / v.first - 1;
  return out;
}
const btc = qret("klines_BTCUSDT.json");
const spy = qret("klines_SPY.json");
const nvda = qret("klines_NVDA.json");

const pct = x => (x * 100).toFixed(1).padStart(7) + " %";
console.log("=== " + DIR + " — kvartální přehled ===");
console.log("Q        equity   bot%    maxDD  obch win%  kill  BTC%    SPY%    NVDA%");
for (const q of qs) {
  const ret = q.end / q.start - 1;
  const t = tq[q.name] || { n: 0, w: 0, pnl: 0 };
  const kills = killDates.filter(d => quarter(d) === q.name).length;
  const wr = t.n ? Math.round((t.w / t.n) * 100) : 0;
  console.log(
    q.name.padEnd(8),
    q.end.toFixed(0).padStart(8),
    pct(ret), pct(q.maxDD),
    String(t.n).padStart(4),
    String(wr).padStart(3) + " %",
    String(kills).padStart(4),
    pct(btc[q.name] ?? 0), pct(spy[q.name] ?? 0), pct(nvda[q.name] ?? 0)
  );
}

console.log("");
const strats = ["ema", "pairs", "carry", "basis", "rsi", "breakout", "momentum", "triarb", "squeeze", "riskshock"];
const qnames = qs.map(q => q.name);
console.log("strat      " + qnames.map(q => q.padStart(8)).join(""));
for (const s of strats) {
  let line = s.padEnd(10);
  for (const q of qnames) {
    const v = (tq[q] && tq[q].strat[s]) || 0;
    line += v.toFixed(0).padStart(8);
  }
  console.log(line);
}
console.log("");
console.log("Kill switch date:", killDates.join(", "));

// ===== Stresové testy 2022 a 2026 =====
function priceSeries(file) {
  return JSON.parse(fs.readFileSync("data/" + file, "utf8"))
    .filter(r => r.date >= "2020-01-01" && r.date < "2026-12-15")
    .map(r => ({ d: r.date, v: r.c }));
}

function stats(series, from, to) {
  // série: [{d, v}] — výnos okna (první->poslední) a maxDD uvnitř okna
  const rows = series.filter(r => r.d >= from && r.d < to);
  if (rows.length < 2) return null;
  let peak = -Infinity, maxDD = 0;
  for (const r of rows) {
    peak = Math.max(peak, r.v);
    maxDD = Math.min(maxDD, r.v / peak - 1);
  }
  return { ret: rows[rows.length - 1].v / rows[0].v - 1, maxDD };
}

// Equal-weight koš BTC/SPY/NVDA/QQQ (denní výnosy)
function basket() {
  const files = ["klines_BTCUSDT.json", "klines_SPY.json", "klines_NVDA.json", "klines_QQQ.json"];
  const series = files.map(priceSeries);
  const byDate = {};
  for (const s of series) for (const r of s) (byDate[r.d] = byDate[r.d] || []).push(r.v);
  const out = [];
  for (const [d, cs] of Object.entries(byDate).sort()) {
    if (cs.length === files.length) out.push({ d, v: cs.reduce((a, b) => a + b, 0) / cs.length });
  }
  return out;
}

console.log("");
console.log("=== Stresové testy (roční výnosy a max DD uvnitř okna) ===");
const windows = [
  ["2022 (bear)", "2022-01-01", "2023-01-01"],
  ["2026 (bear Q4)", "2026-01-01", "2026-12-15"],
];
const bench = {
  "bot": eq.map(r => ({ d: r.d, v: r.e })),
  "BTC": priceSeries("klines_BTCUSDT.json"),
  "SPY": priceSeries("klines_SPY.json"),
  "NVDA": priceSeries("klines_NVDA.json"),
  "koš BTC/SPY/NVDA/QQQ": basket(),
};
for (const [label, from, to] of windows) {
  console.log(`\n--- ${label} ---`);
  console.log("aktivum            výnos      maxDD");
  for (const [name, s] of Object.entries(bench)) {
    const st = stats(s, from, to);
    if (!st) continue;
    console.log(name.padEnd(18) + pct(st.ret) + pct(st.maxDD));
  }
}

// ===== Atribuce zisku =====
console.log("");
console.log("=== Atribuce zisku (2020-2026 celkem) ===");
const ARB = new Set(["carry", "basis", "triarb"]); // nízkorizikové, opakovatelné
let arb = 0, dir = 0;
const perStrat = {}, perAsset = {};
for (const t of tr) {
  perStrat[t.strat] = (perStrat[t.strat] || 0) + t.pnl;
  perAsset[t.asset] = (perAsset[t.asset] || 0) + t.pnl;
  if (ARB.has(t.strat)) arb += t.pnl; else dir += t.pnl;
}
const total = arb + dir;
console.log("strategie:");
for (const [s, v] of Object.entries(perStrat).sort((a, b) => b[1] - a[1])) {
  console.log("  " + s.padEnd(10) + v.toFixed(0).padStart(9) + (total ? ("  " + (v / total * 100).toFixed(1).padStart(6) + " %") : ""));
}
console.log("");
console.log(`  arbitráž/funding (carry+basis+triarb): ${arb.toFixed(0).padStart(9)}  (${total ? (arb / total * 100).toFixed(1) : "0"} % zisku) — nízkorizikové, opakovatelné`);
console.log(`  směrové sázky (trendy, squeeze, ...):  ${dir.toFixed(0).padStart(9)}  (${total ? (dir / total * 100).toFixed(1) : "0"} % zisku) — závislé na bull trzích`);
console.log("");
console.log("top 10 aktiv podle PnL:");
for (const [a, v] of Object.entries(perAsset).sort((a, b) => b[1] - a[1]).slice(0, 10)) {
  console.log("  " + a.padEnd(14) + v.toFixed(0).padStart(9));
}

// ===== Verdikt: vyplatí se to použít? (3 kritéria) =====
console.log("");
console.log("=== Vyplatí se to použít? (3 kritéria, bez ohledu na celkové číslo) ===");
const y2022 = stats(bench["bot"], "2022-01-01", "2023-01-01");
const y2026 = stats(bench["bot"], "2026-01-01", "2026-12-15");
const b2022 = stats(bench["koš BTC/SPY/NVDA/QQQ"], "2022-01-01", "2023-01-01");
const b2026 = stats(bench["koš BTC/SPY/NVDA/QQQ"], "2026-01-01", "2026-12-15");
if (y2022 && y2026) {
  const c1ok = y2022.ret > -0.05 && y2026.ret > -0.05;
  console.log(`1) 2022/2026: bot ${pct(y2022.ret)} / ${pct(y2026.ret)} vs koš ${pct(b2022.ret)} / ${pct(b2026.ret)}`);
  console.log(`   Kritérium (zůstat ~na nule, když trhy -30..-90 %): ${c1ok ? "SPLNĚNO" : "NESPLNĚNO"}`);
  const botDD = Math.min(y2022.maxDD, y2026.maxDD);
  const kosDD = Math.min(b2022.maxDD, b2026.maxDD);
  console.log(`2) Max DD v krizích: bot ${pct(botDD)} vs koš ${pct(kosDD)} (kritérium: bot < 20 %)`);
  console.log(`   Kritérium max DD < 20 %: ${botDD > -0.20 ? "SPLNĚNO" : "NESPLNĚNO"}`);
  const arbShare = total > 0 ? arb / total : 0;
  console.log(`3) Atribuce: jen ${(arbShare * 100).toFixed(1)} % zisku z arbitráže/fundingu, ${((1 - arbShare) * 100).toFixed(1)} % ze směrových sázek`);
  console.log(`   Verdikt: zisk je ${arbShare > 0.5 ? "převážně opakovatelný (arbitráž)" : "převážně směrový (beta) — opakovatelnost NENÍ zaručena"}`);
}
