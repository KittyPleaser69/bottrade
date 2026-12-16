# AGENTS.md — project map for AI agents

Plain Node.js (CommonJS, no package.json, no dependencies) historical backtest of a trading bot.
Single source of truth for documentation is `README.md` — read it before making changes.

## What this project is

Walk-forward simulation on daily data 2020-01-01 → 2026-12-15, virtual capital 30 000 USDT.
Trend strategies + carry/basis arbitrage + hedged shorts. All params live in `config.js`.

## File map

- `simulate.js` — entry point: download data, build futures, FX-convert, run + report.
- `config.js` — **all parameters** (universe, allocations, risk limits, strategy flags). The only place to tune.
- `engine.js` — daily loop + accounting + report (mark-to-market → bear gate → kill switch → stops → signals → daily loss limit → entries → funding).
- `strategies.js` — strategy classes, each with `orders(d, i, pf)` returning signals.
- `indicators.js` — lookahead-free indicators (EMA, ADX, RSI, ADF, Donchian, Bollinger).
- `portfolio.js` — virtual positions (long/short), fees, funding, equity curve.
- `data.js` — download + cache (spot, futures, funding, FX, cross pairs, Fear & Greed).
- `sp500.js` / `foreign.js` — static universe definitions (historical S&P 500 / 13 global indexes).
- `analyze.js` / `compare.js` / `variants.js` — post-run analysis, cross-run comparison, batch variants.
- `output_v*/` — archived finished runs (committed); `output/` and `data/` are gitignored.

## Commands

- `node simulate.js` — full run (downloads data on first run).
- `node analyze.js [dir]` — quarterly breakdown of a run.
- `node compare.js [dirs...]` — side-by-side run comparison.
- `node variants.js` — batch variants via `OVERRIDES`.
- `OVERRIDES='{"KEY":val}' node simulate.js` — run a variant without editing config.

## Rules for working in this repo

- **Do NOT read or search inside `data/` or `output*/`.** They contain 1400+ raw OHLCV JSON
  files and generated CSVs — huge token waste, never needed for code changes. Grep/Glob only
  the `.js` files and `README.md`.
- Every parameter change is curve-fitting to 2020–2026. Justify by mechanism or walk-forward
  validation (train 2020–2023, blind 2024–2026), not by "it looked better".
- Add a new variant by: edit `config.js` → run with `OVERRIDES` → archive to `output_vXY/` →
  add a row to the runs table in `README.md` → compare with `node compare.js`.
- Keep `README.md` as the single doc source; don't reintroduce a `docs/` folder.
