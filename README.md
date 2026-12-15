# Trading bot — historická simulace (walk-forward)

Bot obchoduje virtuálně na denních datech 2020-01-01 → dnes (walk-forward, bez lookaheadu).
Kombinuje trendové strategie, arbitráž a hedgované metody; v medvědích režimech umí
i shortovat akcie/ETF a krypto.

## Obchodované trhy

Poctivá historická univerza (bez survivorship biasu, tj. bez zpětného výběru dnešních vítězů):

- **Krypto (Binance/Bybit):** top-10 podle tržní kapitalizace k 2019-12-31
  (BTC, ETH, XRP, BCH, LTC, EOS, BNB, XTZ, TRX, XLM; Tether vyřazen — stablecoin;
  BSV vyřazen — delisting z Binance v dubnu 2019; SOL vyřazen — v prosinci 2019 ještě neexistoval)
  + kvartální futures BTC a funding rates
- **US akcie:** historické složení S&P 500 k 2020-01-01 (505 titulů vč. později delistovaných
  SIVB, FRC, TWTR, ATVI…) + 14 US-listed ETF
- **Evropa/Asie:** aktuální složky 13 indexů z Wikipedie — DAX 40, CAC 40, AEX 25, FTSE 100,
  SMI 20, IBEX 35, FTSE MIB 40, OMXC 25, Nikkei 225, Hang Seng, KOSPI 200, Nifty 50,
  S&P/ASX 50 + Tchaj-wan (2330.TW, 2317.TW, 2454.TW) — celkem ~1450 akcií
  (zdroj v `foreign.js`; známý limit: aktuální složení, nikoliv historické)

Zahraniční tituly se stahují z Yahoo Finance (tickery jako `ASML.AS`, `7203.T`, `0700.HK`)
a **přepočítávají se na USD** denními FX kurzy z Yahoo (10 měnových párů, ffill chybějících dní)
s FX poplatkem 0,2 % za konverzi (otevření + zavření).

## Rychlý start

```bash
node simulate.js   # stáhne data (cache v data/) a spustí simulaci, výsledky do output/
node analyze.js    # kvartální rozbor posledního běhu (výnos, DD, obchody, kill switche)
```

Data se stahují z veřejných API (Binance, Bybit, CoinGecko, Yahoo, Stooq) bez API klíčů
a cachují se do `data/*.json` — opakovaný běh je rychlý.

## Architektura

| Soubor | Účel |
|---|---|
| `simulate.js` | Vstupní bod: stažení dat, kvartální futures kontrakty, spuštění simulace (varianty přes env `OVERRIDES`) |
| `variants.js` | Spustí izolované varianty s dříve vyřazenými strategiemi a archivuje je |
| `compare.js` | Side-by-side srovnání běhů (headline, roky, stresové testy, atribuce, kritéria) |
| `engine.js` | Denní smyčka: data → strategie → risk → virtuální exekuce → účetnictví; report + CSV |
| `strategies.js` | Všechny strategie (třídy s metodou `orders(d, i, pf)` vracející signály) |
| `indicators.js` | Indikátory bez lookaheadu (EMA, ADX, RSI, ADF, Donchian, Bollinger…) |
| `portfolio.js` | Virtuální účetnictví: pozice (long i short), poplatky, funding, equity křivka |
| `data.js` | Stahování a cache dat (spot, futures, funding, křížové páry, Fear & Greed) |
| `config.js` | Veškeré parametry (alokace, filtry, risk limity) — jediné místo k ladění |
| `analyze.js` | Kvartální analýza, stresové testy 2022/2026, atribuce zisku, verdikt — z `output/*.csv` |

### Denní smyčka (engine.js)

1. Mark-to-market pozic → záznam equity křivky
2. **Bear brána** — globální režim pro shorty (SPY/BTC pod EMA200, viz `BEAR_*`)
3. **Kill switch** — pokles −10 % od maxima → zavřít vše, 30denní pauza, reset maxima
4. Stop-lossy (pro long pod stopem, pro short nad stopem)
5. Signály strategií: nejdřív uzavření pozic a instantní zisky (triangular)
6. **Denní loss limit** (−1,5 %) → zákaz nových vstupů
7. Nové vstupy s hlídáním hotovosti
8. Funding pro carry pozice → závěrečný mark

## Strategie

