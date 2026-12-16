# Historie experimentů

Všechny běhy: 2020-01-01 → 2026-12-14, startovní kapitál 30 000 USDT, stejné náklady a risk limity.
Rozdíly jsou jen v zapojení shortů a strategií.

## Souhrn běhů

| Běh | Nastavení | Equity | Výnos | Sharpe | Max DD | Kill | Obchody |
|---|---|---|---|---|---|---|---|
| V1 | long-only (původní bot) | 119 689 | +299,0 % | 1,02 | −30,9 % | 12 | 480 |
| V2 | shorty všude, bez filtrů | 57 690 | +92,3 % | 0,53 | −32,3 % | 17 | 801 |
| V3 | shorty s filtrem cena < EMA200 | ~77 900 | +159,8 % | 0,72 | −32,3 % | 16 | 725 |
| V4 | shorty jen Donchian+Squeeze, klesající EMA200 | 103 880 | +246,3 % | 0,90 | −32,4 % | 15 | 653 |
| V5 | V4 + bear brána (SPY/BTC pod EMA200), bez pairs/RSI | 106 086 | +253,6 % | 0,91 | −34,4 % | 16 | 519 |
| V6 | long-only bez pairs/RSI (shorts vypnuty) | 104 124 | +247,1 % | 0,90 | −34,0 % | 15 | 456 |
| **V7** | **V5 + globální univerzum (EU/Asie titány + ETF)** | **182 884** | **+509,6 %** | **1,21** | −33,9 % | 16 | 572 |
| V8 | V7 + 73 dalších mega-caps (93 akcií), BO +4 aktiva | 120 954 | +303,2 % | 1,08 | −38,0 % | 15 | 633 |
| **V9** | **poctivá univerza (krypto top-10 2019, S&P 500 k 2020, 13 indexů) + FX + RiskShock** | **46 808** | **+56,0 %** | **0,44** | −46,4 % | 17 | 7044 |
| V9+pairs | V9 + pairs trading | 51 443 | +71,5 % | 0,51 | −44,6 % | 16 | 7175 |
| V9+rsi | V9 + RSI reversion | 49 420 | +64,7 % | 0,49 | −46,5 % | 17 | 7063 |
| V9+shorty | V9 + EMA/MOM shorty | 55 596 | +85,3 % | 0,55 | −41,6 % | 15 | 12 323 |
| V9+fg+seas | V9 + Fear & Greed + sezónnost | 56 245 | +87,5 % | 0,56 | −43,5 % | 17 | 7173 |
| V10 | V9 + všechny vyřazené metody najednou | **61 167** | **+103,9 %** | **0,61** | −40,6 % | 15 | 12 563 |

Archivy equity křivek: `output_v1/` (V1), `output_v5/` (V5), `output_v7/` (V7 — finální).

## Co se naučilo z jednotlivých běhů

### V2 — naivní shorty (katastrofa)
- Momentum shorty na kryptu −15,9k: SOL short −3,3k (lednová rally 2021), XRP −2,7k.
  Měsíční držení bez stopu + shortování parabolických rally = nejhorší kombinace.
- Ztráty shortů spouštěly kill switche navíc, které likvidovaly i ziskové longy
  (nepřímá škoda větší než přímé ztráty).

### V3 — filtr cena < EMA200
- Momentum long se vrátil z +3k na +22k. Shorty stále netto −10,4k.
- EMA shorty (−2,3k) whipsawují v bear-market ralliech (2022 −2,2k) → vypnuty.

### V4 — jen Donchian + Squeeze shorty, klesající EMA200
- Shorty netto −7,2k, ztrátové v každém roce — filtr klesající EMA200 odstranil
  i dobré bear-market shorty z V3 (2022 +1,5k → −0,3k).
- Long book se vrátil skoro na úroveň V1 (momentum +32k, Donchian +33k).

### V5 — bear brána + vypnutí ztrátových strategií
- Pairs trading vypnut: ztrácí ve všech bězích (−7,2k ve V1 i V4).
- RSI reversion vypnut: 12–15 obchodů za 7 let, zanedbatelný přínos.
- Shorty jen když SPY **nebo** BTC/USDT pod EMA200 (globální bear režim)
  + cena pod EMA200 + klesající EMA200 aktiva + stop +10 %.
- Výsledek: +253,6 %, ale shorty stále netto −8,1k (breakout −3,9k, squeeze −4,2k).
  Brána nepomohla — i v bear režimech breakdowny whipsawují.

### V6 — profit-max long-only (bez pairs, RSI a shortů)
- A/B test proti V5 (jediný rozdíl: shorty on/off). V5 (+253,6 %) > V6 (+247,1 %) →
  bráněné shorty mají měřitelný kladný přínos, i když samy o sobě netto ztrácí
  (hedžují drawdowny a mění načasování kill switchů k lepšímu).

