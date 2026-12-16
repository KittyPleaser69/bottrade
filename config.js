// Globální univerzum akcií/ETF:
//  - S&P 500 k 2020-01-01 (historické složení indexu, nikoli dnešní — bez survivorship biasu,
//    zahrnuje i později delistované/krachující tituly; viz sp500.js)
//  - zahraniční indexy dle složení z Wikipedie: DAX 40, CAC 40, AEX 25, FTSE 100, SMI 20,
//    IBEX 35, FTSE MIB 40, OMX C25, Nikkei 225, Hang Seng, KOSPI 200, Nifty 50, S&P/ASX 50,
//    Taiwan (3 tituly) + regionální ETF; viz foreign.js
//  - lokální měny se přepočítávají na USD (FX_MAP) a za každou konverzi se platí FX poplatek (FX_FEE_PCT)
const SP500 = require("./sp500");
const GLOBAL_STOCKS = require("./foreign");
// SPY/QQQ: benchmarková ETF (bear brána, BO/SQ univerza) — nejsou ve složení S&P 500,
// přidána záměrně jako reprezentace trhu (žádný hindsight: existovala dávno před 2020)
const STOCK_ASSETS = [...new Set([...SP500, ...GLOBAL_STOCKS, "SPY", "QQQ"])];

// Krypto univerzum = top-10 podle market capu k 31.12.2019 (archiv CoinMarketCap přes Wayback
// Machine — žádný hindsight: SOL v lednu 2020 neexistoval). Vyřazen Tether (stablecoin, #4)
// a BSV (delisting z Binance 4/2019, #9) -> top-10: BTC ETH XRP BCH LTC EOS BNB XTZ TRX XLM.
const CRYPTO = ["BTC/USDT", "ETH/USDT", "XRP/USDT", "BCH/USDT", "LTC/USDT", "EOS/USDT", "BNB/USDT", "XTZ/USDT", "TRX/USDT", "XLM/USDT"];

