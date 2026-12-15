// Kompletní srovnání běhů: headline čísla, roky, stresové testy 2022/2026,
// atribuce zisku a tři kritéria "vyplatí se to použít" — vše side-by-side.
// Použití: node compare.js [dir1 dir2 ...]   (výchozí: output_v7 output_v8 output_v9)
const fs = require("fs");

const DIRS = process.argv.slice(2).length ? process.argv.slice(2) : ["output_v7", "output_v8", "output_v9"];

function loadEq(dir) {
  return fs.readFileSync(`${dir}/equity.csv`, "utf8").trim().split("\n").slice(1)
    .map(l => { const [d, e] = l.split(","); return { d, e: +e }; });
}
function loadTr(dir) {
  return fs.readFileSync(`${dir}/trades.csv`, "utf8").trim().split("\n").slice(1)
    .map(l => { const p = l.split(","); return { strat: p[1], asset: p[2], opened: p[4], closed: p[5], reason: p[6], pnl: +p[7], funding: +p[8], alloc: +p[9] }; });
}

const pct = x => (x * 100).toFixed(1).padStart(7) + " %";
const year = d => d.slice(0, 4);

function headline(dir) {
  const eq = loadEq(dir);
  const tr = loadTr(dir);
  const vals = eq.map(r => r.e);
  const total = vals[vals.length - 1] / vals[0] - 1;
  const days = vals.length;
  const ann = Math.pow(vals[vals.length - 1] / vals[0], 365 / days) - 1;
  let peak = -Infinity, maxDD = 0;
  for (const v of vals) { peak = Math.max(peak, v); maxDD = Math.min(maxDD, v / peak - 1); }
  const rets = [];
  for (let i = 1; i < vals.length; i++) rets.push(vals[i] / vals[i - 1] - 1);
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const std = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1));
  const sharpe = (mean / std) * Math.sqrt(365);
  const wins = tr.filter(t => t.pnl > 0).length;
  const kills = (fs.existsSync(`${dir}/run_log.txt`) ? fs.readFileSync(`${dir}/run_log.txt`, "utf8").match(/Kill switch: \d+x?/) || [""] : [""])[0].replace("Kill switch: ", "");
  return { eq, tr, total, ann, maxDD, sharpe, n: tr.length, wr: tr.length ? wins / tr.length : 0, kills };
}

function yearly(eq, tr) {
  const out = {};
  let prev = eq[0].e;
  for (const y of [...new Set(eq.map(r => year(r.d)))]) {
    const rows = eq.filter(r => year(r.d) === y);
    if (!rows.length) continue;
    const end = rows[rows.length - 1].e;
    out[y] = { ret: end / prev - 1, n: tr.filter(t => t.closed.startsWith(y)).length };
    prev = end;
  }
  return out;
}

function priceSeries(file) {
  return JSON.parse(fs.readFileSync("data/" + file, "utf8"))
    .filter(r => r.date >= "2020-01-01" && r.date < "2026-12-15")
    .map(r => ({ d: r.date, v: r.c }));
}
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
function stats(series, from, to) {
  const rows = series.filter(r => r.d >= from && r.d < to);
  if (rows.length < 2) return null;
  let peak = -Infinity, maxDD = 0;
  for (const r of rows) { peak = Math.max(peak, r.v); maxDD = Math.min(maxDD, r.v / peak - 1); }
  return { ret: rows[rows.length - 1].v / rows[0].v - 1, maxDD };
}

const ARB = new Set(["carry", "basis", "triarb"]);

console.log("=".repeat(110));
console.log("SROVNÁNÍ BĚHŮ: " + DIRS.join("  vs  "));
console.log("=".repeat(110));

const heads = DIRS.map(h => headline(h));

console.log("\n--- Headline čísla ---");
console.log("metrika" + DIRS.map(d => d.padStart(16)).join(""));
const rows0 = [
  ["konečná equity", h => h.eq[h.eq.length - 1].e.toFixed(0).padStart(16)],
  ["celkový výnos", h => pct(h.total)],
  ["anualizovaně", h => pct(h.ann)],
  ["Sharpe", h => h.sharpe.toFixed(2).padStart(8)],
  ["max drawdown", h => pct(h.maxDD)],
  ["obchodů", h => String(h.n).padStart(8)],
  ["win rate", h => (h.wr * 100).toFixed(0).padStart(7) + " %"],
  ["kill switche", h => String(h.kills || "?").padStart(8)],
];
for (const [label, f] of rows0) console.log(label.padEnd(15) + heads.map(f).join(""));

console.log("\n--- Roční výnosy (bot) ---");
const ys = ["2020", "2021", "2022", "2023", "2024", "2025", "2026"];
console.log("rok" + DIRS.map(d => d.padStart(16)).join(""));
for (const y of ys) {
  const line = heads.map(h => { const r = yearly(h.eq, h.tr)[y]; return r ? pct(r.ret) : "".padStart(16); }).join("");
  console.log(y.padEnd(15) + line);
}

