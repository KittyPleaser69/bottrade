# V11 — roční rozbor: co způsobilo propady a jak je zlepšit

Autor: kolaborator (16. 12. 2026). Zdroj: `output_v11/equity.csv` (equity křivka)
a `output_v11/trades.csv` (6643 uzavřených obchodů). Cíl: vysvětlit neideální roční
výsledky V11 (hlavně propady) a navrhnout principiální zlepšení — ne ladění na míru
2020–2026, každá změna musí projít walk-forward validací.

## PnL strategií po rocích (realizované, USDT)

| Rok | basis | breakout | carry | ema | momentum | riskshock | squeeze | ∑ |
|---|---|---|---|---|---|---|---|---|
| 2020 | 0 | +3065 | +219 | −1341 | +12678 | +346 | +864 | +15832 |
| 2021 | +27 | +18444 | +666 | +11179 | −5906 | +252 | −3457 | +21204 |
| 2022 | +168 | −6357 | −9 | −3150 | −4443 | −1558 | −3069 | −18418 |
| 2023 | +78 | +1120 | +114 | +686 | +68 | +690 | +636 | +3391 |
| 2024 | +612 | +6283 | +274 | −4278 | +5268 | +472 | +240 | +8871 |
| 2025 | +108 | +674 | +147 | +4119 | −2196 | −993 | +975 | +2834 |
| 2026 | −149 | −1356 | +69 | +14847 | +18881 | −311 | −1890 | +30091 |
| **∑** | +844 | +21872 | +1481 | +22062 | +24349 | −1102 | −5700 | |

Počty obchodů: basis 23, breakout 122, carry 34, ema 6167, momentum 142,
riskshock 39, squeeze 116. Pozn.: realizované PnL ≠ roční výnos z equity křivky —
rozdíl tvoří otevřené pozice přes přelom roku a funding/poplatky na otevřených pozicích.

## Klíčová zjištění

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

Kalendářní roky tento propad maskují: 2021 ukazuje +19,7 %, protože leden–duben 2021
byl silný, ale od květnového krypto krachu (BTC 63k → 30k) jede bot dolů souvisle přes
celý 2022 (kalendářně −25,1 %) až na dno v lednu 2023. Plné zotavení equity nastalo až
v dubnu 2026 — tedy **5 let pod předchozím maximem**. To je reálná zkušenost investora
a je tvrdší, než naznačuje tabulka ročních výnosů.

### 2. 2022 = plošná beta ztráta, ne chyba jedné strategie

V roce 2022 ztrácí *všechny* směrové strategie: breakout −6,4k, momentum −4,4k,
ema −3,2k, squeeze −3,1k, riskshock −1,6k. Arbitrážní nohy (carry/basis) jsou neutrální
(+0,2k). To je krypto+akciová beta v medvědím roce (BTC −64 %, QQQ −33 %), nikoli bug.

Ale dvě věci stojí za zdůraznění:
- Bot ztratil −25 % vs SPY −19,5 % — **v 2022 byl horší než index**, protože držel
  koncentrované krypto longy s pákou (RISK_SCALAR až 1,5×).
- Short noha (breakout −6,4k) v 2022 nevydělala — bear-market rallye ji whipsawovaly.
  Shorty tedy v tomto okně *nejsou* funkční hedge.

### 3. Momentum: největší zisk, ale i 18 z 20 největších ztrát

18 z 20 největších ztrátových obchodů jsou **momentum longy** (celkem −36,2k).
Jsou koncentrované v korejských/tchajwanských/HK akciích a kryptu — tituly s explozivním
90denním výnosem, které do měsíce mean-revertují (koupí vrchol, prodají po propadu):

- 000500.KS −4,8k · 006110.KS −2,4k · AVIO.MI −2,4k · XRP/USDT −3,0k (2020) ·
  BCH/USDT −2,6k · 011070.KS −1,8k · XLM/XTZ −3,6k (2025) …

PnL momenta podle třídy aktiv:

| Třída | PnL | Obchody |
|---|---|---|
| Korea | +16132 | 67 |
| Taiwan | +11242 | 10 |
| US akcie | +3587 | 13 |
| EU/Asie | +897 | 21 |
| HK | −1857 | 13 |
| **krypto** | **−5651** | 18 |