### V7 — finální: globální univerzum (EU + Asie titány a regionální ETF)
- Přidáno 14 aktiv do momentum a EMA univerz: ASML, SAP, LVMH, Nestlé, Novo Nordisk,
  Toyota, TSMC, Samsung, Tencent, Alibaba + ETF EZU, EWJ, EWY, FXI.
- **Největší skok ze všech experimentů:** +509,6 %, Sharpe 1,21.
  Šířka univerza je pro cross-sectional momentum zásadní.
- PnL podle regionu (V7): krypto +90,8k, US +36,1k, Asie +17,8k, ETF +5,7k, Evropa +1,8k.
- Pozor: zahraniční tituly jsou v lokální měně (KRW, JPY, HKD…) — FX efekt není modelován.

### V8 — rozšíření o další mega-caps bez škálování alokací (poučení)
- Univerzum 20 → 93 akcií (další US mega-caps, UK, zbytek Evropy, Indie, Austrálie,
  více ETF) + BO rozšířeno o TSLA, GOOGL, ASML.AS, 0700.HK.
- **Výsledek horší než V7:** +303,2 % vs +509,6 %, Max DD −38,0 %, Sharpe 1,08.
  Všechny long strategie ztratily 30–50 % PnL: breakout 62,6k → 30,9k,
  momentum 50,6k → 29,7k, ema 35,0k → 24,9k.
