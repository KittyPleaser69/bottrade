# Trading bot — historická simulace (walk-forward)

Bot obchoduje virtuálně na denních datech 2020-01-01 → dnes (walk-forward, bez lookaheadu).
Kombinuje trendové strategie, arbitráž a hedgované metody; v medvědích režimech umí
i shortovat akcie/ETF a krypto.

Tento README je jediná dokumentace projektu — stačí pro to, aby kdokoli projekt spustil,
zopakoval běh, přidal variantu nebo pokračoval ve vývoji.

---

## Rychlý start

```bash
node simulate.js   # stáhne data (cache v data/) a spustí simulaci, výsledky do output/
node analyze.js    # kvartální rozbor posledního běhu (výnos, DD, obchody, kill switche)
```

Data se stahují z veřejných API (Binance, Bybit, CoinGecko, Yahoo, Stooq) bez API klíčů
a cachují se do `data/*.json` — opakovaný běh je rychlý.

### Předpoklady

- **Node.js** (vyvíjeno na v26.x; stačí jakákoli moderní verze s nativním `fetch`).
- **Žádné API klíče** — všechna data jsou z veřejných endpointů.
- **Internet** — první běh stahuje ~1400 souborů (cache ~200+ MB v `data/`, trvá desítky minut).
- `git` + `gh` (jen pro push na GitHub; samotný běh je nepotřebuje).

Projekt nemá `package.json` ani závislosti — čistý Node.js (CommonJS).

### Další příkazy

```bash
# Varianta bez editace configu:
OVERRIDES='{"PAIR_ENABLED":true}' node simulate.js

# Kvartální rozbor konkrétního běhu:
node analyze.js [adresář]          # výchozí "output"

# Side-by-side srovnání běhů:
node compare.js [dir1 dir2 ...]    # výchozí output_v7 output_v8 output_v9

# Dávkové varianty (pairs/rsi/shorts/fgseas) + archivace do output_v9<name>/:
node variants.js
```

---

## Architektura

| Soubor | Účel |
|---|---|
| `simulate.js` | Vstupní bod: stažení dat, kvartální futures kontrakty, FX přepočet, spuštění `run()` + `report()` |
| `config.js` | **Jediné místo parametrů** (univerzum, alokace, risk limity, vlajky strategií) |
| `engine.js` | Denní smyčka walk-forward + virtuální účetnictví + report |
| `strategies.js` | Všechny strategie (třídy s metodou `orders(d, i, pf)` vracející signály) |
| `indicators.js` | Indikátory bez lookaheadu (EMA, ADX, RSI, ADF, Donchian, Bollinger) |
| `portfolio.js` | Virtuální pozice (long i short), poplatky, funding, equity křivka |
| `data.js` | Stahování + cache dat (spot, futures, funding, FX, křížové páry, Fear & Greed) |
| `sp500.js` | Historické složení S&P 500 k 2020-01-01 (vč. později delistovaných) |
| `foreign.js` | Zahraniční tituly 13 indexů (DAX, CAC, FTSE 100, Nikkei, KOSPI…) + FX mapa |
| `analyze.js` | Kvartální analýza, stresové testy 2022/2026, atribuce zisku, verdikt — z `output/*.csv` |
| `compare.js` | Side-by-side srovnání více běhů |
| `variants.js` | Dávkové spuštění variant (přes `OVERRIDES`) a archivace |
| `data/` | Cache stažených dat (gitignorován, znovu se stáhne) |
| `output/` | Výstup posledního běhu (gitignorován) |
| `output_v*/` | Archivy hotových běhů (commitují se) |

---

## Obchodované trhy (univerzum)

Poctivá historická univerza (bez survivorship biasu, tj. bez zpětného výběru dnešních vítězů):

- **Krypto (Binance/Bybit):** top-10 podle tržní kapitalizace k 2019-12-31 (archiv CoinMarketCap):
  BTC, ETH, XRP, BCH, LTC, EOS, BNB, XTZ, TRX, XLM. Tether vyřazen (stablecoin),
  BSV vyřazen (delisting z Binance v dubnu 2019), SOL vyřazen (v prosinci 2019 neexistoval),
  ADA byla až #13. + kvartální futures BTC a funding rates.