Dva závěry:
- **Krypto momentum je čistě ztrátové** (−5,7k) — trendový filtr (long jen nad EMA200)
  krypto whipsawy nezachránil.
- Momentum je extrémně koncentrované: zisk i ztráta stojí na hrstce volatilních
  korejských/tchajwanských titulů. Roční whipsaw je vidět v 2021 (−5,9k), 2022 (−4,4k)
  a 2025 (−2,2k).

### 4. Squeeze je trvale ztrátový (−5,7k)

Záporný ve třech ze sedmi let (2021 −3,5k, 2022 −3,1k, 2026 −1,9k) a celkem −5,7k —
stejně jako v V10. Bez samostatného alfa; kandidát na odstranění.

### 5. Vol-scaled kill switch (V11) propad prohloubil, ne zmírnil

| Běh | Kill switch | Počet killů | Max DD |
|---|---|---|---|
| V10 | pevný MAX_DRAWDOWN −10 % | 15 | −40,6 % |
| V11 | vol-scaled (KILL_DD_MIN 0,15 / MAX 0,35) | 8 | −51,8 % |

Mechanismus je **pro-cyklický**: v krizi realizovaná volatilita roste → práh se rozšíří
(až k −35 %) → bot snese hlubší propad, než zabije. V květnu 2021 (vol spike) práh
vyletěl vzhůru a bot držel ztrátové krypto longy celou cestu dolů. Návratnost V11 (+215 %)
jde z velké části na vrub této vyšší tolerance rizika plus páky — drawdown se škáloval
téměř proporcionálně (−40,6 % → −51,8 %).

## Návrhy na zlepšení (principiální, řazeno podle důkazů)

1. **Vypnout squeeze.** Důkaz: −5,7k celkem, záporný 3/7 let, shodně v V10 i V11.
   Očekávaný efekt: odstraní drag z 2021/2022/2026 bez ztráty měřitelného alfa. Nízké riziko.
2. **Opravit momentum whipsaw** (tři páky, testovat izolovaně):
   - vyřadit krypto z momentum univerza (čistě −5,7k), nebo
   - omezit univerzum na likvidní velké tituly (odstraní malé KS/HK/TW s explozivními
     výnosy, které stojí za 18/20 největších ztrát), nebo
   - volatilitou vážený ranking místo čistého 90denního výnosu (kupuje méně „přehřátá" aktiva).
   Riziko: momentum je zároveň největší zdroj zisku (+24,3k) — nelze škrtnout bez testu.
3. **Kill switch zkontra-cyklit a zpřísnit** (přímá páka na −51,8 % DD):
   - `KILL_DD_MIN` 0,15 → 0,10 (dřívější zásah v krizi) a/nebo
   - `RISK_SCALAR_MAX` 1,5 → 1,0–1,2 (méně páky) a/nebo
   - obrátit směr vol-scalingu: ve vysoké volatilitě práh *snížit* (ochrana ocasu),
     ne zvýšit (tolerance). Současná podoba je procyklická.
   Trade-off: nižší celkový výnos.
4. **Zkrátit kill pause** (`KILL_PAUSE_DAYS` 30 → 10–15): 8 killů × 30 dní = 240 dní stání;
   v bull 2020–21 (7 killů) to ořezává výnos a oddaluje zotavení. Riziko: oslabí ochranu.
   A/B test.

## Poctivý verdikt

Propady nejsou bugy. Jsou to tři věci: (a) krypto beta z medvěda 2021–2022 (neodstranitelná
bez vzdání se výnosu), (b) momentum chasing volatilních asijských titulů a krypta,
(c) procyklický kill switch zavedený v V11. Nejlevnější opravy — squeeze ven, kill switch
kontra-cyklicky + `KILL_DD_MIN` 0,10, krypto ven z momenta — by měly DD stáhnout k ~−35–40 %
při zachování většiny výnosu; přesné číslo vyžaduje nový běh. Žádná z nich neudělá z bota
„automat na peníze" — zůstává zmírňovačem krizí, jehož jediný obhajitelný skill je řízení
ocasu, ne generování alfa.
