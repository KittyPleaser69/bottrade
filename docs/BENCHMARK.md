# Srovnání s trhem (benchmark) — V10 vs buy-and-hold

Autor: kolaborator (16. 12. 2026). Data stažena živě: SPY, QQQ, NVDA z Yahoo Finance,
BTC z Binance, denní close, období 2020-01-01 → 2026-12-14 (stejné jako simulace).
Všechny ukazatele (celkový výnos, anualizace, max drawdown, Sharpe) jsou počítané
jednotnou metodikou, aby srovnání bylo férové.

## Hlavní tabulka

| Ukazatel (buy-and-hold) | Celkem | p.a. | Max DD | Sharpe |
|---|---|---|---|---|
| **V11 bot** | **+215,0 %** | **17,9 %** | **−51,8 %** | **0,81** |
| **V10 bot** | +103,9 % | 10,8 % | −40,6 % | 0,51 |
| SPY (S&P 500) | +116,0 % | 11,7 % | −34,1 % | 0,65 |
| QQQ (Nasdaq 100) | +195,8 % | 16,8 % | −35,6 % | 0,75 |
| NVDA | +1 987,6 % | 54,6 % | −66,4 % | 1,08 |
| BTC | +530,5 % | 30,2 % | −76,6 % | 0,62 |
| Koš BTC/SPY/NVDA/QQQ (equal-w.) | +707,5 % | 34,9 % | −61,5 % | 0,94 |

**Verdikt (V11):** V11 poprvé **poráží S&P 500 i Nasdaq-100** — výnos +215,0 % (vs SPY +116 %,
QQQ +196 %) při vyšším Sharpe (0,81 vs 0,65/0,75). Cíl „porazit SPY" je splněn. Zaostává jen
za čistým kryptem (BTC +530 %) a NVDA. Daň: drawdown −51,8 % je hlubší než oba indexy
(−34/−36 %) — jde o přímý důsledek vol-scaled risk managementu (V11), který v klidném trhu
škáluje pozice až 1,5× a tím zesiluje zisky i propady. V10 zůstává v tabulce pro srovnání:
bez vol-scalingu byl +103,9 % / Sharpe 0,51 / DD −40,6 %, tedy **pod** S&P 500.

Pozn.: tato čísla koše se liší od stresových testů v README (2022 −63,5 %, 2026 −48,4 %),
protože README měří špička→dno uvnitř okna, zatímco tady kalendářní rok close→close.

## Roční srovnání

| Rok | V10 | SPY | QQQ | BTC | NVDA |
|---|---|---|---|---|---|
| 2020 | +59,5 % | +16,2 % | +47,6 % | +302 % | +122 % |
| 2021 | −4,3 % | +27,0 % | +26,8 % | +59,8 % | +125 % |
| 2022 | −20,9 % | −19,5 % | −33,1 % | −64,2 % | −50,3 % |
| 2023 | +18,5 % | +24,3 % | +53,8 % | +156 % | +239 % |
| 2024 | +35,7 % | +23,3 % | +24,8 % | +121 % | +171 % |
| 2025 | +9,1 % | +16,4 % | +20,2 % | −6,3 % | +38,9 % |
| 2026 | −3,7 % | +2,3 % | +2,8 % | −47,8 % | −33,7 % |

Čtení:
- V bull marketech bot zaostává (2021 −4,3 % vs trh +27 %, 2023 +18,5 % vs QQQ +53,8 %).
- V krizích je lepší než high-beta aktiva, ale jen na úroveň S&P 500 (2022 −20,9 % vs −19,5 %),
  a v 2026 ztrácí, zatímco SPY/QQQ jsou lehce v plusu.
- Porazil index jen v 2020 a 2024 — v obou letech se dařilo i jeho kryptu.

## PnL strategií po rocích (V10)

| Rok | breakout | momentum | ema | carry | squeeze | pairs | fg | season | rsi | triarb | basis | riskshock |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2020 | +4591 | +9447 | +731 | +538 | +1917 | −655 | +1483 | 0 | −78 | +89 | 0 | +79 |
| 2021 | +408 | +4621 | −288 | +809 | −1763 | **−5240** | −79 | 0 | +38 | +178 | +31 | −313 |
| 2022 | −637 | −3038 | −946 | +26 | −1735 | −336 | −2129 | 0 | +26 | +64 | +65 | −247 |
| 2023 | +1873 | −1485 | **−4054** | +145 | +915 | −352 | 0 | +329 | +227 | +6 | +79 | +504 |
| 2024 | +4728 | +6852 | +1510 | +443 | +49 | −1367 | +900 | +3145 | +129 | +76 | +257 | +146 |
| 2025 | +11019 | −221 | +1600 | +303 | +1857 | +732 | −2589 | −839 | 0 | +7 | +87 | −365 |
| 2026 | −700 | +4886 | −2235 | +65 | −567 | +504 | −1832 | −344 | +19 | +39 | −80 | +104 |