- **US akcie:** historické složení S&P 500 k 2020-01-01 (505 titulů vč. později delistovaných
  SIVB, FRC, TWTR, ATVI, XLNX…) + SPY/QQQ (benchmark) + 14 US-listed ETF.
- **Evropa/Asie:** členové 13 indexů z Wikipedie — DAX 40, CAC 40, AEX 25, FTSE 100, SMI 20,
  IBEX 35, FTSE MIB 40, OMXC 25, Nikkei 225, Hang Seng, KOSPI 200, Nifty 50, S&P/ASX 50
  + Tchaj-wan (2330.TW, 2317.TW, 2454.TW) — celkem ~1450 akcií (zdroj `foreign.js`).
  **Známý limit:** aktuální složení indexů (2026), nikoliv historické k 2020 — residuální
  survivorship bias pro zahraniční akcie (S&P 500 a krypto jsou historicky poctivé).

Zahraniční tituly se stahují z Yahoo Finance (tickery jako `ASML.AS`, `7203.T`, `0700.HK`)
a **přepočítávají se na USD** denními FX kurzy z Yahoo (10 měnových párů, ffill chybějících dní)
s FX poplatkem 0,2 % za konverzi (otevření + zavření).

---

## Datový model

### Zdroje dat a cache

| Data | Zdroj | Cache soubor | Formát |
|---|---|---|---|
| Krypto spot OHLCV (denní) | Binance `/api/v3/klines` (fallback `data-api.binance.vision`, pak CoinGecko) | `data/klines_<SYM>.json` | `[{date,o,h,l,c,v}]` |
| Kvartální BTC futures OHLCV | Binance fapi `/fapi/v1/klines`, symbol `BTCUSDT_YYMMDD` | `data/klines_BTCUSDT_YYMMDD.json` | `[{date,o,h,l,c,v}]` |
| Funding rates BTC | Binance fapi `/fapi/v1/fundingRate`, agregováno po dnech (průměr) | `data/funding_BTCUSDT.json` | `[{date,rate}]` |
| Křížové páry (triangular) | Binance `/api/v3/klines`, symboly jako `ETHBTC` | `data/klines_ETH_BTC.json` | `[{date,o,h,l,c,v}]` |
| Akcie / ETF (split-adjusted) | Yahoo `/v8/finance/chart/` (fallback Stooq pro US tickery) | `data/klines_<TICKER>.json` | `[{date,o,h,l,c,v}]` |
| FX kurzy (denní close) | Yahoo (páry `EURUSD=X` apod.) | `data/fx_<PAIR>.json` | `[{date,o,h,l,c,v}]` |
| Fear & Greed | alternative.me `/fng/` | `data/feargreed.json` | `[{date,value}]` |

### Cache logika (důležité pro reprodukovatelnost)

`data.js` má tři pravidla platnosti cache, opravená v průběhu vývoje (původně příliš přísná
pravidla způsobovala zbytečné opakované stahování a vyhazovala IPO/spin-offy):

1. **Akcie/ETF** (`getStockPrices`): cache platná, jen když `poslední datum >= END − 3 dny`.
   **Nevyžaduje se** `první datum <= START` — IPO/spin-offy (DTG.DE, ENR.DE) mají data
   legitimně až od vstupu na burzu.
2. **FX** (`getFx`): tolerance 3 dny na konci + `startMax` na začátku.
3. **Futures** (`getFutures`): cache platná, když je **neprázdná** (kontrakt končí expirací
   před END a jeho historie se nemění). Pozor: kontrakty 2020 už Binance fapi nevrací
   (HTTP 400) — basis strategie proto nemá data pro rok 2020.
4. **Krypto/páry** (`cacheLoad`): nevyžaduje se první datum (nové páry začínají později).

Síťové požadavky mají retry/backoff a pauzy (šetrnost k veřejným API; Yahoo rate limituje
na 403/429). Tituly, které se nepodaří stáhnout, se vynechají s logem `nedostupne — vynechano`
(~70 delistovaných akcií v datech chybí — akciové strategie jsou proto mírně nadhodnocené).

### FX přepočet zahraničních akcií na USD

V `simulate.js`: každé zahraniční aktivum (podle přípony tickeru, viz `FX_MAP` v `config.js`)
se přepočte denními close kurzy na USD (ffill chybějících dní). Za každou konverzi se platí
**FX poplatek 0,2 %** (`FX_FEE_PCT`) při otevření i zavření. Kurzy jsou denní close (ne
intradenní spread). Borrow fee u shortů akcií se nemodeluje.