console.log("\n--- Stresové testy (výnos okna / max DD uvnitř okna) ---");
const koš = basket();
for (const [label, from, to] of [["2022 (bear)", "2022-01-01", "2023-01-01"], ["2026 (bear Q4)", "2026-01-01", "2026-12-15"]]) {
  console.log(`\n  ${label}:`);
  const k = stats(koš, from, to);
  console.log("  " + "koš BTC/SPY/NVDA/QQQ".padEnd(20) + pct(k.ret) + "  DD" + pct(k.maxDD));
  for (const [i, d] of DIRS.entries()) {
    const s = stats(heads[i].eq.map(r => ({ d: r.d, v: r.e })), from, to);
    if (s) console.log("  " + d.padEnd(20) + pct(s.ret) + "  DD" + pct(s.maxDD));
  }
}

console.log("\n--- Atribuce zisku (2020-2026 celkem) ---");
console.log("položka" + DIRS.map(d => d.padStart(16)).join(""));
const attrRows = [
  ["arb (carry+basis+tri)", h => {
    const v = h.tr.filter(t => ARB.has(t.strat)).reduce((a, b) => a + b.pnl, 0);
    return v.toFixed(0).padStart(8) + pct(h.tr.length ? v / h.tr.reduce((a, b) => a + b.pnl, 0) : 0).padStart(8);
  }],
  ["směrové sázky", h => {
    const v = h.tr.filter(t => !ARB.has(t.strat)).reduce((a, b) => a + b.pnl, 0);
    return v.toFixed(0).padStart(8) + pct(h.tr.length ? v / h.tr.reduce((a, b) => a + b.pnl, 0) : 0).padStart(8);
  }],
];
for (const [label, f] of attrRows) console.log(label.padEnd(15) + heads.map(f).join(""));

console.log("\n--- PnL podle strategie (top 6) ---");
const stratPnl = heads.map(h => {
  const m = {};
  for (const t of h.tr) m[t.strat] = (m[t.strat] || 0) + t.pnl;
  return m;
});
const allStrats = [...new Set(stratPnl.flatMap(m => Object.keys(m)))];
for (const s of allStrats) {
  const vals = stratPnl.map(m => m[s] || 0);
  if (vals.every(v => v === 0)) continue;
  console.log(s.padEnd(15) + vals.map(v => v.toFixed(0).padStart(16)).join(""));
}

console.log("\n--- Top 5 aktiv podle PnL ---");
for (const [i, d] of DIRS.entries()) {
  const perAsset = {};
  for (const t of heads[i].tr) perAsset[t.asset] = (perAsset[t.asset] || 0) + t.pnl;
  const top = Object.entries(perAsset).sort((a, b) => b[1] - a[1]).slice(0, 5);
  console.log(d.padEnd(15) + top.map(([a, v]) => `${a} ${v.toFixed(0)}`).join(" | "));
}

console.log("\n--- Tři kritéria (vyplatí se to použít?) ---");
for (const [i, d] of DIRS.entries()) {
  const h = heads[i];
  const bot = h.eq.map(r => ({ d: r.d, v: r.e }));
  const y22 = stats(bot, "2022-01-01", "2023-01-01");
  const y26 = stats(bot, "2026-01-01", "2026-12-15");
  const k22 = stats(koš, "2022-01-01", "2023-01-01");
  const k26 = stats(koš, "2026-01-01", "2026-12-15");
  if (!y22 || !y26) { console.log(`  ${d}: chybí data`); continue; }
  const c1 = y22.ret > -0.05 && y26.ret > -0.05;
  const botDD = Math.min(y22.maxDD, y26.maxDD);
  const c2 = botDD > -0.20;
  const total = h.tr.reduce((a, b) => a + b.pnl, 0);
  const arb = h.tr.filter(t => ARB.has(t.strat)).reduce((a, b) => a + b.pnl, 0);
  const arbShare = total > 0 ? arb / total : 0;
  const c3 = arbShare > 0.5;
  console.log(`  ${d}:`);
  console.log(`    1) 2022/2026: bot ${pct(y22.ret)} / ${pct(y26.ret)} vs koš ${pct(k22.ret)} / ${pct(k26.ret)} -> ${c1 ? "SPLNĚNO" : "NESPLNĚNO"}`);
  console.log(`    2) max DD v krizích: bot ${pct(botDD)} vs koš ${pct(Math.min(k22.maxDD, k26.maxDD))} (limit 20 %) -> ${c2 ? "SPLNĚNO" : "NESPLNĚNO"}`);
  console.log(`    3) podíl arbitráže/fundingu: ${(arbShare * 100).toFixed(1)} % -> ${c3 ? "SPLNĚNO" : "NESPLNĚNO"}`);
}
