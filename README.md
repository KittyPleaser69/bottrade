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

## Tři vytknuté chyby a jak jsou opraveny

Původní backtest (+509,6 % za 7 let) trpěl třemi chybami. Tady je každá z nich, její
oprava a důkaz z opraveného běhu V9:

### 1. Survivorship / Look-Ahead Bias ve watchlistu
**Chyba:** v lednu 2020 nikdo nevěděl, že NVDA, Novo Nordisk a SOL budou vítězové dekády.
Backtest je vybral se znalostí výsledků 2020–2026 — proto +509 %.

**Oprava:** univerzum tvoří jen to, co bylo známé na přelomu 2019/2020:
- krypto = top-10 podle market capu k 31. 12. 2019 (archiv CoinMarketCap; SOL neexistoval,
  BSV delistovaný z Binance, Tether je stablecoin),
- US akcie = historické složení S&P 500 k 2020-01-01 vč. později krachujících (SIVB, FRC…),
- zahraničí = členové 13 indexů (zbytkový limit: aktuální složení, viz Známé limity).

**Důkaz:** V9 dává **+56,0 %** místo +509,6 %. Ve V7 vydělal samotný SOL +72,8k USDT —
v poctivém univerzu V9 vůbec není.

### 2. Cross-Market exekuce a měnový drag
**Chyba:** akcie v Tokiu/Tchaj-wanu/Soulu/Curychu se obchodovaly v lokálních měnách bez
přepočtu — JPY, TWD, KRW, CHF, EUR, GBP, DKK, HKD, INR, AUD se ignorovaly a FX náklady
(rozsahy, konverze, více brokerů) se nemodelovaly.

**Oprava:** všechny zahraniční série se přepočítávají na USD denními FX kurzy z Yahoo
(10 párů, ffill chybějících dní) a za každou konverzi se platí **FX poplatek 0,2 %**
při otevření i zavření pozice (`FX_FEE_PCT`, `portfolio.js`). Zbývající limity:
denní close kurzy (ne intradenní spread) a borrow fee u shortů akcií se nemodelují.