---

## Metodika simulace (walk-forward, bez lookaheadu)

- **Období:** data od `DATA_START 2019-01-01` (warmup pro indikátory), obchodování
  `TRADE_START 2020-01-01` → `END 2026-12-15` (exkluzivně). Startovní kapitál 30 000 USDT.

### Denní smyčka (`engine.js`)

Vidí vždy jen data do daného dne `i`:

1. Mark-to-market pozic → záznam equity křivky
2. **Bear brána** — globální režim pro shorty (SPY/BTC pod EMA200, viz `BEAR_*`)
3. **Kill switch** — pokles o vol-scaled práh (úměrný realizované volatilitě) → zavřít vše,
   30denní pauza, reset maxima (V11; dříve pevné −10 %)
4. Stop-lossy (pro long pod stopem, pro short nad stopem)
5. Signály strategií: nejdřív uzavření pozic a instantní zisky (triangular)
6. **Denní loss limit** (−1,5 %) → zákaz nových vstupů
7. Nové vstupy s hlídáním hotovosti
8. Funding pro carry pozice → závěrečný mark

### Náklady

Poplatky spot 0,1 % / perp 0,05 % + slippage 0,05 % (`FEE_*`, `SLIPPAGE`)
+ FX poplatek 0,2 % za konverzi měny u zahraničních akcií (`FX_FEE_PCT`).
Shorty na akcie nemodelují borrow fee.

### Pravidla férovosti (proti lookaheadu)

- Univerzum je historické (top-10 krypto 2019, S&P 500 k 2020), ne zpětně vybraní vítězové.
- Indikátory v `indicators.js` počítají jen z uzavřených dní do indexu `i` (žádný shift dopředu).
- Strategie generují signál z dat dne `i`, exekuce se účtuje až na close dne `i` (resp. další den).
- FX, funding a benchmarky používají stejné datové okno jako simulace.

---

## Strategie

| Strategie | Stav | Logika | Poznámka z backtestů |
|---|---|---|---|
| Momentum rotace | ✅ | Měsíčně long top-3 aktiv dle 90denního výnosu (jen > 0) z globálního univerza | Nejsilnější metoda, ale i 18/20 největších ztrát (whipsaw) |
| Donchian breakout | ✅ | Long nad 55d high, short pod 55d low v klesajícím trendu + bear brána | Druhý tahoun; shorty fungují hlavně v bear režimech |
| EMA cross (50/200) | ✅ | Golden/death cross s ADX filtrem; jen long | Efektivní, málo obchodů |
| Funding carry | ✅ | Long spot + short perp při kladném fundingu | Stabilní drobný příjem |
| Basis (futures) | ✅ | Long spot + short kvartální futures při bázi > 5 % p.a. | Malý, spolehlivý |
| Squeeze | ✅ | Stlačená Bollinger pásma + momentum; long i short (brána) | Long zisková, short opatrně; celkem −5,7k ve V11 |
| Triangular | ✅ | Skener cyklů A→B→C→A na denních closech | ~0 zisku na denních datech |
| RiskShock | ✅ | SPY −5 %/5 dní → zavřít krypto longy + 10denní zákaz vstupů; catch-up BTC long | Obrana proti krizím, od V9 |
| Pairs trading | ❌ | Kointegrované páry, z-score vstup | **Vypnuto:** ztrácí ve všech bězích (−7k) |
| RSI reversion | ❌ | RSI < 30 nad EMA200 | **Vypnuto:** 12–15 obchodů za 7 let, zanedbatelné |
| EMA/Donchian/Momentum short | ❌ | Death cross / breakdown shorty | **Vypnuto:** whipsawy v bear rallyích, netto ztráty |

Fear & Greed a Sezónnost jsou zapojené za vlajkami (`FG_ENABLED`, `SEAS_ENABLED`) —
testují se ve variantách běhů (`node variants.js`).

## Shortování

Krátké pozice povoleny **jen** při splnění všech podmínek:

1. **Bear brána** (`BEAR_GATE`): alespoň jedno z `BEAR_ASSETS` (SPY, BTC/USDT) pod svým EMA200
2. Cena aktiva pod svým EMA200
3. EMA200 aktiva klesá (`SHORT_TREND_DAYS`)
4. Signál: Donchian breakdown pod 55d low, nebo squeeze breakdown
5. Stop-loss +10 % nad vstupem, alokace menší než u longů

Poučení z experimentů: shorty samy o sobě netto ztrácí (whipsawují v bear-market ralliech),
ale jako hedge zlepšují celek (A/B test V5 > V6).

---

## Risk management

- **Kill switch (V11):** pokles o práh úměrný realizované volatilitě (`KILL_VOL_MULT`,
  `KILL_DD_MIN/MAX` 0,15/0,35) → zavřít vše, 30denní pauza; vol-scaled škálování pozic
  (`TARGET_VOL` 0,25, `RISK_SCALAR` 0,25–1,5) nahradilo pevné `MAX_DRAWDOWN` −10 %.
- **Denní loss limit:** denní pokles −1,5 % → zákaz nových vstupů (`DAILY_LOSS_LIMIT`).
- **Stopy:** každá pozice má stop-loss (long pod vstupem, short nad vstupem).
- **Náklady:** viz Metodika → Náklady.

---

## Tři opravené chyby (proč ne +509 %)

Původní backtest trpěl třemi chybami. Tady je každá z nich, oprava a důkaz:

### 1. Survivorship / Look-Ahead Bias ve watchlistu

**Chyba:** v lednu 2020 nikdo nevěděl, že NVDA, Novo Nordisk a SOL budou vítězové dekády.
Backtest je vybral se znalostí výsledků 2020–2026 — proto +509 %.

**Oprava:** univerzum tvoří jen to, co bylo známé na přelomu 2019/2020 (viz výše Obchodované trhy).

**Důkaz:** V9 dává **+56,0 %** místo +509,6 %. Ve V7 vydělal samotný SOL +72,8k USDT —
v poctivém univerzu V9 vůbec není. Survivorship bias měl hodnotu ~9×.

### 2. Cross-Market exekuce a měnový drag

**Chyba:** akcie v Tokiu/Tchaj-wanu/Soulu/Curychu se obchodovaly v lokálních měnách bez
přepočtu — JPY, TWD, KRW, CHF, EUR, GBP, DKK, HKD, INR, AUD se ignorovaly.

**Oprava:** všechny zahraniční série se přepočítávají na USD denními FX kurzy + FX poplatek 0,2 %.

**Důkaz:** V9 běží s FX přepočtem + poplatkem pro ~930 zahraničních aktiv.

### 3. Stresové testy 2022 a 2026

**Chyba:** headline číslo ignorovalo chování v krizích. Bot, který jede dolů s trhem, je jen
leveraged beta.

**Oprava:** `analyze.js` a `compare.js` měří přímo v oknech 2022 (bear) a 2026 (bear Q4):
výnos bota vs equal-weight koš BTC/SPY/NVDA/QQQ, max DD uvnitř okna a atribuci zisku.
Navíc je zapojená RiskShock obrana.

---

## Výsledky

### Historie běhů (vše 2020-01-01 → 2026-12-14, start 30 000 USDT)