- Příčina: EMA s fixní alokací 6 % × 95 aktiv produkuje řádově víc signálů,
  které jsou v denní smyčce zpracovány dřív a vyhladoví hotovost pro breakout/momentum
  (přes 1400 událostí „nedostatek hotovosti").
- Poučení: šířka univerza musí jít ruku v ruce se škálováním alokací
  (zachovat celkovou expozici strategie, ne per-asset procento).

### V9 — poctivý test: historická univerza + FX + obrana proti krizím

Tři opravy namířené proti námitkám k V7/V8:

**1. Survivorship / look-ahead bias v univerzu.**
- Krypto: top-10 podle tržní kapitalizace k 2019-12-31 (Wayback archiv CoinMarketCap):
  BTC, ETH, XRP, BCH, LTC, EOS, BNB, XTZ, TRX, XLM. Tether vyřazen (stablecoin),
  BSV vyřazen (delisting z Binance v dubnu 2019), SOL vyřazen (v prosinci 2019 neexistoval),
  ADA byla až #13.
- US akcie: historické složení S&P 500 k 2020-01-01 (505 titulů vč. později delistovaných
  SIVB, FRC, TWTR, ATVI, XLNX) + 14 US-listed ETF.
- Zahraničí: členové 13 indexů z Wikipedie (DAX 40, CAC 40, AEX 25, FTSE 100, SMI 20,
  IBEX 35, FTSE MIB 40, OMXC 25, Nikkei 225, Hang Seng, KOSPI 200, Nifty 50, S&P/ASX 50
  + 3 tchajwanské tituly) — celkem ~1450 akcií v `foreign.js`.
  Známý limit: aktuální složení indexů, nikoliv k 2020 → residuální bias u zahraničí.
- EMA alokace škálovaná na velikost univerza (6 % × 22/(N+2)) — poučení z V8.

**2. Cross-market exekuce a měnový drag.**
- Všechny zahraniční tituly se přepočítávají na USD denními FX kurzy z Yahoo
  (EUR, GBP, CHF, DKK, JPY, TWD, KRW, HKD, INR, AUD — ffill chybějících dní).
- FX poplatek 0,2 % za konverzi na otevření i zavření pozice (FX_FEE_PCT).

**3. Stresové testy 2022/2026 jako hlavní měřítko.**
- `analyze.js` porovnává bota s equal-weight košem BTC/SPY/NVDA/QQQ v oknech
  2022 (bear) a 2026 (bear Q4): výnos okna, max DD uvnitř okna.
- Atribuce zisku: funding/arbitráž (carry+basis+triarb) vs směrové sázky.
- RiskShock zapojen (RS_ENABLED): SPY −5 %/5 dní → zavřít krypto longy + 10denní zákaz
  vstupů; catch-up BTC long po šoku.

Verdikty starých běhů (před opravami) — přesně to, co měly opravit:

| Kritérium | V7 | V8 |
|---|---|---|
| 2022 / 2026 výnos bota | −21,1 % / +0,8 % | −27,6 % / +18,6 % |
| 2022 / 2026 koš BTC/SPY/NVDA/QQQ | −63,5 % / −48,4 % | −63,5 % / −48,4 % |
| Max DD v krizích (bot vs koš) | −21,7 % vs −65,9 % | −28,5 % vs −65,9 % |
| Podíl arbitráže na zisku | 1,9 % | 2,4 % |
| Top přispěvatelé PnL | SOL +72,8k, NVDA +23,5k | — |

Závěr z V7/V8: bot krize zmírňuje (DD −22 % vs −66 %), ale sám v 2022 ztrácí ~20 %
a 98 % zisku jsou směrové sázky na tituly vybrané se znalostí budoucnosti.
+509 % je z velké části iluze survivorship biasu.

### V9 — výsledky poctivého běhu (baseline, všechny vyřazené strategie vypnuté)

- **+56,0 % za 7 let (6,6 % p.a.), Sharpe 0,44, max DD −46,4 %, 7044 obchodů, 17 kill switchů.**
  Survivorship bias měl hodnotu ~9× (509,6 % → 56,0 %).
- Ročně: 2020 +64,2 %, 2021 **−1,6 %** (V7: +120,6 % — bez SOL/NVDA rally nic),
  2022 −16,8 %, 2023 +8,0 %, 2024 +24,7 %, 2025 +5,5 %, 2026 **−18,3 %**.
- Top přispěvatelé PnL: NVDA +7,4k, BNB +6,1k, 336260.KS +5,2k — žádný titul
  nedominuje jako SOL +72,8k ve V7 (SOL v univerzu vůbec není).
- PnL strategií: breakout +15,7k, ema +4,6k (6344 malých obchodů), momentum +1,0k,
  carry +0,9k, triarb +0,4k, basis +0,1k, riskshock −1,0k, squeeze −3,4k.
- Stresové testy: 2022 −16,8 % (koš −63,5 %), 2026 −18,0 % (koš −48,4 %),
  krizový max DD −30,7 % vs koš −65,9 %.
- Atribuce: arbitráž/funding 7,6 % zisku (vs 1,9 % ve V7) — stále převážně směrové.
- **Všechna tři kritéria stále NESPLNĚNA**, ale směr je správný: 2022 se zlepšil
  (−21,1 % → −16,8 %), podíl arbitráže vzrostl 4×. Hlavní nový problém: max DD −46,4 %
  (kill switch resetuje peak, ale křivka se po krizích nevzpamatuje nad stará maxima).

### V9 varianty — návrat vyřazených strategií (na poctivém univerzu)

Spouští se `node variants.js` (OVERRIDES přes env, archivy `output_v9pairs/` atd.):

| Varianta | Výnos | Sharpe | Max DD | Přímý PnL znovuzapojené metody |
|---|---|---|---|---|
| baseline V9 | +56,0 % | 0,44 | −46,4 % | — |
| `v9pairs` | +71,5 % | 0,51 | −44,6 % | pairs **−5,9k** (146 obchodů) |
| `v9rsi` | +64,7 % | 0,49 | −46,5 % | rsi −0,5k (14 obchodů — skoro nespouští) |
| `v9shorts` | +85,3 % | 0,55 | −41,6 % | EMA shorty **−5,0k** (5682 obchodů, ztrátové každý rok vč. 2022); MOM shorty se nikdy nespustily (0 obchodů) |
| `v9fgseas` | +87,5 % | 0,56 | −43,5 % | fg **−6,2k**, season +2,3k |

**Klíčové zjištění:** žádná ze znovuzapojených metod nevydělává sama o sobě — všechny
(pairs, EMA shorty, fg) mají přímý PnL záporný, stejně jako v historii. Přesto **všechny
čtyři varianty porazily baseline** (+8 až +31 pb): zisk vzniká dynamikou portfolia —
hedgované pozice mění načasování kill switchů a rozdělení hotovosti (breakout 15,7k → 19,7k
ve v9shorts, momentum 1,0k → 14,5k ve v9fgseas). Je to stejný efekt jako V5 vs V6
(bráněné shorty netto ztrácí, ale jako hedge zlepšují celek) — a stejně tak je to
path-dependent a hrozí přefitování na toto konkrétní období.

Nejlepší krizová čísla: v9shorts 2022 **−15,7 %**, v9fgseas 2026 **−12,8 %** —
kritérium „zůstat ~na nule v krizích“ stále nesplňuje žádná varianta.

### V10 — všechny vyřazené metody najednou (nejlepší poctivý běh)

- **+103,9 % (10,8 % p.a.), Sharpe 0,61, max DD −40,6 %, 15 kill switchů.**
- Ročně: 2020 +59,5 %, 2021 −4,3 %, 2022 −20,9 %, 2023 +18,5 %, 2024 +35,7 %,
  2025 +9,1 %, **2026 −3,7 %** (nejlepší 2026 ze všech poctivých běhů — téměř na nule).
- PnL strategií: breakout +21,3k, momentum +21,1k (baseline: +1,0k), season +2,3k,
  squeeze +0,7k, rsi +0,4k — ale pairs **−6,7k**, fg **−4,2k**, ema (se shorty) **−3,7k**.
  Kombinace hedgeů zvedla breakout/momentum o ~40k, zatímco sama ztratila ~15k —
  čistý efekt je kladný, ale závisí na interakcích, ne na alfa jednotlivých metod.
- Kritéria: 2022 −20,9 % / 2026 −3,7 % (koš −63,5 % / −48,4 %) — kritérium 1 skoro
  splněno pro 2026, 2022 ne; krizový DD −25,4 % vs −65,9 %; arbitráž 5,5 %.
  **Všechna tři kritéria stále NESPLNĚNA.**

### Závěr experimentů

1. **Survivorship bias měl hodnotu ~9×** (+509,6 % → +56,0 %). Kdo ukazuje backtest na
   dnešních mega-caps, ukazuje iluzi.
2. Poctivý bot (+56 % baseline, +104 % s všemi metodami) krize zmírňuje (DD −25 až −31 %
   vs −66 % u buy-and-hold), ale **nevydělává v krizích** — 2022 zůstává −16 až −21 %.
3. Znovuzapojené metody (pairs, fg, EMA shorty) samy o sobě stále ztrácí; jejich přínos
   jde přes portfolio efekty a je path-dependent — na jiné období se nemusí opakovat.
4. Atribuce zůstává směrová (arbitráž/funding jen 5–8 % zisku) — opakovatelnost
   výsledků NENÍ zaručena ani u V10.

## Roční srovnání

| Rok | V1 | V4 | V5 | V6 | V7 | V8 |
|---|---|---|---|---|---|---|
| 2020 | +58,6 % | +63,9 % | +63,6 % | +64,7 % | +66,0 % | +60,0 % |
| 2021 | +44,5 % | +42,8 % | +50,1 % | +50,5 % | +120,6 % | +59,1 % |
| 2022 (bear) | −18,2 % | −15,1 % | −18,8 % | −20,5 % | −20,8 % | −27,5 % |
| 2023 | +73,6 % | +28,8 % | +42,8 % | +41,5 % | +56,7 % | +63,7 % |
| 2024 | +9,5 % | +33,4 % | +21,3 % | +13,8 % | +12,1 % | −0,1 % |
| 2025 | +15,6 % | +7,9 % | +8,6 % | +9,9 % | +19,1 % | +13,0 % |
| 2026 (bear Q4) | −3,2 % | −6,0 % | −5,7 % | −0,5 % | +0,5 % | +18,2 % |

## Poučení

1. **Long-only trendové metody (momentum, Donchian, EMA) jsou jádro zisku.**
2. **Šířka univerza je největší páka** — přidání EU/Asie titánů a ETF zvedlo výnos z +254 % na +510 %.
3. Shorty fungují jen v globálním bear režimu a s potvrzeným downtrendem aktiva;
   samy o sobě netto ztrácí, ale jako hedge zlepšují celek (V5 > V6 A/B).
4. Pairs trading v této podobě (roční výběr, z-score 2/3,5) nefunguje — spread se
   nerevertuje nebo páry mění režim.
5. Kill switch je drahý (−10 % + 30denní pauza) — čím méně zbytečných rizik, tím méně spuštění.
6. Zahraniční tituly se od V9 přepočítávají na USD (denní FX close z Yahoo, ffill)
   s FX poplatkem 0,2 % za konverzi — FX efekt je modelován jen přibližně
   (denní close, ne intradenní spread).
7. **Šířka univerza bez škálování alokací škodí** (V8): fixní % na aktivum × stovky aktiv
   = signály vyhladoví hotovost dřív, než se dostane na ostatní strategie.
   Alokace se musí škálovat tak, aby celková expozice strategie zůstala stejná.
8. **Survivorship bias**: výběr dnešních mega-caps nadhodnocuje výsledky — poctivý test
   vyžaduje historické složení indexu (V9: S&P 500 k 2020, krypto top-10 k 2019).
9. **Stresové testy mění pohled na čísla**: V7 s +509 % ztratil v 2022 −21 % a 98 % zisku
   pocházelo ze směrových sázek na SOL/NVDA — tj. z titulů vybraných se znalostí
   budoucnosti. Kritéria „zůstat v krizích ~na nule“ a „arbitráž jako hlavní zdroj“
   V7/V8 nesplnily.

## Srovnání s trhem

V10 (+103,9 %) za 7 let **neporáží** pasivní S&P 500 (+116,0 %) a má horší Sharpe
(0,51 vs 0,65) i hlubší drawdown (−40,6 % vs −34,1 %); proti QQQ (+195,8 %) a BTC
(+530,5 %) propadá řádově. Bot poráží index jen v 2020 a 2024 a jeho jediné vítězství
je proti high-beta koši v krizích. Detaily, roční tabulky a návrh změn:
**`docs/BENCHMARK.md`**.
