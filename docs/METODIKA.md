# Metodika — jak simulace běží, na čem, a jak pokračovat

Tento dokument je "handoff" pro kohokoliv, kdo chce bot spustit, zopakovat běh,
přidat variantu nebo pokračovat ve vývoji. Popisuje přesně, na jakých datech
simulace běží, jak se data stahují a cachují, jaké příkazy se spouštějí a jaká je
metodika (walk-forward, bez lookaheadu).

## 0. Předpoklady

- **Node.js** (vyvíjeno na v26.x; stačí jakákoli moderní verze s nativním `fetch`).
- **Žádné API klíče** — všechna data jsou z veřejných endpointů (Binance, Yahoo,
  Stooq, CoinGecko, alternative.me).
- **Internet** — první běh stahuje ~1400 souborů dat (cache ~200+ MB v `data/`).
- `git` + `gh` (jen pro push na GitHub; samotný běh je nepotřebuje).

Projekt nemá `package.json` ani závislosti — je to čistý Node.js (CommonJS).

## 1. Struktura repozitáře

| Soubor | Účel |
|---|---|
| `simulate.js` | Vstupní bod: stáhne data, sestaví futures kontrakty, přepočte FX, spustí `run()` a `report()` |
| `config.js` | **Jediné místo parametrů** (univerzum, alokace, risk limity, vlajky strategií) |
| `engine.js` | Denní smyčka walk-forward + účetnictví + report |
| `strategies.js` | Strategie — třídy s metodou `orders(d, i, pf)` |
| `indicators.js` | Indikátory bez lookaheadu (EMA, ADX, RSI, ADF, Donchian, Bollinger) |
| `portfolio.js` | Virtuální pozice (long/short), poplatky, funding, equity křivka |
| `data.js` | Stahování + cache dat (spot, futures, funding, FX, křížové páry, Fear & Greed) |
| `sp500.js` | Historické složení S&P 500 k 2020-01-01 (vč. později delistovaných) |
| `foreign.js` | Zahraniční tituly 13 indexů (DAX, CAC, FTSE 100, Nikkei, KOSPI, …) + FX mapa |
| `analyze.js` | Kvartální rozbor + stresové testy 2022/2026 + atribuce + verdikt |
| `compare.js` | Side-by-side srovnání více běhů |
| `variants.js` | Dávkové spuštění variant (přes `OVERRIDES`) a archivace |
| `data/` | Cache stažených dat (gitignorován, znovu se stáhne) |
| `output/` | Výstup posledního běhu (gitignorován) |
| `output_v*/` | Archivy hotových běhů (commitují se) |
| `docs/` | Dokumentace (README, BENCHMARK, EXPERIMENTY, V11_ROCNI_ROZBOR, METODIKA) |

## 2. Datový model

### 2.1 Co se stahuje a odkud

| Data | Zdroj | Cache soubor | Formát |
|---|---|---|---|
| Krypto spot OHLCV (denní) | Binance `/api/v3/klines` (fallback `data-api.binance.vision`, pak CoinGecko) | `data/klines_<SYM>.json` | `[{date,o,h,l,c,v}]` |
| Kvartální BTC futures OHLCV | Binance fapi `/fapi/v1/klines`, symbol `BTCUSDT_YYMMDD` | `data/klines_BTCUSDT_YYMMDD.json` | `[{date,o,h,l,c,v}]` |
| Funding rates BTC | Binance fapi `/fapi/v1/fundingRate`, agregováno po dnech (průměr) | `data/funding_BTCUSDT.json` | `[{date,rate}]` |
| Křížové páry (triangular) | Binance `/api/v3/klines`, symboly jako `ETHBTC` | `data/klines_ETH_BTC.json` | `[{date,o,h,l,c,v}]` |
| Akcie / ETF (split-adjusted) | Yahoo `/v8/finance/chart/` (fallback Stooq pro US tickery) | `data/klines_<TICKER>.json` | `[{date,o,h,l,c,v}]` |
| FX kurzy (denní close) | Yahoo (páry `EURUSD=X` apod.) | `data/fx_<PAIR>.json` | `[{date,o,h,l,c,v}]` |
| Fear & Greed | alternative.me `/fng/` | `data/feargreed.json` | `[{date,value}]` |

Univerzum (viz `config.js` a `sp500.js`/`foreign.js`):