| Běh | Nastavení | Equity | Výnos | Sharpe | Max DD | Kill | Obchody |
|---|---|---|---|---|---|---|---|
| V1 | long-only (původní bot) | 119 689 | +299,0 % | 1,02 | −30,9 % | 12 | 480 |
| V2 | shorty všude, bez filtrů | 57 690 | +92,3 % | 0,53 | −32,3 % | 17 | 801 |
| V3 | shorty s filtrem cena < EMA200 | ~77 900 | +159,8 % | 0,72 | −32,3 % | 16 | 725 |
| V4 | shorty jen Donchian+Squeeze, klesající EMA200 | 103 880 | +246,3 % | 0,90 | −32,4 % | 15 | 653 |
| V5 | V4 + bear brána, bez pairs/RSI | 106 086 | +253,6 % | 0,91 | −34,4 % | 16 | 519 |
| V6 | long-only bez pairs/RSI (shorty vypnuty) | 104 124 | +247,1 % | 0,90 | −34,0 % | 15 | 456 |
| **V7** | V5 + globální univerzum (EU/Asie titáni + ETF) | **182 884** | **+509,6 %** | 1,21 | −33,9 % | 16 | 572 |
| V8 | V7 + 73 mega-caps (93 akcií), BO +4 aktiva | 120 954 | +303,2 % | 1,08 | −38,0 % | 15 | 633 |
| **V9** | poctivá univerza + FX + RiskShock | 46 808 | **+56,0 %** | 0,44 | −46,4 % | 17 | 7044 |
| V9+pairs | V9 + pairs trading | 51 443 | +71,5 % | 0,51 | −44,6 % | 16 | 7175 |
| V9+rsi | V9 + RSI reversion | 49 420 | +64,7 % | 0,49 | −46,5 % | 17 | 7063 |
| V9+shorty | V9 + EMA/MOM shorty | 55 596 | +85,3 % | 0,55 | −41,6 % | 15 | 12 323 |
| V9+fg+seas | V9 + Fear & Greed + sezónnost | 56 245 | +87,5 % | 0,56 | −43,5 % | 17 | 7173 |
| **V10** | V9 + všechny vyřazené metody najednou | 61 167 | **+103,9 %** | 0,61 | −40,6 % | 15 | 12 563 |
| **V11** | V10 + vol-scaled risk management | **94 494** | **+215,0 %** | **0,81** | −51,8 % | 8 | 6643 |

Archivy equity křivek: `output_v1/` (V1), `output_v5/` (V5), `output_v7/` (V7), `output_v11/` (V11) + varianty `output_v9*/`.

### Roční srovnání běhů

| Rok | V1 | V4 | V5 | V6 | V7 | V8 | V9 | V10 | V11 |
|---|---|---|---|---|---|---|---|---|---|
| 2020 | +58,6 % | +63,9 % | +63,6 % | +64,7 % | +66,0 % | +60,0 % | +64,2 % | +59,5 % | +85,4 % |
| 2021 | +44,5 % | +42,8 % | +50,1 % | +50,5 % | +120,6 % | +59,1 % | −1,6 % | −4,3 % | +19,7 % |
| 2022 (bear) | −18,2 % | −15,1 % | −18,8 % | −20,5 % | −20,8 % | −27,5 % | −16,8 % | −20,9 % | −25,1 % |
| 2023 | +73,6 % | +28,8 % | +42,8 % | +41,5 % | +56,7 % | +63,7 % | +8,0 % | +18,5 % | +18,0 % |
| 2024 | +9,5 % | +33,4 % | +21,3 % | +13,8 % | +12,1 % | −0,1 % | +24,7 % | +35,7 % | +14,2 % |
| 2025 | +15,6 % | +7,9 % | +8,6 % | +9,9 % | +19,1 % | +13,0 % | +5,5 % | +9,1 % | +9,6 % |
| 2026 (bear Q4) | −3,2 % | −6,0 % | −5,7 % | −0,5 % | +0,5 % | +18,2 % | −18,3 % | −3,7 % | +28,4 % |

### Srovnání s trhem (buy-and-hold, 2020-01-01 → 2026-12-14)

| Ukazatel | Celkem | p.a. | Max DD | Sharpe |
|---|---|---|---|---|
| **V11 bot** | **+215,0 %** | **17,9 %** | **−51,8 %** | **0,81** |
| **V10 bot** | +103,9 % | 10,8 % | −40,6 % | 0,51 |
| SPY (S&P 500) | +116,0 % | 11,7 % | −34,1 % | 0,65 |
| QQQ (Nasdaq 100) | +195,8 % | 16,8 % | −35,6 % | 0,75 |
| NVDA | +1 987,6 % | 54,6 % | −66,4 % | 1,08 |
| BTC | +530,5 % | 30,2 % | −76,6 % | 0,62 |
| Koš BTC/SPY/NVDA/QQQ (equal-w.) | +707,5 % | 34,9 % | −61,5 % | 0,94 |

V11 poprvé poráží S&P 500 i Nasdaq-100 (výnos +215 % vs +116 %/+196 %, Sharpe 0,81 vs
0,65/0,75), ale zaostává za čistým kryptem (BTC +530 %) a NVDA — a jeho drawdown −51,8 %
je hlubší než oba indexy. V10 bez vol-scalingu byl +103,9 % / Sharpe 0,51 / DD −40,6 %,
tedy **pod** S&P 500.

