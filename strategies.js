const { ema, adx, ols, adfPValue, rollingZ, rollingMean, rsi, donchian, bollinger } = require("./indicators");

function daysBetween(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

function nextMonth(dateStr) {
  const [y, m] = dateStr.split("-").map(Number);
  const nm = m === 12 ? 1 : m + 1;
  const ny = m === 12 ? y + 1 : y;
  return `${ny}-${String(nm).padStart(2, "0")}-01`;
}

function addDays(dateStr, n) {
  return new Date(Date.parse(dateStr) + n * 86400000).toISOString().slice(0, 10);
}

function isCrypto(a) {
  return a.endsWith("/USDT");
}

class EmaCross {
  constructor(cfg, prices) {
    this.name = "ema";
    this.cfg = cfg;
    this.prices = prices;
    this.cache = {};
    for (const a of cfg.EMA_ASSETS) {
      const rows = prices[a];
      const c = rows.map(r => r.c);
      this.cache[a] = {
        emaF: ema(c, cfg.EMA_FAST),
        emaS: ema(c, cfg.EMA_SLOW),
        ema200: ema(c, 200),
        adx: adx(rows.map(r => r.h), rows.map(r => r.l), c, cfg.ADX_PERIOD),
      };
    }
  }

  orders(d, i, pf) {
    const out = [];
    for (const a of this.cfg.EMA_ASSETS) {
      const s = this.cache[a];
      const cur = { f: s.emaF[i], sl: s.emaS[i], adx: s.adx[i] };
      const prev = i > 0 ? { f: s.emaF[i - 1], sl: s.emaS[i - 1] } : cur;
      const c = this.prices[a][i].c;
      const pos = pf.positionFor(this.name, a);
      if (pos) {
        const dir = pos.legs[0].qty > 0 ? 1 : -1;
        if ((dir === 1 && cur.f < cur.sl && prev.f >= prev.sl) ||
            (dir === -1 && cur.f > cur.sl && prev.f <= prev.sl)) {
          out.push({ action: "close", strategy: this.name, asset: a, reason: dir === 1 ? "death cross" : "golden cross" });
        }
      } else if (cur.adx > this.cfg.ADX_MIN) {
        if (cur.f > cur.sl && prev.f <= prev.sl) {
          out.push({
            action: "open", strategy: this.name, asset: a,
            legs: [[a, pf.equity * this.cfg.EMA_ALLOC_PCT, 1, "spot"]],
            reason: `golden cross, ADX ${cur.adx.toFixed(1)}`,
            stop: c * (1 + this.cfg.EMA_STOP_PCT),
            meta: {},
          });
        } else if (this.cfg.EMA_SHORT && cur.f < cur.sl && prev.f >= prev.sl &&
                   Number.isFinite(s.ema200[i]) && c < s.ema200[i]) {
          out.push({
            action: "open", strategy: this.name, asset: a,
            legs: [[a, pf.equity * this.cfg.EMA_ALLOC_PCT, -1, isCrypto(a) ? "perp" : "spot"]],
            reason: `death cross short, ADX ${cur.adx.toFixed(1)}`,
            stop: c * (1 + this.cfg.EMA_SHORT_STOP_PCT),
            meta: {},
          });
        }
      }
    }
    return out;
  }
}

class Pairs {
  constructor(cfg, prices, selectIndex) {
    this.name = "pairs";
    this.cfg = cfg;
    this.prices = prices;
    this.syms = (cfg.PAIR_UNIVERSE || cfg.SYMBOLS).filter(s => prices[s]);
    this.logs = {};
    for (const s of this.syms) this.logs[s] = prices[s].map(r => Math.log(r.c));
    this.selected = [];
    this.select(selectIndex);
    this.nextReselect = null;
  }

  select(upToIndex) {
    const cfg = this.cfg;
    const winStart = Math.max(0, upToIndex - cfg.PAIR_SELECT_WINDOW + 1);
    const cands = [];
    for (let i = 0; i < this.syms.length; i++) {
      for (let j = i + 1; j < this.syms.length; j++) {
        const a = this.syms[i], b = this.syms[j];
        const la = this.logs[a].slice(winStart, upToIndex + 1);
        const lb = this.logs[b].slice(winStart, upToIndex + 1);
        const { b: beta, resid } = ols(la, lb);
        const p = adfPValue(resid);
        if (p < cfg.PAIR_PVALUE) cands.push({ p, a, b, beta });
      }
    }
    cands.sort((x, y) => x.p - y.p);
    this.selected = [];
    for (const c of cands.slice(0, cfg.PAIR_MAX)) {
      const spread = this.logs[c.a].map((v, k) => v - c.beta * this.logs[c.b][k]);
      const z = rollingZ(spread, cfg.PAIR_Z_WINDOW);
      this.selected.push({ name: `${c.a}|${c.b}`, a: c.a, b: c.b, beta: c.beta, pvalue: c.p, z });
    }
  }

  orders(d, i, pf) {
    const out = [];
    if (this.nextReselect === null) this.nextReselect = addDays(this.cfg.TRADE_START, this.cfg.PAIR_RESELECT_DAYS);
    if (d >= this.nextReselect) {
      this.select(i);
      this.nextReselect = addDays(this.nextReselect, this.cfg.PAIR_RESELECT_DAYS);
      for (const p of [...pf.positions]) {
        if (p.strategy === this.name && !this.selected.find(s => s.name === p.asset)) {
          out.push({ action: "close", strategy: this.name, asset: p.asset, reason: "pár vypadl z ročního výběru" });
        }
      }
    }
    for (const pr of this.selected) {
      const z = pr.z[i];
      if (z === null || !Number.isFinite(z)) continue;
      const pos = pf.positionFor(this.name, pr.name);
      if (pos) {
        if ((pos.meta.dir === -1 && z <= 0) || (pos.meta.dir === 1 && z >= 0)) {
          out.push({ action: "close", strategy: this.name, asset: pr.name, reason: `z reverze (${z.toFixed(2)})` });
        } else if (Math.abs(z) > this.cfg.PAIR_Z_STOP) {
          out.push({ action: "close", strategy: this.name, asset: pr.name, reason: `z-stop (${z.toFixed(2)})` });
        } else if (daysBetween(pos.opened, d) > this.cfg.PAIR_TIME_STOP) {
          out.push({ action: "close", strategy: this.name, asset: pr.name, reason: "time stop" });
        }
      } else {
        const perLeg = (pf.equity * this.cfg.PAIR_SLEEVE_PCT) / this.cfg.PAIR_MAX / 2;
        if (z > this.cfg.PAIR_Z_ENTRY) {
          out.push({
            action: "open", strategy: this.name, asset: pr.name,
            legs: [[pr.a, perLeg, -1, isCrypto(pr.a) ? "perp" : "spot"], [pr.b, perLeg, 1, "spot"]],
            reason: `z>2 (${z.toFixed(2)})`, meta: { dir: -1 },
          });
        } else if (z < -this.cfg.PAIR_Z_ENTRY) {
          out.push({
            action: "open", strategy: this.name, asset: pr.name,
            legs: [[pr.a, perLeg, 1, "spot"], [pr.b, perLeg, -1, isCrypto(pr.b) ? "perp" : "spot"]],
            reason: `z<-2 (${z.toFixed(2)})`, meta: { dir: 1 },
          });
        }
      }
    }
    return out;
  }
}

class Carry {
  constructor(cfg, funding) {
    this.name = "carry";
    this.cfg = cfg;
    this.enabled = !!funding && funding.length > 0;
    if (!this.enabled) return;
    this.funding = funding;
    this.idx = new Map(funding.map((r, i) => [r.date, i]));
    this.avg = rollingMean(funding.map(r => r.rate), cfg.CARRY_LOOKBACK);
  }

  rateAt(date) {
    if (!this.enabled) return 0;
    const i = this.idx.get(date);
    return i === undefined ? 0 : this.funding[i].rate;
  }

  orders(d, i, pf) {
    const out = [];
    if (!this.enabled) return out;
    const a = this.cfg.CARRY_ASSET;
    const fi = this.idx.get(d);
    if (fi === undefined || this.avg[fi] === null) return out;
    const avg = this.avg[fi];
    const pos = pf.positionFor(this.name, a);
    if (pos) {
      if (avg < 0) {
        out.push({ action: "close", strategy: this.name, asset: a, reason: `funding negativní (${(avg * 100).toFixed(4)} %)` });
      }
    } else if (avg > this.cfg.CARRY_FUND_THRESHOLD) {
      const perLeg = (pf.equity * this.cfg.CARRY_SLEEVE_PCT) / 2;
      out.push({
        action: "open", strategy: this.name, asset: a,
        legs: [[a, perLeg, 1, "spot"], [a, perLeg, -1, "perp"]],
        reason: `funding ${(avg * 100).toFixed(4)} %/8h`, meta: {},
      });
    }
    return out;
  }
}

// Basis trade: long spot + short kvartální futures 1:1, držet do expirace
class Basis {
  constructor(cfg, prices) {
    this.name = "basis";
    this.cfg = cfg;
    this.spotKey = cfg.BASIS_ASSET;
    this.spot = prices[this.spotKey] ? prices[this.spotKey].map(r => r.c) : [];
    this.contracts = [];
    for (const c of cfg.BASIS_CONTRACTS) {
      if (prices[c.sym]) this.contracts.push({ ...c, series: prices[c.sym].map(r => r.c) });
    }
    this.contracts.sort((x, y) => x.expiry.localeCompare(y.expiry));
  }

  orders(d, i, pf) {
    const out = [];
    const asset = `${this.spotKey}@basis`;
    const pos = pf.positionFor(this.name, asset);
    if (pos) {
      if (d >= pos.meta.expiry) {
        out.push({ action: "close", strategy: this.name, asset, reason: `expirace ${pos.meta.expiry}` });
      }
      return out;
    }
    const c = this.contracts.find(x => x.expiry > d);
    if (!c || this.spot.length === 0) return out;
    const F = c.series[i], S = this.spot[i];
    if (!F || !S || !Number.isFinite(F) || !Number.isFinite(S)) return out;
    const days = daysBetween(d, c.expiry);
    if (days < this.cfg.BASIS_MIN_DAYS) return out;
    const ann = (F / S - 1) * (365 / days);
    if (ann > this.cfg.BASIS_MIN_ANN) {
      const perLeg = (pf.equity * this.cfg.BASIS_ALLOC_PCT) / 2;
      out.push({
        action: "open", strategy: this.name, asset,
        legs: [[this.spotKey, perLeg, 1, "spot"], [c.sym, perLeg, -1, "perp"]],
        reason: `báze ${(ann * 100).toFixed(1)} % p.a. (${c.sym})`,
        meta: { expiry: c.expiry },
      });
    }
    return out;
  }
}

// RSI mean reversion: nákup pod RSI 30, výstup nad 55, stop-loss
// Filtr trendu: vstup jen nad EMA200 (nechytat padající nože v downtrendu)
class RsiReversion {
  constructor(cfg, prices) {
    this.name = "rsi";
    this.cfg = cfg;
    this.prices = prices;
    this.cache = {};
    this.ema200 = {};
    for (const a of cfg.RSI_ASSETS) {
      this.cache[a] = rsi(prices[a].map(r => r.c), cfg.RSI_PERIOD);
      this.ema200[a] = ema(prices[a].map(r => r.c), 200);
    }
  }

  orders(d, i, pf) {
    const out = [];
    for (const a of this.cfg.RSI_ASSETS) {
      const r = this.cache[a][i];
      if (r === null || !Number.isFinite(r)) continue;
      const pos = pf.positionFor(this.name, a);
      if (pos) {
        if (r >= this.cfg.RSI_SELL) {
          out.push({ action: "close", strategy: this.name, asset: a, reason: `RSI ${r.toFixed(1)} >= ${this.cfg.RSI_SELL}` });
        }
      } else if (r < this.cfg.RSI_BUY && this.prices[a][i].c > this.ema200[a][i]) {
        const c = this.prices[a][i].c;
        out.push({
          action: "open", strategy: this.name, asset: a,
          legs: [[a, pf.equity * this.cfg.RSI_ALLOC_PCT, 1, "spot"]],
          reason: `RSI ${r.toFixed(1)} < ${this.cfg.RSI_BUY} (nad EMA200)`,
          stop: c * (1 + this.cfg.RSI_STOP_PCT),
          meta: {},
        });
      }
    }
    return out;
  }
}

// Donchian breakout: long nad 55denním high, short pod 55denním low (jen pod EMA200)
class Donchian {
  constructor(cfg, prices) {
    this.name = "breakout";
    this.cfg = cfg;
    this.prices = prices;
    this.cache = {};
    for (const a of cfg.BO_ASSETS) {
      const rows = prices[a];
      this.cache[a] = {
        ...donchian(rows.map(r => r.h), rows.map(r => r.l), cfg.BO_ENTRY, cfg.BO_EXIT),
        ema200: ema(rows.map(r => r.c), 200),
      };
    }
  }

  orders(d, i, pf) {
    const out = [];
    for (const a of this.cfg.BO_ASSETS) {
      const c = this.prices[a][i].c;
      const ch = this.cache[a];
      const pos = pf.positionFor(this.name, a);
      if (pos) {
        const dir = pos.legs[0].qty > 0 ? 1 : -1;
        if (dir === 1 && c < ch.loExit[i]) {
          out.push({ action: "close", strategy: this.name, asset: a, reason: "exit (20d low)" });
        } else if (dir === -1 && c > ch.hiExit[i]) {
          out.push({ action: "close", strategy: this.name, asset: a, reason: "exit (20d high)" });
        }
      } else {
        if (c > ch.hiEntry[i]) {
          out.push({
            action: "open", strategy: this.name, asset: a,
            legs: [[a, pf.equity * this.cfg.BO_ALLOC_PCT, 1, "spot"]],
            reason: "breakout (55d high)",
            stop: c * (1 + this.cfg.BO_STOP_PCT),
            meta: {},
          });
        } else if (pf.bearRegime && this.cfg.BO_SHORT && c < ch.loEntry[i] &&
                   Number.isFinite(ch.ema200[i]) && c < ch.ema200[i] &&
                   i >= this.cfg.SHORT_TREND_DAYS &&
                   Number.isFinite(ch.ema200[i - this.cfg.SHORT_TREND_DAYS]) &&
                   ch.ema200[i] < ch.ema200[i - this.cfg.SHORT_TREND_DAYS]) {
          out.push({
            action: "open", strategy: this.name, asset: a,
            legs: [[a, pf.equity * this.cfg.BO_SHORT_ALLOC_PCT, -1, isCrypto(a) ? "perp" : "spot"]],
            reason: "breakdown (55d low) v klesajícím trendu",
            stop: c * (1 + this.cfg.BO_SHORT_STOP_PCT),
            meta: {},
          });
        }
      }
    }
    return out;
  }
}

// Cross-sectional momentum: měsíčně long top-N (výnos > 0) + short bottom-N akcií/ETF pod EMA200
class Momentum {
  constructor(cfg, prices) {
    this.name = "momentum";
    this.cfg = cfg;
    this.prices = prices;
    this.ret = {};
    for (const a of cfg.MOM_ASSETS) {
      const c = prices[a].map(r => r.c);
      const r = new Array(c.length).fill(null);
      for (let i = cfg.MOM_LOOKBACK; i < c.length; i++) {
        r[i] = c[i] / c[i - cfg.MOM_LOOKBACK] - 1;
      }
      this.ret[a] = r;
    }
    this.ema200 = {};
    const trendAssets = cfg.MOM_TREND_FILTER ? cfg.MOM_ASSETS : [];
    for (const a of new Set([...trendAssets, ...cfg.MOM_SHORT_ASSETS])) {
      if (prices[a]) this.ema200[a] = ema(prices[a].map(r => r.c), 200);
    }
    this.nextRebalance = null;
  }

  orders(d, i, pf) {
    const out = [];
    if (this.nextRebalance === null) this.nextRebalance = nextMonth(d);
    if (d < this.nextRebalance) return out;
    this.nextRebalance = nextMonth(d);

    const ranked = this.cfg.MOM_ASSETS
      .map(a => ({ a, r: this.ret[a][i] }))
      .filter(x => x.r !== null && Number.isFinite(x.r))
      .sort((x, y) => y.r - x.r);
    const longCandidates = this.cfg.MOM_TREND_FILTER
      ? ranked.filter(x => Number.isFinite(this.ema200[x.a]?.[i]) && this.prices[x.a][i].c > this.ema200[x.a][i])
      : ranked;
    const top = longCandidates.slice(0, this.cfg.MOM_TOP)
      .filter(x => x.r > 0)
      .map(x => x.a);
    const bottom = this.cfg.MOM_SHORT
      ? ranked.slice(-this.cfg.MOM_BOTTOM)
        .filter(x => x.r < this.cfg.MOM_SHORT_MIN_RET)
        .filter(x => this.cfg.MOM_SHORT_ASSETS.includes(x.a))
        .filter(x => Number.isFinite(this.ema200[x.a]?.[i]) && this.prices[x.a][i].c < this.ema200[x.a][i])
        .map(x => x.a)
      : [];
    const topSet = new Set(top);
    const botSet = new Set(bottom);

    for (const p of [...pf.positions]) {
      if (p.strategy !== this.name) continue;
      const dir = p.legs[0].qty > 0 ? 1 : -1;
      if ((dir === 1 && !topSet.has(p.asset)) || (dir === -1 && !botSet.has(p.asset))) {
        out.push({ action: "close", strategy: this.name, asset: p.asset, reason: "mimo výběr (měsíční rotace)" });
      }
    }
    for (const a of top) {
      if (!pf.positionFor(this.name, a)) {
        out.push({
          action: "open", strategy: this.name, asset: a,
          legs: [[a, pf.equity * this.cfg.MOM_ALLOC_PCT, 1, "spot"]],
          reason: `top momentum ${(this.ret[a][i] * 100).toFixed(1)} %/90d`,
          meta: {},
        });
      }
    }
    for (const a of bottom) {
      if (!pf.positionFor(this.name, a)) {
        const c = this.prices[a][i].c;
        out.push({
          action: "open", strategy: this.name, asset: a,
          legs: [[a, pf.equity * this.cfg.MOM_SHORT_ALLOC_PCT, -1, "spot"]],
          reason: `bottom momentum ${(this.ret[a][i] * 100).toFixed(1)} %/90d pod EMA200`,
          stop: c * (1 + this.cfg.MOM_SHORT_STOP_PCT),
          meta: {},
        });
      }
    }
    return out;
  }
}

// Triangular arbitráž: skener cyklů A->B->C->A na jedné burze
class Triangular {
  constructor(cfg, prices) {
    this.name = "triarb";
    this.cfg = cfg;
    this.pairs = {}; // "X/Y" -> { base, quote, series }
    for (const key of Object.keys(prices)) {
      const [base, quote] = key.split("/");
      if (!quote) continue;
      if (quote === "USDT" && cfg.SYMBOLS.includes(key)) {
        this.pairs[key] = { base, quote, series: prices[key].map(r => r.c) };
      } else if (cfg.TRI_PAIRS.includes(key)) {
        this.pairs[key] = { base, quote, series: prices[key].map(r => r.c) };
      }
    }
    this.factor = {}; // "A|B" -> { series, invert, key }
    for (const key of Object.keys(this.pairs)) {
      const { base, quote, series } = this.pairs[key];
      this.factor[`${base}|${quote}`] = { series, invert: false, key };
      this.factor[`${quote}|${base}`] = { series, invert: true, key };
    }
    this.nodes = ["USDT", ...new Set([
      ...cfg.SYMBOLS.map(s => s.split("/")[0]),
      ...cfg.TRI_PAIRS.flatMap(p => p.split("/")),
    ])];
    this.cycles = [];
    for (const a of this.nodes) {
      for (const b of this.nodes) {
        if (a === b) continue;
        for (const c of this.nodes) {
          if (a === c || b === c) continue;
          if (this.factor[`${a}|${b}`] && this.factor[`${b}|${c}`] && this.factor[`${c}|${a}`]) {
            this.cycles.push([a, b, c]);
          }
        }
      }
    }
    this.bestLog = []; // denní nejlepší příležitost (pro report)
  }

  orders(d, i, pf) {
    let best = null;
    for (const [a, b, c] of this.cycles) {
      const f1 = this.factor[`${a}|${b}`], f2 = this.factor[`${b}|${c}`], f3 = this.factor[`${c}|${a}`];
      const p1 = f1.series[i], p2 = f2.series[i], p3 = f3.series[i];
      if (!p1 || !p2 || !p3 || !Number.isFinite(p1 + p2 + p3)) continue;
      const factor = (f1.invert ? 1 / p1 : p1) * (f2.invert ? 1 / p2 : p2) * (f3.invert ? 1 / p3 : p3);
      const profit = factor - 1;
      if (!best || profit > best.profit) best = { profit, cycle: `${a}->${b}->${c}->${a}` };
    }
    if (!best) return [];
    this.bestLog.push({ date: d, profit: best.profit });
    if (best.profit > this.cfg.TRI_MIN_PROFIT) {
      const size = pf.equity * this.cfg.TRI_ALLOC_PCT;
      const costs = 3 * (this.cfg.FEE_SPOT + this.cfg.SLIPPAGE);
      const gain = size * (best.profit - costs);
      return [{
        action: "instant", strategy: this.name, asset: best.cycle, pnl: gain,
        reason: `cyklus +${(best.profit * 100).toFixed(3)} %`,
      }];
    }
    return [];
  }
}

// Fear & Greed kontrarián: extrémní strach -> nákup dipu, po neutralizaci výstup
class FearGreed {
  constructor(cfg, prices, fg) {
    this.name = "fg";
    this.cfg = cfg;
    this.prices = prices;
    this.enabled = !!fg && fg.length > 0;
    if (!this.enabled) return;
    this.idx = new Map(fg.map((r, i) => [r.date, i]));
    this.values = fg.map(r => r.value);
    this.lastEntry = {};
  }

  orders(d, i, pf) {
    const out = [];
    if (!this.enabled) return out;
    const fi = this.idx.get(d);
    if (fi === undefined || !Number.isFinite(this.values[fi])) return out;
    const v = this.values[fi];
    for (const a of this.cfg.FG_ASSETS) {
      const pos = pf.positionFor(this.name, a);
      if (pos) {
        if (v >= this.cfg.FG_SELL) {
          out.push({ action: "close", strategy: this.name, asset: a, reason: `strach odezněl (FG ${v})` });
        }
      } else if (v < this.cfg.FG_BUY) {
        const le = this.lastEntry[a];
        if (le && daysBetween(le, d) < this.cfg.FG_COOLDOWN_DAYS) continue;
        const c = this.prices[a][i].c;
        this.lastEntry[a] = d;
        out.push({
          action: "open", strategy: this.name, asset: a,
          legs: [[a, pf.equity * this.cfg.FG_ALLOC_PCT, 1, "spot"]],
          reason: `extrémní strach (FG ${v})`,
          stop: c * (1 + this.cfg.FG_STOP_PCT),
          meta: {},
        });
      }
    }
    return out;
  }
}

// Bollinger squeeze: stlačená pásma -> velký pohyb se blíží, směr dle momenta
class Squeeze {
  constructor(cfg, prices) {
    this.name = "squeeze";
    this.cfg = cfg;
    this.prices = prices;
    this.cache = {};
    for (const a of cfg.SQ_ASSETS) {
      const rows = prices[a];
      const c = rows.map(r => r.c);
      const bb = bollinger(c, cfg.SQ_PERIOD);
      const width = bb.up.map((u, k) =>
        u !== null && bb.lo[k] !== null && bb.mid[k] > 0 && Number.isFinite(u + bb.lo[k])
          ? (u - bb.lo[k]) / bb.mid[k] : null);
      const pctl = new Array(c.length).fill(null);
      const q = [];
      for (let k = 0; k < c.length; k++) {
        if (width[k] === null || !Number.isFinite(width[k])) { q.length = 0; continue; }
        q.push(width[k]);
        if (q.length > 180) q.shift();
        if (q.length >= 60) pctl[k] = q.filter(x => x <= width[k]).length / q.length;
      }
      const mom = new Array(c.length).fill(null);
      for (let k = cfg.SQ_MOM; k < c.length; k++) {
        if (Number.isFinite(c[k] + c[k - cfg.SQ_MOM]) && c[k - cfg.SQ_MOM] > 0) mom[k] = c[k] / c[k - cfg.SQ_MOM] - 1;
      }
      this.cache[a] = { pctl, mom, ema200: ema(c, 200) };
    }
  }

  orders(d, i, pf) {
    const out = [];
    for (const a of this.cfg.SQ_ASSETS) {
      const s = this.cache[a];
      const p = s.pctl[i], m = s.mom[i];
      if (p === null || m === null || !Number.isFinite(p + m)) continue;
      const pos = pf.positionFor(this.name, a);
      if (pos) {
        if (p > this.cfg.SQ_EXIT_PCTL) {
          out.push({ action: "close", strategy: this.name, asset: a, reason: `squeeze vybití (pctl ${p.toFixed(2)})` });
        } else if (daysBetween(pos.opened, d) > this.cfg.SQ_TIME_STOP) {
          out.push({ action: "close", strategy: this.name, asset: a, reason: "time stop (bez pohybu)" });
        }
      } else if (p < this.cfg.SQ_PCTL && Math.abs(m) > this.cfg.SQ_MOM_MIN) {
        const c = this.prices[a][i].c;
        if (m > 0) {
          out.push({
            action: "open", strategy: this.name, asset: a,
            legs: [[a, pf.equity * this.cfg.SQ_ALLOC_PCT, 1, "spot"]],
            reason: `squeeze + momentum +${(m * 100).toFixed(1)} %`,
            stop: c * (1 + this.cfg.SQ_STOP_PCT),
            meta: { side: 1 },
          });
        } else if (pf.bearRegime && this.cfg.SQ_SHORT &&
                   Number.isFinite(s.ema200[i]) && c < s.ema200[i] &&
                   i >= this.cfg.SHORT_TREND_DAYS &&
                   Number.isFinite(s.ema200[i - this.cfg.SHORT_TREND_DAYS]) &&
                   s.ema200[i] < s.ema200[i - this.cfg.SHORT_TREND_DAYS]) {
          out.push({
            action: "open", strategy: this.name, asset: a,
            legs: [[a, pf.equity * this.cfg.SQ_SHORT_ALLOC_PCT, -1, isCrypto(a) ? "perp" : "spot"]],
            reason: `squeeze breakdown ${(m * 100).toFixed(1)} %`,
            stop: c * (1 + this.cfg.SQ_SHORT_STOP_PCT),
            meta: { side: -1 },
          });
        }
      }
    }
    return out;
  }
}

// Risk shock: prudký pád akcií -> odrizikování krypto longů + blokace vstupů;
// akcie vzhůru a BTC zaostává -> doháněcí long
class RiskShock {
  constructor(cfg, prices) {
    this.name = "riskshock";
    this.cfg = cfg;
    this.spy = prices[cfg.RS_SHOCK_ASSET] ? prices[cfg.RS_SHOCK_ASSET].map(r => r.c) : [];
    this.btc = prices["BTC/USDT"] ? prices["BTC/USDT"].map(r => r.c) : [];
    this.blockUntil = null;
  }

  orders(d, i, pf) {
    const out = [];
    if (!this.spy.length) return out;
    const w = this.cfg.RS_SHOCK_WINDOW;
    const spyRet = i >= w && Number.isFinite(this.spy[i] + this.spy[i - w]) && this.spy[i - w] > 0
      ? this.spy[i] / this.spy[i - w] - 1 : null;
    if (spyRet !== null && spyRet <= this.cfg.RS_SHOCK_RET) {
      this.blockUntil = addDays(d, this.cfg.RS_BLOCK_DAYS);
      const dir = ["ema", "breakout", "momentum", "rsi", "fg", "squeeze", "season"];
      for (const p of [...pf.positions]) {
        if (dir.includes(p.strategy) && p.legs.some(l => isCrypto(l.asset) && l.qty > 0)) {
          out.push({
            action: "close", strategy: p.strategy, asset: p.asset,
            reason: `risk shock (SPY ${(spyRet * 100).toFixed(1)} %/${w}d)`,
          });
        }
      }
    }
    const a = "BTC/USDT";
    if (!this.btc.length) return out;
    const pos = pf.positionFor(this.name, a);
    if (pos) {
      const btc20 = i >= 20 && this.btc[i - 20] > 0 ? this.btc[i] / this.btc[i - 20] - 1 : null;
      if ((btc20 !== null && btc20 > 0) || daysBetween(pos.opened, d) > this.cfg.RS_CATCH_DAYS) {
        out.push({
          action: "close", strategy: this.name, asset: a,
          reason: btc20 !== null && btc20 > 0 ? "BTC dohnal akcie" : "time stop",
        });
      }
    } else if (!this.blockUntil || d >= this.blockUntil) {
      const spy20 = i >= 20 && this.spy[i - 20] > 0 ? this.spy[i] / this.spy[i - 20] - 1 : null;
      const btc20 = i >= 20 && this.btc[i - 20] > 0 ? this.btc[i] / this.btc[i - 20] - 1 : null;
      if (spy20 !== null && btc20 !== null && spy20 > this.cfg.RS_CATCH_EQ && btc20 < this.cfg.RS_CATCH_CRYPTO) {
        const c = this.btc[i];
        out.push({
          action: "open", strategy: this.name, asset: a,
          legs: [[a, pf.equity * this.cfg.RS_CATCH_ALLOC_PCT, 1, "spot"]],
          reason: `akcie +${(spy20 * 100).toFixed(1)} %, BTC ${(btc20 * 100).toFixed(1)} % — dohánění`,
          stop: c * (1 + this.cfg.SEAS_STOP_PCT),
          meta: {},
        });
      }
    }
    return out;
  }
}

// Sezónnost: bot se walk-forward učí, které kalendářní měsíce fungují
class Seasonality {
  constructor(cfg, prices) {
    this.name = "season";
    this.cfg = cfg;
    this.prices = prices;
    this.lastMonth = null;
    this.monthCache = {};
  }

  monthStats(asset, month, upToYear) {
    const key = `${asset}|${month}|${upToYear}`;
    if (this.monthCache[key]) return this.monthCache[key];
    const prefix = `-${String(month).padStart(2, "0")}-`;
    const rets = [];
    for (let y = 2020; y < upToYear; y++) {
      const rows = this.prices[asset].filter(r => r.date.startsWith(`${y}${prefix}`));
      if (rows.length && Number.isFinite(rows[0].c) && Number.isFinite(rows[rows.length - 1].c) && rows[0].c > 0) {
        rets.push(rows[rows.length - 1].c / rows[0].c - 1);
      }
    }
    const stat = {
      rets, n: rets.length,
      avg: rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : 0,
      wins: rets.filter(r => r > 0).length,
    };
    this.monthCache[key] = stat;
    return stat;
  }

  orders(d, i, pf) {
    const out = [];
    const [y, m] = d.split("-").map(Number);
    if (this.lastMonth === null) { this.lastMonth = m; return out; }
    if (m === this.lastMonth) {
      for (const a of this.cfg.SEAS_ASSETS) {
        const pos = pf.positionFor(this.name, a);
        if (pos && daysBetween(pos.opened, d) >= 28) {
          out.push({ action: "close", strategy: this.name, asset: a, reason: "konec měsíce" });
        }
      }
      return out;
    }
    this.lastMonth = m;
    for (const p of [...pf.positions]) {
      if (p.strategy === this.name) {
        out.push({ action: "close", strategy: this.name, asset: p.asset, reason: "měsíční rotace" });
      }
    }
    for (const a of this.cfg.SEAS_ASSETS) {
      const stat = this.monthStats(a, m, y);
      if (stat.n >= this.cfg.SEAS_MIN_YEARS && stat.wins / stat.n >= this.cfg.SEAS_WIN_RATE && stat.avg > 0) {
        const c = this.prices[a][i].c;
        out.push({
          action: "open", strategy: this.name, asset: a,
          legs: [[a, pf.equity * this.cfg.SEAS_ALLOC_PCT, 1, "spot"]],
          reason: `sezónnost: ${stat.wins}/${stat.n} zelených (prům. ${(stat.avg * 100).toFixed(1)} %)`,
          stop: c * (1 + this.cfg.SEAS_STOP_PCT),
          meta: {},
        });
      }
    }
    return out;
  }
}

module.exports = { EmaCross, Pairs, Carry, Basis, RsiReversion, Donchian, Momentum, Triangular, FearGreed, Squeeze, RiskShock, Seasonality };