| Strategie | Stav | Logika | Poznámka z backtestů |
|---|---|---|---|
| Momentum rotace | ✅ | Měsíčně long top-3 aktiv dle 90denního výnosu (jen > 0) z globálního univerza (krypto + US/EU/Asie + ETF) | Nejsilnější metoda (+44k za 2020–26 v long-only běhu) |
| Donchian breakout | ✅ | Long nad 55d high, short pod 55d low v klesajícím trendu + bear brána | Druhý tahoun; shorty fungují hlavně v bear režimech |
| EMA cross (50/200) | ✅ | Golden/death cross s ADX filtrem; jen long (krypto + US/EU/Asie + ETF) | Efektivní, málo obchodů |
| Funding carry | ✅ | Long spot + short perp při kladném fundingu | Stabilní drobný příjem |
| Basis (futures) | ✅ | Long spot + short kvartální futures při bázi > 5 % p.a. | Malý, spolehlivý |
| Squeeze | ✅ | Stlačená Bollinger pásma + momentum; long i short (brána) | Long strana zisková, short strana opatrně |
| Triangular | ✅ | Skener cyklů A→B→C→A na denních closech | ~0 zisku na denních datech (bez intraday dat) |
| RiskShock | ✅ | SPY −5 %/5 dní → zavřít krypto longy + 10denní zákaz vstupů; catch-up BTC long po šoku | Obrana proti krizím, zapojeno od V9 |
| Pairs trading | ❌ | Kointegrované páry, z-score vstup | **Vypnuto:** ztrácí ve všech bězích (−7k) |
| RSI reversion | ❌ | RSI < 30 nad EMA200 | **Vypnuto:** 12–15 obchodů za 7 let, zanedbatelné |
| EMA/Donchian/Momentum short | ❌ | Death cross / breakdown shorty | **Vypnuto:** whipsawy v bear rallyích, netto ztráty |

## Shortování (poučení z experimentů)

Krátké pozice povoleny **jen** při splnění všech podmínek:
1. **Bear brána** (`BEAR_GATE`): alespoň jedno z `BEAR_ASSETS` (SPY, BTC/USDT) pod svým EMA200
2. Cena aktiva pod svým EMA200
3. EMA200 aktiva klesá (`SHORT_TREND_DAYS`)
4. Signál: Donchian breakdown pod 55d low, nebo squeeze breakdown
5. Stop-loss +10 % nad vstupem, alokace menší než u longů

Historie experimentů se shorty (co fungovalo a co ne) je v `docs/EXPERIMENTY.md`.

## Risk management

- **Kill switch:** pokles equity −10 % od maxima → zavřít vše, 30denní pauza (`MAX_DRAWDOWN`, `KILL_PAUSE_DAYS`)
- **Denní loss limit:** denní pokles −1,5 % → zákaz nových vstupů (`DAILY_LOSS_LIMIT`)
- **Stopy:** každá pozice má stop-loss (long pod vstupem, short nad vstupem)
- **Náklady:** poplatky spot 0,1 % / perp 0,05 % + slippage 0,05 % (`FEE_*`, `SLIPPAGE`)
  + FX poplatek 0,2 % za konverzi měny u zahraničních akcií (`FX_FEE_PCT`)

## Poslední výsledky (V9 — poctivý běh)

Simulace 2020-01-01 → 2026-12-14, start 30 000 USDT, poctivá historická univerza
(krypto top-10 k 2019, S&P 500 k 2020, členové 13 indexů, FX přepočet + poplatek, RiskShock):

- **Konečná equity: 46 808 USDT (+56,0 %, anualizovaně 6,6 %)**
- Sharpe 0,44, max drawdown −46,4 %, 7044 obchodů, 17 kill switchů
- Ročně: 2020 +64,2 % · 2021 −1,6 % · 2022 −16,8 % · 2023 +8,0 % · 2024 +24,7 % · 2025 +5,5 % · 2026 −18,3 %

**Poctivý verdikt (stresové testy, `node compare.js`):**
- 2022/2026: bot −16,8 % / −18,0 % vs koš BTC/SPY/NVDA/QQQ −63,5 % / −48,4 % — krize zmírňuje, ale sám ztrácí
- Max DD v krizích: bot −30,7 % vs koš −65,9 %
- Atribuce: 7,6 % zisku z funding/arbitráže, 92,4 % ze směrových sázek
- Srovnání s V7 (+509,6 %): rozdíl je právě survivorship bias — V7 profitoval ze SOL (+72,8k)
  a NVDA (+23,5k), titulů vybraných se znalostí budoucnosti. V9 je poctivý obrázek:
  metoda funguje jako zmírňovač krizí (DD −31 % vs −66 % u buy-and-hold), ale není to
  automat na peníze a tři kritéria „vyplatí se použít“ zatím nesplňuje.

Srovnání všech experimentálních běhů: `docs/EXPERIMENTY.md`.

## Výstupy

- `output/equity.csv` — denní equity křivka
- `output/trades.csv` — uzavřené obchody (`dir` = long/short/hedge/instant)
- `output/run_log.txt` — konzolový report posledního běhu
- `output_v1/` — archiv původního long-only běhu (baseline pro srovnání)
- `docs/EXPERIMENTY.md` — srovnání všech experimentálních běhů

## Známé limity

- Denní svíčky: triangular a shorty nemají intraday granularitu
- Shorty na akcie nemodelují borrow fee
- FX kurzy jsou denní close (ne model intradenního spreadu/skluzu při konverzi)
- Zahraniční indexy: aktuální složení (Wikipedie 2026), nikoliv historické k 2020 —
  residuální survivorship bias pro zahraniční akcie (S&P 500 a krypto jsou historicky poctivé)
- Pairs trading (vypnutý) potřebuje jiný přístup (např. kratší okna, half-life filtr)
- Fear & Greed a Sezónnost jsou zapojené za vlajkami (`FG_ENABLED`, `SEAS_ENABLED`) —
  testují se ve variantách běhů (`node variants.js`)