### PnL strategií (celkem)

- **V11:** momentum +24 349 · EMA +22 062 · breakout +21 872 · carry +1 481 · basis +844 ·
  squeeze **−5 700** · riskshock −1 102. Triangular: 0 ziskových dní. Pairs/rsi vypnuty.
- **V9 (baseline):** breakout +15,7k · ema +4,6k · momentum +1,0k · carry +0,9k · triarb +0,4k ·
  basis +0,1k · riskshock −1,0k · squeeze −3,4k.
- **V10:** breakout +21,3k · momentum +21,1k · season +2,3k · squeeze +0,7k · rsi +0,4k ·
  ale pairs **−6,7k** · fg **−4,2k** · ema (se shorty) **−3,7k**.

PnL strategií V11 po rocích (realizované, USDT):

| Rok | basis | breakout | carry | ema | momentum | riskshock | squeeze | ∑ |
|---|---|---|---|---|---|---|---|---|
| 2020 | 0 | +3065 | +219 | −1341 | +12678 | +346 | +864 | +15832 |
| 2021 | +27 | +18444 | +666 | +11179 | −5906 | +252 | −3457 | +21204 |
| 2022 | +168 | −6357 | −9 | −3150 | −4443 | −1558 | −3069 | −18418 |
| 2023 | +78 | +1120 | +114 | +686 | +68 | +690 | +636 | +3391 |
| 2024 | +612 | +6283 | +274 | −4278 | +5268 | +472 | +240 | +8871 |
| 2025 | +108 | +674 | +147 | +4119 | −2196 | −993 | +975 | +2834 |
| 2026 | −149 | −1356 | +69 | +14847 | +18881 | −311 | −1890 | +30091 |

### Stresové testy (bot vs equal-weight koš BTC/SPY/NVDA/QQQ)

| Kritérium | V7 | V8 | V9 | V10 | Splněno? |
|---|---|---|---|---|---|
| 2022 / 2026 výnos bota | −21,1 % / +0,8 % | −27,6 % / +18,6 % | −16,8 % / −18,0 % | −20,9 % / −3,7 % | ne (limit ~na nule) |
| 2022 / 2026 koš | −63,5 % / −48,4 % | −63,5 % / −48,4 % | −63,5 % / −48,4 % | −63,5 % / −48,4 % | — |
| Max DD v krizích (bot vs koš) | −21,7 % vs −65,9 % | −28,5 % vs −65,9 % | −30,7 % vs −65,9 % | −25,4 % vs −65,9 % | ne (limit 20 %) |
| Podíl arbitráže/fundingu na zisku | 1,9 % | 2,4 % | 7,6 % | 5,5 % | ne (limit 50 %) |

Bot krize výrazně zmírňuje (DD −25 až −31 % vs −66 % u buy-and-hold), ale **není to automat
na peníze** — všechna tři kritéria zatím nesplňuje.

---

## V11 — roční rozbor (příčiny propadů)

### 1. Nejhlubší propad je květen 2021 → leden 2023 (−51,8 %), ne rok 2022

Drawdowny equity křivky (peak → dno, hloubka < −5 %):

| Začátek | Dno | Hloubka | Zotavení |
|---|---|---|---|
| 2020-02-14 | 2020-05-06 | −17,3 % | 2020-06-23 |
| 2020-09-07 | 2020-09-24 | −12,3 % | 2020-11-05 |
| 2021-02-21 | 2021-02-28 | −12,7 % | 2021-03-13 |
| 2021-04-15 | 2021-04-24 | −11,9 % | 2021-05-03 |
| **2021-05-11** | **2023-01-05** | **−51,8 %** | **2026-04-09** |
| 2026-05-14 | 2026-11-09 | −26,4 % | 2026-12-14 |

Kalendářní roky tento propad maskují: od květnového krypto krachu 2021 (BTC 63k → 30k) jede
bot dolů přes celý 2022 až na dno v lednu 2023, plné zotavení až duben 2026 — **5 let pod
předchozím maximem**.

### 2. 2022 = plošná beta ztráta, ne chyba jedné strategie

