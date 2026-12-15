// Historická simulace: bot "obchoduje" 2020 -> dnes, data vidí jen do daného dne
const cfg = require("./config");
// varianty běhů bez editace configu: OVERRIDES='{"PAIR_ENABLED":true}' node simulate.js
if (process.env.OVERRIDES) Object.assign(cfg, JSON.parse(process.env.OVERRIDES));
const { getPrices, getStockPrices, getFx, getFunding, getFutures, getCrossPairs, getFearGreed, alignPrices } = require("./data");
const { run, report } = require("./engine");

function lastFriday(year, monthIdx) {
  const d = new Date(Date.UTC(year, monthIdx + 1, 0));
  while (d.getUTCDay() !== 5) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// Kvartální kontrakty BTCUSDT od 2020Q3 do konce simulace
function quarterlyContracts(end) {
  const out = [];
  for (let y = 2020; y <= 2026; y++) {
    for (const m of [2, 5, 8, 11]) {
      const exp = lastFriday(y, m);
      if (exp <= "2020-03-01" || exp >= end) continue;
      const sym = `BTC/USDT:${String(y).slice(2)}${String(m + 1).padStart(2, "0")}${exp.slice(8, 10)}`;
      out.push({ sym, expiry: exp });
    }
  }
  return out;
}

(async () => {
  console.log("=== Trading bot — historicka simulace 2020 -> dnes (walk-forward, bez lookaheadu) ===");
  console.log(`Obdobi obchodovani: ${cfg.TRADE_START} -> ${cfg.END}  (warmup od ${cfg.DATA_START})`);
  console.log("Stahuji data (verejna API, bez klicu)...");

  const prices = await getPrices(cfg.SYMBOLS, cfg.DATA_START, cfg.END);
  const rows = prices[cfg.SYMBOLS[0]];
  console.log(`  OK: ${cfg.SYMBOLS.length} krypto symbolu, ${rows.length} dennich svicek (${rows[0].date} -> ${rows[rows.length - 1].date})`);

  try {
    const stocks = await getStockPrices(cfg.STOCK_ASSETS, cfg.DATA_START, cfg.END);
    Object.assign(prices, stocks);
    const okCount = Object.values(stocks).filter(r => r.length).length;
    console.log(`  OK: akcie/ETF ${okCount}/${cfg.STOCK_ASSETS.length} dostupnych (zbytek vynechan)`);
  } catch (e) {
    console.log(`  Akcie/ETF nedostupne (${e.message}) — simulace poběží jen na kryptu`);
  }

  const contracts = quarterlyContracts(cfg.END);
  try {
    const fut = await getFutures(contracts.map(c => c.sym), cfg.DATA_START, cfg.END);
    Object.assign(prices, fut);
    cfg.BASIS_CONTRACTS = contracts.filter(c => prices[c.sym] && prices[c.sym].length);
    console.log(`  OK: kvartální futures — ${cfg.BASIS_CONTRACTS.length} kontraktu (${cfg.BASIS_CONTRACTS[0]?.expiry} -> ${cfg.BASIS_CONTRACTS.at(-1)?.expiry})`);
  } catch (e) {
    console.log(`  Futures nedostupne (${e.message}) — basis strategie vypnuta`);
  }

  try {
    const xp = await getCrossPairs(cfg.TRI_PAIRS, cfg.DATA_START, cfg.END);
    Object.assign(prices, xp);
    if (Object.keys(xp).length) console.log(`  OK: krizove pary ${Object.keys(xp).join(", ")} — triangular aktivní`);
  } catch (e) {
    console.log(`  Krizove pary nedostupne (${e.message}) — triangular vypnuta`);
  }

  // vyřadit aktiva bez dat před alignem (jinak by dostala prázdné/null řádky)
  const emptyAssets = Object.keys(prices).filter(s => !prices[s] || !prices[s].length);
  for (const s of emptyAssets) delete prices[s];
  if (emptyAssets.length) console.log(`  Vyrazeno ${emptyAssets.length} aktiv bez dat (stazeni selhalo)`);

  alignPrices(prices, Object.keys(prices));

  // FX konverze: zahraniční akcie (lokální měna) -> USD denními kurzy (ffill chybějících dní)
  try {
    const fxSymbols = [...new Set(Object.values(cfg.FX_MAP).map(m => m.pair))];
    const fx = await getFx(fxSymbols, cfg.DATA_START, cfg.END);
    const fxClose = {};
    for (const [p, rows] of Object.entries(fx)) fxClose[p] = new Map(rows.map(r => [r.date, r.c]));
    const okFx = Object.values(fx).filter(r => r.length).length;
    let fxCount = 0;
    for (const s of Object.keys(prices)) {
      const suf = s.split(".").pop();
      const m = cfg.FX_MAP[suf];
      if (!m) continue;
      const rates = fxClose[m.pair];
      if (!rates || !rates.size) {
        console.log(`  FX chybi pro ${s} (${m.pair}) — zustava v lokalni mene`);
        continue;
      }
      let last = null;
      prices[s] = prices[s].map(r => {
        const rate = rates.get(r.date);
        if (rate && Number.isFinite(rate) && rate > 0) last = rate;
        if (!last || r.c === null || r.c === undefined) return r;
        const f = m.mult ? x => x * last : x => x / last;
        return {
          date: r.date,
          o: r.o == null ? null : f(r.o), h: r.h == null ? null : f(r.h),
          l: r.l == null ? null : f(r.l), c: f(r.c), v: r.v,
        };
      });
      fxCount++;
    }
    console.log(`  FX konverze: ${fxCount} zahranicnich aktiv na USD (${okFx}/${fxSymbols.length} párů OK)`);
  } catch (e) {
    console.log(`  FX nedostupne (${e.message}) — zahranicni akcie zustanou v lokalnich menach`);
  }

  let funding = null;
  try {
    funding = await getFunding(cfg.CARRY_ASSET);
    console.log(`  Funding rates (${cfg.CARRY_ASSET}): OK, ${funding.length} dni (${funding[0].date} -> ${funding[funding.length - 1].date})`);
  } catch (e) {
    console.log(`  Funding rates nedostupne (${e.message}) — carry strategie vypnuta`);
  }

  let feargreed = null;
  if (cfg.FG_ENABLED) {
    try {
      feargreed = await getFearGreed();
      console.log(`  Fear & Greed: OK, ${feargreed.length} dni (${feargreed[0].date} -> ${feargreed[feargreed.length - 1].date})`);
    } catch (e) {
      console.log(`  Fear & Greed nedostupny (${e.message}) — strategie vypnuta`);
    }
  }

  const res = run(cfg, prices, funding, feargreed);
  report(res, cfg);
})().catch(e => {
  console.error("CHYBA:", e.message);
  console.error(e.stack);
  process.exit(1);
});