**Důkaz:** V9 běží s FX přepočtem + poplatkem pro ~930 zahraničních aktiv (log: „FX konverze: 930").

### 3. Stresové testy 2022 a 2026
**Chyba:** headline číslo ignorovalo chování v krizích. Bot, který jede dolů s trhem,
je jen leveraged beta.

**Oprava:** `analyze.js` a `compare.js` měří přímo v oknech 2022 (bear) a 2026 (bear Q4):
výnos bota vs equal-weight koš BTC/SPY/NVDA/QQQ, max DD uvnitř okna a atribuci zisku
(funding/arbitráž vs směrové sázky). Navíc je zapojená RiskShock obrana
(SPY −5 %/5 dní → zavřít krypto longy + 10denní zákaz vstupů).

**Výsledky V9 (poctivý běh):**

| Kritérium | Bot V9 | Koš BTC/SPY/NVDA/QQQ | Splněno? |
|---|---|---|---|
| 2022 | −16,8 % | −63,5 % | ne (limit: zůstat ~na nule) |
| 2026 | −18,0 % | −48,4 % | ne |
| Max DD v krizích | −30,7 % | −65,9 % | ne (limit 20 %) |
| Podíl arbitráže/fundingu | 7,6 % (V7: 1,9 %) | — | ne (limit 50 %) |

Bot krize výrazně zmírňuje (DD −31 % vs −66 % u buy-and-hold), ale **není to automat na
peníze** — všechny tři kritéria zatím nesplňuje. To je poctivý závěr; srovnání všech běhů
a variant: `docs/EXPERIMENTY.md`.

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
3. **Kill switch** — pokles o vol-scaled práh (úměrný realizované volatilitě) → zavřít vše,
   30denní pauza, reset maxima (V11; dříve pevné −10 %)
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

- **Kill switch (V11):** pokles o práh úměrný realizované volatilitě (`KILL_VOL_MULT`, `KILL_DD_MIN/MAX`) → zavřít vše, 30denní pauza; vol-scaled škálování pozic (`TARGET_VOL`, `RISK_SCALAR_MIN/MAX`) nahradilo pevné `MAX_DRAWDOWN`
- **Denní loss limit:** denní pokles −1,5 % → zákaz nových vstupů (`DAILY_LOSS_LIMIT`)
- **Stopy:** každá pozice má stop-loss (long pod vstupem, short nad vstupem)
- **Náklady:** poplatky spot 0,1 % / perp 0,05 % + slippage 0,05 % (`FEE_*`, `SLIPPAGE`)
  + FX poplatek 0,2 % za konverzi měny u zahraničních akcií (`FX_FEE_PCT`)

## Poslední výsledky (V9/V10/V11 — poctivé běhy)

Simulace 2020-01-01 → 2026-12-14, start 30 000 USDT, poctivá historická univerza
(krypto top-10 k 2019, S&P 500 k 2020, členové 13 indexů, FX přepočet + poplatek, RiskShock):

| Běh | Equity | Výnos | Sharpe | Max DD | Kill |
|---|---|---|---|---|---|
| V9 (baseline) | 46 808 | +56,0 % | 0,44 | −46,4 % | 17 |
| V9+shorty | 55 596 | +85,3 % | 0,55 | −41,6 % | 15 |
| V9+fg+seas | 56 245 | +87,5 % | 0,56 | −43,5 % | 17 |
| V10 (všechny metody) | 61 167 | +103,9 % | 0,61 | −40,6 % | 15 |
| **V11 (vol-scaled risk)** | **94 494** | **+215,0 %** | **0,81** | −51,8 % | 8 |

### V11 — co je nového a co z něj plyne

V11 = V10 + **vol-scaled risk management**: škálování pozic podle realizované volatility
(`TARGET_VOL 0.25`, `RISK_SCALAR 0.25–1.5`), **vol-scaled kill switch** (práh úměrný
realizované volatilitě místo pevného `MAX_DRAWDOWN`) a **trendový filtr momentum longů**
(long jen nad vlastní EMA200). Cíl: nadčasovost bez pevných prahů laděných na 2020–2026.

V11 ročně: 2020 +85,4 % · 2021 +19,7 % · 2022 −25,1 % · 2023 +18,0 % · 2024 +14,2 % · 2025 +9,6 % · 2026 +28,4 %

PnL strategií: momentum +24,3k · EMA +22,1k · breakout +21,9k · carry +1,5k · basis +0,8k · squeeze −5,7k

**Poprvé nad trhem:** +215,0 % > SPY +116,0 % a QQQ +195,8 % (srovnání v `docs/BENCHMARK.md`).

**Ale poctivě — žádná statisticky průkazná alfa:**
1. Výkon je z velké části **krypto beta × páka** (RISK_SCALAR až 1,5×): pasivní 50/50
   SPY/BTC by za stejné okno dal +323 % — bot tak zaostává i za tupým držením vlastních aktiv.
2. Sharpe 0,81 vs trh 0,65/0,75 — rozdíl při 7letém okně **není průkazný** (SE ≈ 0,32).
3. Drawdown −51,8 % je **hlubší** než oba indexy (−34/−36 %); skok V10→V11 jde z velké části
   na vrub páky (DD se škáloval skoro proporcionálně: −40,6 % → −51,8 %).
4. ~70 delistovaných akcií v datech chybí → akciové strategie jsou v backtestu nadhodnocené.

Jediný obhajitelný skill V11 je **řízení ocasu**, ne výnos: 2022 −25 % (BTC −64 %),
2026 +28 % (BTC −48 %). V9→V10→V11 = tři verze laděné na stejném okně 2020–2026 —
skutečný test by byl walk-forward (trénink 2020–2023, slepý běh 2024–2026).

**Verdikt V10 (stresové testy, `node compare.js`):**
- 2022/2026 (V10): bot −20,9 % / −3,7 % vs koš BTC/SPY/NVDA/QQQ −63,5 % / −48,4 % — krize výrazně zmírňuje, 2026 skoro na nule, 2022 stále ztrátový
- Max DD v krizích (V10): −25,4 % vs koš −65,9 %
- Atribuce: jen 5–8 % zisku z funding/arbitráže — zbytek směrové sázky, opakovatelnost nezaručena
- Srovnání s V7 (+509,6 %): rozdíl je právě survivorship bias — V7 profitoval ze SOL (+72,8k)
  a NVDA (+23,5k), titulů vybraných se znalostí budoucnosti. Poctivý bot funguje jako
  zmírňovač krizí, ale není to automat na peníze — tři kritéria „vyplatí se použít“
  zatím nesplňuje (detaily v `docs/EXPERIMENTY.md`).

Srovnání všech experimentálních běhů: `docs/EXPERIMENTY.md`.
Rozbor ročních výsledků V11 (příčiny propadů + návrhy na zlepšení): `docs/V11_ROCNI_ROZBOR.md`.

## Výstupy

- `output/equity.csv` — denní equity křivka
- `output/trades.csv` — uzavřené obchody (`dir` = long/short/hedge/instant)
- `output/run_log.txt` — konzolový report posledního běhu
- `output_v1/` — archiv původního long-only běhu (baseline pro srovnání)
- `output_v11/` — archiv běhu V11 (equity.csv, trades.csv, run_log.txt)
- `docs/EXPERIMENTY.md` — srovnání všech experimentálních běhů
- `docs/BENCHMARK.md` — srovnání V10/V11 s trhem (SPY/QQQ/NVDA/BTC buy-and-hold) + audit alfa a návrh změn
- `docs/V11_ROCNI_ROZBOR.md` — roční rozbor V11: příčiny propadů (drawdowny, PnL po strategiích) a návrhy na zlepšení
- `docs/METODIKA.md` — metodika: na čem a jak simulace běží, datový model, příkazy, jak pokračovat (handoff)

## Známé limity

- Denní svíčky: triangular a shorty nemají intraday granularitu
- Shorty na akcie nemodelují borrow fee
- FX kurzy jsou denní close (ne model intradenního spreadu/skluzu při konverzi)
- Zahraniční indexy: aktuální složení (Wikipedie 2026), nikoliv historické k 2020 —
  residuální survivorship bias pro zahraniční akcie (S&P 500 a krypto jsou historicky poctivé)
- Pairs trading (vypnutý) potřebuje jiný přístup (např. kratší okna, half-life filtr)
- Fear & Greed a Sezónnost jsou zapojené za vlajkami (`FG_ENABLED`, `SEAS_ENABLED`) —
  testují se ve variantách běhů (`node variants.js`)
