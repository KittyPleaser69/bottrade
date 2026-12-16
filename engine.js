// Denní smyčka: data -> strategie -> risk -> virtuální exekuce -> účetnictví
const fs = require("fs");
const path = require("path");
const { EmaCross, Pairs, Carry, Basis, RsiReversion, Donchian, Momentum, Triangular, Squeeze, RiskShock, FearGreed, Seasonality } = require("./strategies");
const { ema } = require("./indicators");
const Portfolio = require("./portfolio");

function run(cfg, prices, funding, feargreed) {
  // vyřadit aktiva bez dat (neúspěšné stažení) — jinak by strategie padaly na undefined
  for (const s of Object.keys(prices)) {
    if (!prices[s] || !prices[s].length) delete prices[s];
  }
  // seznamy aktiv strategií oříznout na dostupná data
  for (const key of ["EMA_ASSETS", "BO_ASSETS", "MOM_ASSETS", "SQ_ASSETS", "RSI_ASSETS", "MOM_SHORT_ASSETS", "FG_ASSETS", "SEAS_ASSETS"]) {
    cfg[key] = (cfg[key] || []).filter(a => prices[a]);
  }
  const symbols = Object.keys(prices);
  const dates = prices[symbols[0]].map(r => r.date);
  const dateIdx = new Map(dates.map((d, i) => [d, i]));
  const closeMap = {};
  for (const s of symbols) closeMap[s] = new Map(prices[s].map(r => [r.date, r.c]));

  const tradeDates = dates.filter(d => d >= cfg.TRADE_START && d < cfg.END);
  const selDate = dates.filter(d => d < cfg.TRADE_START).pop();
  const selIndex = dateIdx.get(selDate);

  // Bear brána: globální režim z EMA200 vybraných aktiv (bez lookaheadu)
  const bearAssets = (cfg.BEAR_ASSETS || []).filter(a => prices[a]);
  const bearEma = {};
  for (const a of bearAssets) bearEma[a] = ema(prices[a].map(r => r.c), cfg.BEAR_EMA);

  const strategies = [
    new EmaCross(cfg, prices),
    ...(cfg.PAIR_ENABLED ? [new Pairs(cfg, prices, selIndex)] : []),
    ...(cfg.RSI_ENABLED ? [new RsiReversion(cfg, prices)] : []),
    new Donchian(cfg, prices),
    new Momentum(cfg, prices),
    new Triangular(cfg, prices),
    new Basis(cfg, prices),
    new Squeeze(cfg, prices),
    ...(cfg.RS_ENABLED ? [new RiskShock(cfg, prices)] : []),
    ...(cfg.FG_ENABLED ? [new FearGreed(cfg, prices, feargreed)] : []),
    ...(cfg.SEAS_ENABLED ? [new Seasonality(cfg, prices)] : []),
  ];
  const carry = new Carry(cfg, funding);
  if (carry.enabled) strategies.push(carry);

  const pf = new Portfolio(cfg.START_CAPITAL, cfg);
  const events = [];
  const kills = [];
  let pausedUntil = null;
  let lastCloses = null;
  let prevEq = null;
  const dailyRets = [];

  for (const d of tradeDates) {
    const i = dateIdx.get(d);
    const closes = {};
    for (const s of symbols) closes[s] = closeMap[s].get(d);
    lastCloses = closes;

    // Bear brána pro shorty
    if (cfg.BEAR_GATE && bearAssets.length) {
      const below = bearAssets.map(a => {
        const e = bearEma[a][i];
        return Number.isFinite(e) && closes[a] < e;
      });
      pf.bearRegime = cfg.BEAR_MODE === "and" ? below.every(Boolean) : below.some(Boolean);
    } else {
      pf.bearRegime = !cfg.BEAR_GATE;
    }

    pf.mark(closes, d);

    // V11: realizovaná volatilita portfolia jen z UZAVŘENÝCH dní (bez lookaheadu a bez
    // dnešního výnosu — jinak by kill switch byl procyklický). Škáluje se jí velikost pozic.
    let realizedVol = cfg.TARGET_VOL;
    if (dailyRets.length >= 2) {
      const w = dailyRets.slice(-cfg.VOL_LOOKBACK);
      const m = w.reduce((a, b) => a + b, 0) / w.length;
      const v = w.reduce((a, b) => a + (b - m) ** 2, 0) / (w.length - 1);
      realizedVol = Math.sqrt(Math.max(v, 0)) * Math.sqrt(365);
    }
    if (!Number.isFinite(realizedVol) || realizedVol <= 0) realizedVol = cfg.TARGET_VOL;
    pf.riskScalar = Math.min(cfg.RISK_SCALAR_MAX, Math.max(cfg.RISK_SCALAR_MIN, cfg.TARGET_VOL / realizedVol));
    const killLim = Math.min(cfg.KILL_DD_MAX, Math.max(cfg.KILL_DD_MIN, cfg.KILL_VOL_MULT * realizedVol));
    // dnešní výnos zaznamenat až po výpočtu volatility — pro příští den
    if (prevEq !== null) dailyRets.push(pf.equity / prevEq - 1);
    prevEq = pf.equity;

    // Jistič: po kill switchi pauza, pak pokračování
    if (pausedUntil) {
      if (d < pausedUntil) continue;
      pausedUntil = null;
    }

    // Kill switch: drawdown úměrný realizované volatilitě -> zavřít vše, reset maxima, pauza
    if (pf.equity <= pf.peak * (1 - killLim)) {
      for (const p of [...pf.positions]) pf.close(p, closes, d, "kill switch (max drawdown)");
      kills.push(d);
      pf.mark(closes, d);
      pf.peak = pf.equity; // nové high-water mark po jističi
      pf.peakDate = d;
      pausedUntil = addDays(d, cfg.KILL_PAUSE_DAYS);
      events.push(`${d}: KILL SWITCH — pokles ${(killLim * 100).toFixed(1)} % od maxima (realizovana vol ${(realizedVol * 100).toFixed(0)} %), pauza ${cfg.KILL_PAUSE_DAYS} dni`);
      continue;
    }

    const dayChg = pf.curve.length >= 2
      ? pf.curve[pf.curve.length - 1].equity / pf.curve[pf.curve.length - 2].equity - 1
      : 0;

    // Stop-lossy na cenové úrovni (pro long pod stopem, pro short nad stopem)
    for (const p of [...pf.positions]) {
      if (p.stop === null) continue;
      const px = closes[p.legs[0].asset];
      const dir = p.legs[0].qty > 0 ? 1 : -1;
      if ((dir === 1 && px <= p.stop) || (dir === -1 && px >= p.stop)) {
        pf.close(p, closes, d, "stop-loss");
      }
    }

    const orders = [];
    for (const st of strategies) orders.push(...st.orders(d, i, pf));

    // 1) okamžité zisky (triangular cykly) a uzavření pozic (signály)
    for (const o of orders) {
      if (o.action === "instant") {
        pf.bookInstant(o.strategy, o.asset, d, o.reason, o.pnl);
        continue;
      }
      if (o.action !== "close") continue;
      const pos = pf.positionFor(o.strategy, o.asset);
      if (pos) pf.close(pos, closes, d, o.reason);
    }

    // 2) denní loss limit -> zákaz nových vstupů
    const halt = dayChg < cfg.DAILY_LOSS_LIMIT;
    if (halt) {
      events.push(`${d}: denní ztráta ${(dayChg * 100).toFixed(2)} % — nové vstupy zablokovány`);
    }

    // 3) nové vstupy (s hlídáním hotovosti)
    if (!halt) {
      for (const o of orders) {
        if (o.action !== "open") continue;
        if (pf.positionFor(o.strategy, o.asset)) continue;
        let cost = 0;
        for (const [, usd, side] of o.legs) if (side > 0) cost += usd * (pf.riskScalar || 1);
        if (cost > pf.cash) {
          events.push(`${d}: nedostatek hotovosti pro ${o.strategy} ${o.asset} (${cost.toFixed(0)} > ${pf.cash.toFixed(0)})`);
          continue;
        }
        pf.open(o, closes, d);
      }
    }

    // 4) funding pro carry pozice
    for (const p of [...pf.positions]) {
      if (p.strategy === "carry") pf.accrueFunding(p, carry.rateAt(d), d);
    }

    pf.mark(closes, d);
  }

  return { pf, strategies, kills, tradeDates, events, lastCloses };
}