- **Krypto** = top-10 podle market capu k 31. 12. 2019: BTC, ETH, XRP, BCH, LTC, EOS,
  BNB, XTZ, TRX, XLM (Tether = stablecoin, BSV = delisting, SOL = ještě neexistoval).
- **US akcie** = historické složení S&P 500 k 2020-01-01 (505 titulů vč. později
  krachujících SIVB, FRC, TWTR, ATVI…) + SPY/QQQ (benchmark) + 14 ETF.
- **Zahraničí** = členové 13 indexů (DAX 40, CAC 40, AEX 25, FTSE 100, SMI 20, IBEX 35,
  FTSE MIB 40, OMXC 25, Nikkei 225, Hang Seng, KOSPI 200, Nifty 50, S&P/ASX 50)
  + Tchaj-wan (2330.TW, 2317.TW, 2454.TW). Známý limit: aktuální složení z Wikipedie
  (2026), nikoli historické k 2020 — residuální survivorship bias pro zahraniční akcie.

### 2.2 Cache logika (důležité pro reprodukovatelnost)

`data.js` má tři pravidla platnosti cache, opravená v průběhu vývoje (původně příliš
přísná pravidla způsobovala zbytečné opakované stahování a vyhazovala IPO/spin-offy):

1. **Akcie/ETF** (`getStockPrices`): cache je platná, jen když `poslední datum >= END − 3 dny`.
   **Nevyžaduje se** `první datum <= START` — IPO/spin-offy (DTG.DE, ENR.DE) mají data
   legitimně až od vstupu na burzu.
2. **FX** (`getFx`): tolerance 3 dny na konci + `startMax` na začátku.
3. **Futures** (`getFutures`): cache je platná, když je **neprázdná** (kontrakt končí
   expirací před END a jeho historie se nemění). Pozor: kontrakty 2020 už Binance fapi
   nevrací (HTTP 400) — basis strategie proto nemá data pro rok 2020.
4. **Krypto/páry** (`cacheLoad`): nevyžaduje se první datum (nové páry začínají později).

Síťové požadavky mají retry/backoff a pauzy (šetrnost k veřejným API; Yahoo rate limituje
na 403/429). Tituly, které se nepodaří stáhnout, se vynechají s logem `nedostupne — vynechano`
(~70 delistovaných akcií v datech chybí — akciové strategie jsou proto mírně nadhodnocené).

### 2.3 FX přepočet zahraničních akcií na USD

V `simulate.js`: každé zahraniční aktivum (podle přípony tickeru, viz `FX_MAP` v `config.js`)
se přepočte denními close kurzy na USD (ffill chybějících dní). Za každou konverzi se platí
**FX poplatek 0,2 %** (`FX_FEE_PCT`) při otevření i zavření. Kurzy jsou denní close (ne
intradenní spread). Borrow fee u shortů akcií se nemodeluje.

## 3. Příkazy

```bash
# Hlavní simulace (stáhne data do data/, spustí, zapíše output/)
node simulate.js

# Varianta bez editace configu:
OVERRIDES='{"PAIR_ENABLED":true}' node simulate.js

# Kvartální rozbor posledního běhu:
node analyze.js [adresář]          # výchozí "output"

# Side-by-side srovnání běhů:
node compare.js [dir1 dir2 ...]    # výchozí output_v7 output_v8 output_v9

# Dávkové varianty (pairs/rsi/shorts/fgseas) + archivace do output_v9<name>/:
node variants.js
```

**První běh** stahuje ~1400 souborů a trvá desítky minut (rate limity Yahoo/Binance).
**Opakovaný běh** běží z cache a je rychlý (řádově minuty).

### 3.1 Přidání nové varianty (A/B test)

1. Změň parametr v `config.js` (nebo ho přidej). Všechny parametry jsou tam.
2. Spusť s overridem, aby se nešlapalo do defaultu:
   `OVERRIDES='{"KILL_DD_MIN":0.10}' node simulate.js`
3. Archivuj výsledek (equity.csv + trades.csv + run_log.txt) do nového `output_vXY/`.
4. Přidej řádek do `docs/EXPERIMENTY.md` (tabulka souhrnů) a srovnej přes `node compare.js`.
5. Commitni `output_vXY/` i aktualizované docs.