module.exports = {
  // Kapitál a období
  START_CAPITAL: 30000,          // vyčleněná virtuální část (USDT)
  DATA_START: "2019-01-01",      // warmup dat (rok před startem)
  TRADE_START: "2020-01-01",     // bot začíná obchodovat
  END: "2026-12-15",             // konec simulace (exkluzivně)

  SYMBOLS: CRYPTO,
  STOCK_ASSETS,

  // EMA cross
  EMA_FAST: 50,
  EMA_SLOW: 200,
  ADX_PERIOD: 14,
  ADX_MIN: 20,
  EMA_ASSETS: [...new Set(["BTC/USDT", "ETH/USDT", ...STOCK_ASSETS])],
  EMA_ALLOC_PCT: 0.06 * 22 / (STOCK_ASSETS.length + 2), // % kapitálu na aktivum — škálováno na velikost
                                 // univerza (zachovává celkovou expozici EMA strategie z V7: 6 % × 22 aktiv;
                                 // bez škálování EMA signály vyhladoví hotovost — viz V8)
  EMA_STOP_PCT: -0.10,
  EMA_SHORT: false,              // short na death cross se neosvědčil (whipsawy v bear rally)
  EMA_SHORT_STOP_PCT: 0.10,      // stop nad vstupem pro short

  // Pairs trading (univerzum: krypto + akcie) — historicky ztrátové, zkouší se znovu na poctivém univerzu
  PAIR_ENABLED: false,
  PAIR_UNIVERSE: ["BTC/USDT", "ETH/USDT", "XRP/USDT", "BCH/USDT", "LTC/USDT", "BNB/USDT", "TRX/USDT", "XLM/USDT", "SPY", "QQQ", "AAPL", "MSFT", "NVDA", "AMZN"],
  PAIR_SELECT_WINDOW: 365,
  PAIR_MAX: 3,
  PAIR_PVALUE: 0.05,
  PAIR_Z_ENTRY: 2.0,
  PAIR_Z_STOP: 3.5,
  PAIR_TIME_STOP: 90,
  PAIR_SLEEVE_PCT: 0.15,
  PAIR_Z_WINDOW: 60,
  PAIR_RESELECT_DAYS: 365,       // roční převýběr párů

  // Funding carry
  CARRY_SLEEVE_PCT: 0.10,
  CARRY_ASSET: "BTC/USDT",
  CARRY_FUND_THRESHOLD: 0.00004,
  CARRY_LOOKBACK: 3,

  // Basis trade (kvartální futures) — kontrakty generuje simulate.js
  BASIS_ASSET: "BTC/USDT",
  BASIS_CONTRACTS: [],
  BASIS_ALLOC_PCT: 0.10,         // celkem (půl na nohu)
  BASIS_MIN_ANN: 0.05,           // min. anualizovaná báze 5 %
  BASIS_MIN_DAYS: 20,            // nevstupovat těsně před expirací

  // RSI mean reversion
  RSI_ENABLED: false,            // vypnuto: 12-15 obchodů za 7 let, zanedbatelný přínos
  RSI_ASSETS: ["BTC/USDT", "ETH/USDT", "SPY", "QQQ"],
  RSI_PERIOD: 14,
  RSI_BUY: 30,
  RSI_SELL: 55,
  RSI_ALLOC_PCT: 0.06,
  RSI_STOP_PCT: -0.08,

  // Donchian breakout (trend) — V8 ukázal, že rozšíření BO aktiv nepomáhá (kontence o hotovost),
  // proto zůstává úzká sada (SOL nahrazen XRP — SOL v 2020 neexistoval)
  BO_ASSETS: ["BTC/USDT", "ETH/USDT", "XRP/USDT", "SPY", "QQQ", "NVDA"],
  BO_ENTRY: 55,
  BO_EXIT: 20,
  BO_ALLOC_PCT: 0.06,
  BO_STOP_PCT: -0.10,
  BO_SHORT: true,                // breakdown pod 55d low -> short
  BO_SHORT_STOP_PCT: 0.10,       // stop nad vstupem pro short
  BO_SHORT_ALLOC_PCT: 0.04,      // menší alokace než long

  // Momentum rotace (měsíčně) — univerzum: krypto top-10/2019 + S&P 500 (2020) + zahraniční indexy + ETF
  MOM_ASSETS: [...new Set([...CRYPTO, ...STOCK_ASSETS])],
  MOM_LOOKBACK: 90,
  MOM_TOP: 3,
  MOM_ALLOC_PCT: 0.075,
  MOM_SHORT: false,              // shorty se u momentum neosvědčily (měsíční držení bez trendu)
  MOM_BOTTOM: 2,
  MOM_SHORT_MIN_RET: -0.05,      // short jen při výnosu pod -5 %/90 dní
  MOM_SHORT_ALLOC_PCT: 0.05,
  MOM_SHORT_ASSETS: ["SPY", "QQQ", "AAPL", "MSFT", "NVDA", "AMZN"],  // short jen akcie/ETF
  MOM_SHORT_STOP_PCT: 0.10,      // stop nad vstupem pro short

  // Triangular arbitráž (skener cyklů na jedné burze) — páry mezi kryptem top-10/2019;
  // páry, které na Binance neexistují nebo nepokrývají celé období, getCrossPairs sám vyřadí
  TRI_PAIRS: ["ETH/BTC", "XRP/BTC", "BCH/BTC", "LTC/BTC", "EOS/BTC", "BNB/BTC", "XTZ/BTC", "TRX/BTC", "XLM/BTC",
    "XRP/ETH", "BCH/ETH", "LTC/ETH", "EOS/ETH", "BNB/ETH", "TRX/ETH", "XLM/ETH",
    "XRP/BNB", "BCH/BNB", "LTC/BNB", "EOS/BNB", "TRX/BNB", "XLM/BNB", "XTZ/BNB"],
  TRI_ALLOC_PCT: 0.04,
  TRI_MIN_PROFIT: 0.005,         // minimální zisk cyklu po započtení poplatků

  // Fear & Greed (psychologie trhu — kontrarián)
  FG_ENABLED: false,             // zkouší se znovu na poctivém univerzu
  FG_ASSETS: ["BTC/USDT", "ETH/USDT"],
  FG_BUY: 25,                    // extrémní strach -> nákup dipu
  FG_SELL: 55,                   // neutralizace -> výstup
  FG_ALLOC_PCT: 0.06,
  FG_STOP_PCT: -0.10,
  FG_COOLDOWN_DAYS: 10,

  // Bollinger squeeze (stlačená volatilita -> očekávání velkého pohybu)
  SQ_ASSETS: ["BTC/USDT", "ETH/USDT", "XRP/USDT", "QQQ", "NVDA"],
  SQ_PERIOD: 20,
  SQ_PCTL: 0.15,                 // šířka pásem v nejnižších 15 % posledních 180 dní
  SQ_EXIT_PCTL: 0.80,            // výstup, když se volatilita uvolní
  SQ_MOM: 50,
  SQ_MOM_MIN: 0.03,              // minimální momentum pro směr
  SQ_ALLOC_PCT: 0.05,
  SQ_SHORT_ALLOC_PCT: 0.03,
  SQ_STOP_PCT: -0.08,
  SQ_SHORT_STOP_PCT: 0.08,
  SQ_TIME_STOP: 40,

  // Risk shock (spillover akcie -> krypto) — obrana pro stress testy 2022/2026
  RS_ENABLED: true,
  RS_SHOCK_ASSET: "SPY",
  RS_SHOCK_WINDOW: 5,
  RS_SHOCK_RET: -0.05,           // SPY -5 % za 5 dní -> odrizikovat krypto
  RS_BLOCK_DAYS: 10,
  RS_CATCH_EQ: 0.02,             // SPY +2 % za 20 dní
  RS_CATCH_CRYPTO: -0.03,        // BTC -3 % za 20 dní -> doháněcí long
  RS_CATCH_ALLOC_PCT: 0.05,
  RS_CATCH_DAYS: 20,

  // Sezónnost (bot se učí z minulých let walk-forward)
  SEAS_ENABLED: false,           // zkouší se znovu na poctivém univerzu
  SEAS_ASSETS: ["BTC/USDT", "ETH/USDT", "SPY", "QQQ"],
  SEAS_MIN_YEARS: 3,
  SEAS_WIN_RATE: 0.667,          // alespoň 2/3 zelených měsíců
  SEAS_ALLOC_PCT: 0.05,
  SEAS_STOP_PCT: -0.06,

  // Meta-alokátor (bot škáluje metody podle 90denního PnL)
  META_WINDOW: 90,
  META_TIER_BAD: -0.02,          // pod -2 % equity -> 30 %
  META_SCALE_OK: 1.0,
  META_SCALE_BAD: 0.6,
  META_SCALE_TERRIBLE: 0.3,

  // FX: zahraniční akcie jsou v lokálních měnách -> přepočet na USD denními kurzy Yahoo.
  // mult = násobit kurzem (kotace USD za jednotku měny), jinak dělit.
  FX_MAP: {
    DE: { pair: "EURUSD=X", mult: true }, PA: { pair: "EURUSD=X", mult: true },
    AS: { pair: "EURUSD=X", mult: true }, MI: { pair: "EURUSD=X", mult: true },
    MC: { pair: "EURUSD=X", mult: true },
    L:  { pair: "GBPUSD=X", mult: true },
    SW: { pair: "USDCHF=X", mult: false },
    CO: { pair: "USDDKK=X", mult: false },
    T:  { pair: "USDJPY=X", mult: false },
    TW: { pair: "USDTWD=X", mult: false },
    KS: { pair: "USDKRW=X", mult: false },
    HK: { pair: "USDHKD=X", mult: false },
    NS: { pair: "USDINR=X", mult: false },
    AX: { pair: "AUDUSD=X", mult: true },
  },
  FX_FEE_PCT: 0.002,             // náklad na konverzi měny (20 bps na každou konverzi — vstup i výstup)

  // Náklady
  FEE_SPOT: 0.0010,
  FEE_PERP: 0.0005,
  SLIPPAGE: 0.0005,

  // Risk limity
  DAILY_LOSS_LIMIT: -0.015,
  MAX_DRAWDOWN: -0.10,           // (V11: nahrazeno vol-scaled kill switchem, viz KILL_*)
  KILL_PAUSE_DAYS: 30,           // po kill switchi pauza, pak pokračování

  // V11 — nadčasový risk management (vol-scaled, bez pevných prahů):
  //  - pozice se škálují vůči cílové volatilitě portfolia (v krizi menší, v klidu větší)
  //  - kill switch spouští při drawdownu úměrném realizované volatilitě, ne pevných -10 %
  TARGET_VOL: 0.25,              // cílová anualizovaná volatilita portfolia
  VOL_LOOKBACK: 20,              // okno realizované volatility (dny)
  RISK_SCALAR_MIN: 0.25,         // dolní mez škálování pozic
  RISK_SCALAR_MAX: 1.5,          // horní mez škálování pozic
  KILL_VOL_MULT: 1.0,            // kill při drawdownu > 1.0 × realizovaná vol
  KILL_DD_MIN: 0.15,             // dolní mez kill thresholdu
  KILL_DD_MAX: 0.35,             // horní mez kill thresholdu
  MOM_TREND_FILTER: true,        // momentum long jen nad vlastní EMA200 (ochrana proti momentum-crashům)

  // Shorty — jen v potvrzeném downtrendu (EMA200 musí klesat)
  SHORT_TREND_DAYS: 20,
  SQ_SHORT: true,                // squeeze short (podléhá bear bráně)

  // Bear brána: shorty jen v globálním bear režimu (BEAR_MODE="or" = alespoň jeden pod EMA200)
  BEAR_GATE: true,               // V5 vs V6 A/B: bráněné shorty přidaly +6,5 pb výnosu
  BEAR_EMA: 200,
  BEAR_ASSETS: ["SPY", "BTC/USDT"],
  BEAR_MODE: "or",
};