function addDays(dateStr, n) {
  return new Date(Date.parse(dateStr) + n * 86400000).toISOString().slice(0, 10);
}

function fmt(x) {
  return x.toLocaleString("cs-CZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pct(x) {
  return (x * 100).toFixed(2) + " %";
}

function spark(vals, width) {
  const step = Math.max(1, Math.floor(vals.length / width));
  const sampled = vals.filter((_, i) => i % step === 0);
  const min = Math.min(...sampled);
  const max = Math.max(...sampled);
  const rng = max - min || 1;
  const chars = "▁▂▃▄▅▆▇█";
  return sampled.map(v => chars[Math.min(7, Math.floor(((v - min) / rng) * 8))]).join("");
}

function report(res, cfg) {
  const pf = res.pf;
  const outDir = path.join(__dirname, "output");
  fs.mkdirSync(outDir, { recursive: true });

  const curve = [...new Map(pf.curve.map(c => [c.date, c.equity]))].map(([date, equity]) => ({ date, equity }));
  const eq = curve.map(c => c.equity);
  const startEq = cfg.START_CAPITAL;
  const endEq = eq[eq.length - 1] || startEq;
  const total = endEq / startEq - 1;
  const days = curve.length;
  const ann = days > 0 ? Math.pow(endEq / startEq, 365 / days) - 1 : 0;

  let peak = -Infinity;
  let maxDD = 0;
  for (const e of eq) {
    peak = Math.max(peak, e);
    maxDD = Math.min(maxDD, e / peak - 1);
  }
  const rets = [];
  for (let i = 1; i < eq.length; i++) rets.push(eq[i] / eq[i - 1] - 1);
  const mean = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : 0;
  const std = rets.length > 1
    ? Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1))
    : 0;
  const sharpe = std > 0 ? (mean / std) * Math.sqrt(365) : 0;

  const trades = pf.closed;
  const wins = trades.filter(t => t.pnl > 0);
  const perStrat = {};
  for (const t of trades) perStrat[t.strategy] = (perStrat[t.strategy] || 0) + t.pnl;

  const pairsSt = res.strategies.find(s => s.name === "pairs");
  const triSt = res.strategies.find(s => s.name === "triarb");

  console.log("");
  console.log("========== VYSLEDEK SIMULACE ==========");
  console.log(`Obdobi:  ${res.tradeDates[0]} -> ${res.tradeDates[res.tradeDates.length - 1]}  (${days} dni)`);
  console.log(`Kapital: ${fmt(startEq)} USDT -> ${fmt(endEq)} USDT`);
  console.log(`Vynos:   ${pct(total)}   (anualizovane ${pct(ann)})`);
  console.log(`Max DD:  ${pct(maxDD)}   Sharpe: ${sharpe.toFixed(2)}`);
  console.log(`Obchodu: ${trades.length}   (win rate ${trades.length ? ((wins.length / trades.length) * 100).toFixed(0) : 0} %)`);
  console.log(`Kill switch: ${res.kills.length ? res.kills.length + "x (" + res.kills.join(", ") + ")" : "ne"}`);
  const off = [];
  if (!cfg.PAIR_ENABLED) off.push("pairs");
  if (!cfg.RSI_ENABLED) off.push("rsi");
  if (off.length) console.log(`Vypnute strategie: ${off.join(", ")}`);

  // Roční přehled
  console.log("");
  console.log("Roky:");
  const years = [...new Set(curve.map(c => c.date.slice(0, 4)))];
  let prevEnd = startEq;
  for (const y of years) {
    const eqY = curve.filter(c => c.date.startsWith(y)).map(c => c.equity);
    if (!eqY.length) continue;
    const endY = eqY[eqY.length - 1];
    let peakY = prevEnd, ddY = 0;
    for (const e of eqY) {
      peakY = Math.max(peakY, e);
      ddY = Math.min(ddY, e / peakY - 1);
    }
    const retY = endY / prevEnd - 1;
    const nY = trades.filter(t => t.closed.startsWith(y)).length;
    console.log(`  ${y}: ${pct(retY).padStart(9)}   maxDD ${pct(ddY).padStart(9)}   (${nY} obchodu)`);
    prevEnd = endY;
  }

  console.log("");
  if (pairsSt && pairsSt.selected.length) {
    console.log(`Vybrane pary (kointegrace p<0.05, okno ${cfg.PAIR_SELECT_WINDOW} dni pred startem):`);
    for (const pr of pairsSt.selected) {
      console.log(`  ${pr.name.padEnd(18)} p=${pr.pvalue.toFixed(4)}  beta=${pr.beta.toFixed(3)}`);
    }
  } else {
    console.log("Vybrane pary: zadne (zadny par neprosel testem p<0.05)");
  }

  console.log("");
  console.log("Vysledky podle strategie:");
  const names = {
    ema: "EMA cross", pairs: "Pairs trading", carry: "Funding carry", basis: "Basis (futures)",
    rsi: "RSI reversion", breakout: "Donchian breakout", momentum: "Momentum rotace",
    triarb: "Triangular", squeeze: "Squeeze",
  };
  for (const k of Object.keys(perStrat).sort((a, b) => perStrat[b] - perStrat[a])) {
    const n = trades.filter(t => t.strategy === k).length;
    console.log(`  ${(names[k] || k).padEnd(18)} ${fmt(perStrat[k]).padStart(12)} USDT   (${n} obchodu)`);
  }

  if (triSt && triSt.bestLog.length) {
    const b = triSt.bestLog.reduce((x, y) => (y.profit > x.profit ? y : x));
    const nPos = triSt.bestLog.filter(x => x.profit > cfg.TRI_MIN_PROFIT).length;
    console.log("");
    console.log(`Triangular skener: max denni prilezitost ${pct(b.profit)} (${b.date}), nad prahem ${nPos} dni`);
  }

  const open = pf.positions;
  if (open.length) {
    console.log("");
    console.log(`Otevrene pozice na konci (${open.length}):`);
    for (const p of open) {
      let pnl = -p.fees + p.funding;
      for (const l of p.legs) pnl += l.qty * (res.lastCloses[l.asset] - l.entry);
      console.log(`  ${p.strategy.padEnd(8)} ${p.asset.padEnd(20)} od ${p.opened}  open PnL ${fmt(pnl)} USDT`);
    }
  }

  console.log("");
  console.log("Equity krivka:");
  console.log("  " + spark(eq, 72));

  if (res.events.length) {
    console.log("");
    console.log("Udalosti:");
    if (res.events.length <= 40) {
      for (const e of res.events) console.log("  " + e);
    } else {
      for (const e of res.events.slice(0, 25)) console.log("  " + e);
      console.log(`  ... (+${res.events.length - 35} dalších)`);
      for (const e of res.events.slice(-10)) console.log("  " + e);
    }
  }

  // CSV výstupy
  fs.writeFileSync(
    path.join(outDir, "equity.csv"),
    "date,equity\n" + curve.map(c => `${c.date},${c.equity.toFixed(2)}`).join("\n")
  );
  const tradeRows = trades.map(t => {
    const alloc = t.legs.reduce((s, l) => s + Math.abs(l.qty) * l.entry, 0) + t.fees;
    const dir = t.legs.length === 1 ? (t.legs[0].qty < 0 ? "short" : "long") : (t.legs.length ? "hedge" : "instant");
    return [t.sid, t.strategy, t.asset, dir, t.opened, t.closed, t.reason.replace(/,/g, ";"), t.pnl.toFixed(2), t.funding.toFixed(2), alloc.toFixed(2)].join(",");
  });
  fs.writeFileSync(
    path.join(outDir, "trades.csv"),
    "sid,strategy,asset,dir,opened,closed,reason,pnl_usdt,funding_usdt,alloc_usdt\n" + tradeRows.join("\n")
  );
  console.log("");
  console.log("Vystupy: output/equity.csv, output/trades.csv");
}

module.exports = { run, report };