V 2022 ztrácí všechny směrové strategie (breakout −6,4k, momentum −4,4k, ema −3,2k,
squeeze −3,1k, riskshock −1,6k); arbitrážní nohy neutrální. To je krypto+akciová beta
v medvědím roce, ne bug. Bot byl v 2022 horší než SPY (−25 % vs −19,5 %) kvůli koncentrovaným
krypto longům s pákou; short noha v bear ralliech whipsawovala a nevydělala.

### 3. Momentum: největší zisk, ale i 18 z 20 největších ztrát

18 z 20 největších ztrátových obchodů jsou momentum longy (celkem −36,2k), koncentrované
v korejských/tchajwanských/HK akciích a kryptu (000500.KS −4,8k, 006110.KS −2,4k,
XRP/USDT −3,0k, BCH/USDT −2,6k…). PnL momenta podle třídy aktiv:

| Třída | PnL | Obchody |
|---|---|---|
| Korea | +16 132 | 67 |
| Taiwan | +11 242 | 10 |
| US akcie | +3 587 | 13 |
| EU/Asie | +897 | 21 |
| HK | −1 857 | 13 |
| **krypto** | **−5 651** | 18 |

Krypto momentum je čistě ztrátové; trendový filtr (long nad EMA200) whipsawy nezachránil.

### 4. Squeeze trvale ztrátový (−5,7k)

Záporný ve 3/7 let (2021 −3,5k, 2022 −3,1k, 2026 −1,9k), bez samostatného alfa — kandidát
na odstranění.

### 5. Vol-scaled kill switch (V11) propad prohloubil, ne zmírnil

| Běh | Kill switch | Počet killů | Max DD |
|---|---|---|---|
| V10 | pevný MAX_DRAWDOWN −10 % | 15 | −40,6 % |
| V11 | vol-scaled (KILL_DD_MIN 0,15 / MAX 0,35) | 8 | −51,8 % |

Mechanismus je **pro-cyklický**: v krizi volatilita roste → práh se rozšíří (až −35 %) → bot
snáší hlubší propad, než zabije. Návratnost V11 (+215 %) jde z velké části na vrub vyšší
tolerance rizika plus páky (drawdown se škáloval skoro proporcionálně: −40,6 % → −51,8 %).

Kill switch je v tomto okně čistý náklad: po každém spuštění je equity o 30 dní později
prakticky beze změny (−0,1 %), bot 30 dní stojí a v bull marketech 2020–21 (7 killů)
propásne rally.

---

## Známé limity

- Denní svíčky: triangular a shorty nemají intraday granularitu.
- Shorty na akcie nemodelují borrow fee.
- FX kurzy jsou denní close (ne model intradenního spreadu/skluzu při konverzi).
- Zahraniční indexy: aktuální složení (Wikipedie 2026), nikoliv historické k 2020.
- ~70 delistovaných akcií v datech chybí → akciové strategie nadhodnocené.
- Kontrakty futures 2020 Binance fapi nevrací → basis bez roku 2020.
- Pairs trading (vypnutý) potřebuje jiný přístup (např. kratší okna, half-life filtr).

---

## Jak pokračovat

### Přidání nové varianty (A/B test)

1. Změň parametr v `config.js` (nebo ho přidej). Všechny parametry jsou tam.
2. Spusť s overridem, aby se nešlapalo do defaultu:
   `OVERRIDES='{"KILL_DD_MIN":0.10}' node simulate.js`
3. Archivuj výsledek (equity.csv + trades.csv + run_log.txt) do nového `output_vXY/`.
4. Přidej řádek do tabulky běhů výše a srovnej přes `node compare.js`.
5. Commitni `output_vXY/` i aktualizovaný README.

**Pravidlo metodiky:** každá změna parametru je fitování na okno 2020–2026. Obhájit ji může
jen (a) mechanismus (proč by měla fungovat i mimo vzorek), nebo (b) walk-forward validace:
trénink na 2020–2023, slepý běh 2024–2026.

### Návrhy na zlepšení (řazeno podle důkazů)

Vše laděné na 2020–2026 — každá změna musí projít walk-forward validací, jinak jde o přefitování.

1. **Odstranit pairs natrvalo.** Přímý PnL záporný v každém běhu (V1 −7,2k, V4 −7,2k,
   V9 −5,9k, V10 −6,7k). Žádné samostatné alfa.