**Pravidlo metodiky:** každá změna parametru je fitování na okno 2020–2026. Obhájit ji
může jen (a) mechanismus (proč by měla fungovat i mimo vzorek), nebo (b) walk-forward
validace: trénink na 2020–2023, slepý běh 2024–2026.

## 4. Výstupy a schémata

- `output/equity.csv` — `date,equity` (denní equity křivka).
- `output/trades.csv` — `sid,strategy,asset,dir,opened,closed,reason,pnl_usdt,funding_usdt,alloc_usdt`.
  `dir` = long/short/hedge/instant; `reason` = stop, kill switch, měsíční rotace, expirace, atd.
- `output/run_log.txt` — konzolový report posledního běhu (roční výnosy, PnL strategií,
  kill switche, denní loss limity, výpisy o nedostatku hotovosti).
- `output_v*/` — archivy hotových běhů (V1, V5, V7…V11 a varianty V9*).

Kill switch se v logu zapisuje jako
`KILL SWITCH — pokles X % od maxima (realizovana vol Y %), pauza 30 dni`.
Denní loss limit jako `denní ztráta -X % — nové vstupy zablokovány`.

## 5. Metodika simulace (walk-forward, bez lookaheadu)

- **Období:** data od `DATA_START 2019-01-01` (warmup pro indikátory), obchodování
  `TRADE_START 2020-01-01` → `END 2026-12-15` (exkluzivně). Startovní kapitál 30 000 USDT.
- **Denní smyčka** (v `engine.js`) vidí vždy jen data do daného dne:
  1. Mark-to-market pozic → equity křivka.
  2. **Bear brána** (SPY nebo BTC pod EMA200 → globální bear režim, povoluje shorty).
  3. **Kill switch** (V11: vol-scaled — práh = `KILL_VOL_MULT × realizovaná vol`,
     ořezaný na `KILL_DD_MIN/MAX` 0,15/0,35; dříve pevné `MAX_DRAWDOWN` −10 %) → zavřít vše,
     30denní pauza, reset maxima.
  4. Stop-lossy (long pod stopem, short nad stopem).
  5. Signály strategií: nejdřív uzavření, pak instantní zisky (triangular).
  6. **Denní loss limit** −1,5 % → zákaz nových vstupů.
  7. Nové vstupy s hlídáním hotovosti.
  8. Funding carry pozic → závěrečný mark.
- **Náklady:** poplatky spot 0,1 % / perp 0,05 % + slippage 0,05 % + FX poplatek 0,2 %
  (zahraniční akcie). Shorty na akcie nemodelují borrow fee.
- **Vol-scaled risk (V11):** pozice se škálují `RISK_SCALAR 0,25–1,5` vůči cílové
  anualizované volatilitě `TARGET_VOL 0,25` (realizovaná vol z posledních 20 dnů).

### 5.1 Pravidla férovosti (proti lookaheadu)

- Univerzum je historické (top-10 krypto 2019, S&P 500 k 2020), ne zpětně vybraní vítězové.
- Indikátory v `indicators.js` počítají jen z uzavřených dní do indexu `i` (žádný shift dopředu).
- Strategie generují signál z dat dne `i`, exekuce se účtuje až na close dne `i` (resp. další den).
- FX, funding a benchmarky používají stejné datové okno jako simulace.

## 6. Známé limity a kam pokračovat

- Denní svíčky (triangular/shorty bez intraday granularity), borrow fee nemodelováno,
  denní close FX kurzy, zahraniční indexy = aktuální (nikoli historické) složení.
- ~70 delistovaných akcií chybí → akcie nadhodnocené.
- Kontrakty futures 2020 Binance fapi nevrací → basis bez roku 2020.
- Klíčové nálezy dosavadní analýzy: `docs/V11_ROCNI_ROZBOR.md` (příčiny propadů + návrhy),
  `docs/BENCHMARK.md` (srovnání s trhem + audit alfa), `docs/EXPERIMENTY.md` (historie běhů).

## 7. Git workflow

```bash
git add -A
git commit -m "popis změny"
git push origin HEAD
```

Push používá `gh` jako credential helper (`gh auth login` → device flow). Commitují se
zdrojáky, docs a archivy `output_v*/`; **ne** `data/`, `output/` (běžícího běhu) ani logy
(viz `.gitignore`).