Klíčová pozorování:
- **Momentum** a **breakout** jsou jádro zisku (po +21k), ale momentum whipsawuje v 2022 a 2023.
- **Pairs** ztrácí v každém roce kromě 2025/2026 a v 2021 prodělá −5,2k sám.
- **EMA** udělá 11 581 obchodů za čistých −3,7k; v 2023 prodělá −4,1k. (V baseline V9
  s long-only EMA byla EMA +4,6k — ztráta v V10 jde na vrub znovuzapojeným EMA shortům.)
- **fg** −4,2k, ztrátové ve třech ze čtyř let, kdy se spouští.

## Kill switch — náklad

15 spuštění. Po každém je equity o 30 dní později prakticky beze změny (−0,1 %),
tj. bot 30 dní stojí a v bull marketech 2020–21 (7 killů) propásne rally. Kill switch
je v tomto okně čistý náklad bez měřitelného přínosu.

| Kill | equity v den kill → +30 dní |
|---|---|
| 2020-09-23 | 46 602 → 46 552 (−0,1 %) |
| 2021-04-22 | 52 270 → 52 207 (−0,1 %) |
| 2022-11-09 | 37 335 → 37 296 (−0,1 %) |
| 2025-11-21 | 62 973 → 62 918 (−0,1 %) |
| 2026-10-29 | 63 335 → 63 256 (−0,1 %) |
| … (celkem 15, všechny ≈ −0,1 %) | |

## V11 — co se změnilo a jak si vede

V11 = V10 + **vol-scaled risk management** (TARGET_VOL 0.25, RISK_SCALAR 0.25–1.5,
vol-scaled kill switch místo pevného MAX_DRAWDOWN) + **trendový filtr momentum longů**
(long jen nad vlastní EMA200). Snaha o „nadčasovost": žádné pevné prahy laděné na 2020–2026.

PnL strategií (V11, celkem): momentum **+24 349**, EMA **+22 062**, breakout **+21 872**,
carry +1 481, basis +844, squeeze **−5 700**. Triangular: 0 ziskových dní. Pairs/rsi vypnuty.

| Rok | V11 | SPY | QQQ | BTC |
|---|---|---|---|---|
| 2020 | +85,4 % | +16,2 % | +47,6 % | +302 % |
| 2021 | +19,7 % | +27,0 % | +26,8 % | +59,8 % |
| 2022 | −25,1 % | −19,5 % | −33,1 % | −64,2 % |
| 2023 | +18,0 % | +24,3 % | +53,8 % | +156 % |
| 2024 | +14,2 % | +23,3 % | +24,8 % | +121 % |
| 2025 | +9,6 % | +16,4 % | +20,2 % | −6,3 % |
| 2026 | +28,4 % | +2,3 % | +2,8 % | −47,8 % |

Kill switch: 8× (V10: 15×, ale V11 má delší/vol-scaled prahy). Slabiny V11: (1) squeeze stále
ztrácí, (2) 2021–2025 bot zaostává za SPY — výkon táhnou jen 2020 a 2026, (3) DD −51,8 % je
pro řadu investorů neúnosný. Pozn. k datům: kontrakty futures 2020 už Binance fapi nevrací
(HTTP 400), takže basis nemá 2020; ~70 delistovaných akcií je vynecháno (pre-existující, viz níže).

## Doporučení (návrh na změny)

Cíl: porazit S&P 500 (+116 %) a zlepšit krátkodobé výsledky. Řazeno podle důkazů.
**Upozornění:** vše níže je laděné na 2020–2026 — každá změna musí projít walk-forward /
out-of-sample validací, jinak jde o přefitování.

1. **Odstranit pairs natrvalo.** Přímý PnL záporný v každém běhu historie
   (V1 −7,2k, V4 −7,2k, V9 −5,9k, V10 −6,7k). Žádné samostatné alfa, jen nepřímý
   portfolio efekt — ten se dá získat levněji jinde.
2. **EMA nechat long-only** (config default `EMA_SHORT: false` už to má; V10 ztrátu
   −3,7k způsobil znovuzapojený short leg, který v `v9shorts` sám ztratil −5,0k).
3. **Zmírnit kill switch.** Možnosti k A/B testu: `MAX_DRAWDOWN` −10 % → −15 %,
   nebo `KILL_PAUSE_DAYS` 30 → 10, nebo zavírat jen ztrátové pozice místo všeho.
   Riziko: kill switch je opravdová ochrana ocasu — nesmazat bez testu.
4. **Trendový filtr na momentum longy.** Klasická oprava momentum-crashů: long jen když
   je aktivum nad vlastní EMA200 (short leg už filtr má). Cílí na −3k (2022) a −1,5k (2023).
5. **Koncentrace / leverage pro „velké výsledky za krátko“** — jediné páky jsou
   `MOM_TOP` 3 → 1–2 s vyšší `MOM_ALLOC_PCT`, nebo páka. Každá násobí drawdown
   (Sharpe je jen 0,5). Historicky nejsilnější páka byla šířka univerza (V7), ne páka.
6. **Poctivý kompromis:** bot má edge v krizích, ne v generování výnosu. Nejčistší cesta
   „porazit SPY“ je odříznout dragy (body 1–2) a nechat momentum+breakout dělat práci —
   odhadovaný přínos +15 až +25 pb, což stačí na překonání SPY bez navyšování rizika.
