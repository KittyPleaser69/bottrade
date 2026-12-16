// Virtuální účetnictví: hotovost, pozice, historie obchodů, equity křivka

class Portfolio {
  constructor(cash, cfg) {
    this.cash = cash;
    this.cfg = cfg;
    this.positions = [];
    this.closed = [];
    this.equity = cash;
    this.peak = cash;
    this.peakDate = null;
    this.curve = [];
    this._sid = 1;
    this.riskScalar = 1;
  }

  positionFor(strategy, asset) {
    return this.positions.find(p => p.strategy === strategy && p.asset === asset) || null;
  }

  feePct(kind) {
    return kind === "perp" ? this.cfg.FEE_PERP : this.cfg.FEE_SPOT;
  }

  // Poplatek za konverzi měny u zahraničních akcií (lokální měna -> USD a zpět)
  fxFee(asset, notional) {
    const fxp = this.cfg.FX_FEE_PCT || 0;
    if (!fxp) return 0;
    const suf = asset.split(".").pop();
    return this.cfg.FX_MAP && this.cfg.FX_MAP[suf] ? Math.abs(notional) * fxp : 0;
  }

  open(order, closes, date) {
    let fees = 0;
    const legs = [];
    for (const [asset, usd, side, kind] of order.legs) {
      const c = closes[asset];
      const px = c * (1 + this.cfg.SLIPPAGE * side);
      const qty = (usd / px) * side * (this.riskScalar || 1);
      const fee = Math.abs(qty) * px * this.feePct(kind);
      const fxfee = this.fxFee(asset, qty * px);
      this.cash -= qty * px + fee + fxfee;
      fees += fee + fxfee;
      legs.push({ asset, qty, entry: px, kind });
    }
    const pos = {
      sid: this._sid++, strategy: order.strategy, asset: order.asset, legs,
      opened: date, fees, funding: 0, stop: order.stop || null,
      meta: order.meta || {}, closed: null, pnl: null, reason: "",
    };
    this.positions.push(pos);
    return pos;
  }

  close(pos, closes, date, reason) {
    let pnl = -pos.fees + pos.funding;
    for (const leg of pos.legs) {
      const c = closes[leg.asset];
      const px = c * (1 + this.cfg.SLIPPAGE * (leg.qty > 0 ? -1 : 1));
      const fee = Math.abs(leg.qty) * px * this.feePct(leg.kind);
      const fxfee = this.fxFee(leg.asset, leg.qty * px);
      this.cash += leg.qty * px - fee - fxfee;
      pnl += leg.qty * (px - leg.entry) - fee - fxfee;
    }
    pos.closed = date;
    pos.reason = reason;
    pos.pnl = pnl;
    this.positions = this.positions.filter(p => p !== pos);
    this.closed.push(pos);
    return pos;
  }

  // Okamžitý zisk bez otevřené pozice (např. triangular cyklus uzavřený tentýž den)
  bookInstant(strategy, asset, date, reason, pnl) {
    this.cash += pnl;
    this.closed.push({
      sid: this._sid++, strategy, asset, legs: [],
      opened: date, fees: 0, funding: 0, stop: null,
      meta: {}, closed: date, pnl, reason,
    });
  }

  mark(closes, date) {
    let val = 0;
    for (const p of this.positions) {
      for (const l of p.legs) val += l.qty * closes[l.asset];
    }
    this.equity = this.cash + val;
    if (this.equity > this.peak) {
      this.peak = this.equity;
      this.peakDate = date;
    }
    this.curve.push({ date, equity: this.equity });
    return this.equity;
  }

  accrueFunding(pos, rate, date) {
    let amt = 0;
    for (const leg of pos.legs) {
      if (leg.kind === "perp") {
        amt += (leg.qty < 0 ? 1 : -1) * Math.abs(leg.qty) * leg.entry * rate * 3;
      }
    }
    pos.funding += amt;
    this.cash += amt;
    return amt;
  }
}

module.exports = Portfolio;