2. **Vypnout squeeze.** −5,7k celkem, záporný 3/7 let, shodně v V10 i V11. Nízké riziko.
3. **EMA nechat long-only** (`EMA_SHORT: false`; V10 ztrátu −3,7k způsobil znovuzapojený
   short leg, který v `v9shorts` sám ztratil −5,0k).
4. **Opravit momentum whipsaw** (testovat izolovaně):
   - vyřadit krypto z momentum univerza (čistě −5,7k), nebo
   - omezit univerzum na likvidní velké tituly (odstraní malé KS/HK/TW s explozivními výnosy), nebo
   - volatilitou vážený ranking místo čistého 90denního výnosu.
   Riziko: momentum je zároveň největší zdroj zisku (+24,3k) — nelze škrtnout bez testu.
5. **Kill switch zkontra-cyklit a zpřísnit** (přímá páka na −51,8 % DD):
   - `KILL_DD_MIN` 0,15 → 0,10 (dřívější zásah) a/nebo
   - `RISK_SCALAR_MAX` 1,5 → 1,0–1,2 (méně páky) a/nebo
   - obrátit směr vol-scalingu: ve vysoké volatilitě práh *snížit*, ne zvýšit.
   Trade-off: nižší celkový výnos.
6. **Zkrátit kill pause** (`KILL_PAUSE_DAYS` 30 → 10–15): 8 killů × 30 dní = 240 dní stání.
   A/B test.
7. **Trendový filtr na momentum longy** (long jen nad EMA200) — cílí na whipsaw 2022/2023.
8. **Koncentrace / leverage** — `MOM_TOP` 3 → 1–2 s vyšší `MOM_ALLOC_PCT`. Násobí drawdown;
   historicky nejsilnější páka byla šířka univerza (V7), ne páka.

### Poučení z historie běhů

1. Long-only trendové metody (momentum, Donchian, EMA) jsou jádro zisku.
2. Šířka univerza je největší páka — ale jen se škálováním alokací (V8 poučení: fixní %
   na aktivum × stovky aktiv = signály vyhladoví hotovost).
3. Shorty fungují jen v globálním bear režimu s potvrzeným downtrendem; samy netto ztrácí,
   jako hedge zlepšují celek.
4. Znovuzapojené metody (pairs, fg, EMA shorty) samy o sobě stále ztrácí; jejich přínos jde
   přes portfolio efekty a je path-dependent.
5. Atribuce zůstává směrová (arbitráž/funding jen 5–8 % zisku) — opakovatelnost NENÍ zaručena.

### Poctivý verdikt

Žádná statisticky průkazná alfa:
- Výkon je z velké části **krypto beta × páka**: pasivní 50/50 SPY/BTC by dal +323 %.
- Sharpe 0,81 vs trh 0,65/0,75 — rozdíl při 7letém okně není průkazný (SE ≈ 0,32).
- V9→V10→V11 = tři verze laděné na stejném okně — skutečný test by byl walk-forward.
- Jediný obhajitelný skill je **řízení ocasu**, ne výnos (2022 −25 % vs BTC −64 %,
  2026 +28 % vs BTC −48 %). Nejčistší cesta „porazit SPY" je odříznout dragy (pairs, squeeze,
  EMA shorty) a nechat momentum+breakout dělat práci.

---

## Výstupy

- `output/equity.csv` — `date,equity` (denní equity křivka).
- `output/trades.csv` — `sid,strategy,asset,dir,opened,closed,reason,pnl_usdt,funding_usdt,alloc_usdt`;
  `dir` = long/short/hedge/instant; `reason` = stop, kill switch, měsíční rotace, expirace…
- `output/run_log.txt` — konzolový report (roční výnosy, PnL strategií, kill switche,
  denní loss limity, výpisy o nedostatku hotovosti). Kill switch se loguje jako
  `KILL SWITCH — pokles X % od maxima (realizovana vol Y %), pauza 30 dni`.
- `output_v*/` — archivy hotových běhů (V1, V5, V7…V11 a varianty V9*).

## Git workflow

```bash
git add -A
git commit -m "popis změny"
git push origin HEAD
```

Push používá `gh` jako credential helper (`gh auth login` → device flow). Commitují se
zdrojáky a archivy `output_v*/`; **ne** `data/`, `output/` (běžícího běhu) ani logy
(viz `.gitignore`).
