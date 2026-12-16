// Veřejná data bez API klíčů: Binance (primárně) + CoinGecko (záloha)
const fs = require("fs");
const path = require("path");
const DATA_DIR = path.join(__dirname, "data");

const HOSTS = [
  "https://api.binance.com",
  "https://data-api.binance.vision",
];
const CG_IDS = {
  "BTC/USDT": "bitcoin",
  "ETH/USDT": "ethereum",
  "SOL/USDT": "solana",
  "BNB/USDT": "binancecoin",
  "XRP/USDT": "ripple",
  "BCH/USDT": "bitcoin-cash",
  "LTC/USDT": "litecoin",
  "EOS/USDT": "eos",
  "XTZ/USDT": "tezos",
  "TRX/USDT": "tron",
  "XLM/USDT": "stellar",
};

async function getJSON(url) {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchKlinesBinance(symbol, start, end) {
  const sym = symbol.replace("/", "");
  const startMs = Date.parse(start + "T00:00:00Z");
  const endMs = Date.parse(end + "T00:00:00Z");
  let lastErr = null;
  for (const base of HOSTS) {
    try {
      const rows = [];
      const params = new URLSearchParams({
        symbol: sym, interval: "1d", startTime: startMs, endTime: endMs, limit: 1000,
      });
      while (true) {
        const data = await getJSON(`${base}/api/v3/klines?${params}`);
        if (!data.length) break;
        rows.push(...data);
        const next = data[data.length - 1][0] + 1;
        if (next > endMs) break;
        params.set("startTime", next);
      }
      return rows.map(r => ({
        date: new Date(r[0]).toISOString().slice(0, 10),
        o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5],
      }));
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("binance klines selhaly");
}

async function fetchKlinesCoinGecko(symbol, start, end) {
  const id = CG_IDS[symbol];
  // free tier: ohlc/range max 365 dni na request -> stahovat po ročních oknech
  const rows = [];
  let from = Math.floor(Date.parse(start + "T00:00:00Z") / 1000);
  const to = Math.floor(Date.parse(end + "T00:00:00Z") / 1000);
  while (from < to) {
    const w = Math.min(from + 365 * 86400, to);
    const data = await getJSON(
      `https://api.coingecko.com/api/v3/coins/${id}/ohlc/range?vs_currency=usd&from=${from}&to=${w}`
    );
    rows.push(...data);
    from = w + 86400;
    await sleep(1500);
  }
  return rows.map(r => ({
    date: new Date(r[0]).toISOString().slice(0, 10),
    o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: 0,
  }));
}

async function fetchStockStooq(symbol, start, end) {
  const d1 = start.replace(/-/g, "");
  const d2 = end.replace(/-/g, "");
  const url = `https://stooq.com/q/d/l/?s=${symbol.toLowerCase()}.us&d1=${d1}&d2=${d2}&i=d`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  const lines = text.trim().split("\n");
  if (lines.length < 2) throw new Error("prazdna data");
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i].split(",");
    if (p.length < 5 || !p[0]) continue;
    rows.push({ date: p[0], o: +p[1], h: +p[2], l: +p[3], c: +p[4], v: +(p[5] || 0) });
  }
  return rows;
}

async function fetchStockYahoo(symbol, start, end) {
  const from = Math.floor(Date.parse(start + "T00:00:00Z") / 1000);
  const to = Math.floor(Date.parse(end + "T00:00:00Z") / 1000);
  const j = await getJSON(
    `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?period1=${from}&period2=${to}&interval=1d`
  );
  if (!j.chart || !j.chart.result || !j.chart.result.length) throw new Error("yahoo: chybna odpoved");
  const r = j.chart.result[0];
  const q = r.indicators.quote[0];
  const rows = [];
  for (let i = 0; i < r.timestamp.length; i++) {
    if (q.close[i] === null) continue;
    rows.push({
      date: new Date(r.timestamp[i] * 1000).toISOString().slice(0, 10),
      o: q.open[i], h: q.high[i], l: q.low[i], c: q.close[i], v: q.volume[i] || 0,
    });
  }
  return rows;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// FX kurzy (denní close) z Yahoo pro přepočet zahraničních akcií na USD
async function getFx(symbols, start, end) {
  const endPrev = new Date(Date.parse(end) - 3 * 86400000).toISOString().slice(0, 10);
  const startMax = new Date(Date.parse(start) + 3 * 86400000).toISOString().slice(0, 10);
  const out = {};
  for (const s of symbols) {
    const f = path.join(DATA_DIR, `fx_${s.replace(/[^A-Za-z0-9]/g, "")}.json`);
    let rows = null;
    if (fs.existsSync(f)) {
      const cached = JSON.parse(fs.readFileSync(f, "utf8"));
      if (cached.length && cached[0].date <= startMax && cached[cached.length - 1].date >= endPrev) rows = cached;
    }
    if (!rows || !rows.length) {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const r = await fetchStockYahoo(s, start, end);
          if (r.length) { rows = r; break; }
        } catch (e) {
          await sleep(600 * (attempt + 1));
        }
      }
      if (rows && rows.length) fs.writeFileSync(f, JSON.stringify(rows));
    }
    out[s] = rows || [];
    await sleep(200);
  }
  return out;
}

// Akcie/ETF: Yahoo primárně (split-adjusted), Stooq jen jako záloha pro US tickery.
// Při hromadném stahování jsou nutné pauzy mezi požadavky a retry (Yahoo rate limituje).
async function getStockPrices(symbols, start, end) {
  // tolerance 3 dny: poslední svíčka je páteční a END může být víkend.
  // POZOR: nevyžadujeme cached[0].date <= start — IPO/spin-offy (např. DTG.DE, ENR.DE)
  // mají data legitimně až od data vstupu na burzu, první svíčka tak může být mnohem pozdější.
  const endPrev = new Date(Date.parse(end) - 3 * 86400000).toISOString().slice(0, 10);
  const out = {};
  for (const s of symbols) {
    const f = path.join(DATA_DIR, `klines_${s.replace("/", "")}.json`);
    let rows = null;
    if (fs.existsSync(f)) {
      const cached = JSON.parse(fs.readFileSync(f, "utf8"));
      if (cached.length && cached[cached.length - 1].date >= endPrev) {
        rows = cached.filter(r => r.date >= start && r.date < end);
      }
    }
    if (!rows || !rows.length) {
      let err = new Error("bez dat");
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const r = await fetchStockYahoo(s, start, end);
          if (r.length) { rows = r; break; }
          err = new Error("prazdna data");
          break; // symbol existuje, ale nemá historii -> dál nezkoušet
        } catch (e) {
          err = e;
          const status = String(e.message);
          // delisted/neexistuje (404/400) i chyba připojení (fetch failed) -> dál nezkoušet
          if (status.includes("404") || status.includes("400") || status.includes("fetch failed")) break;
          // 403/429 = rate limit -> delší pauza, jinak krátký backoff
          const wait = (status.includes("403") || status.includes("429")) ? 6000 : 1200 * (attempt + 1);
          await sleep(wait);
        }
      }
      if (!rows && !s.includes(".") && !String(err.message).includes("404") && !String(err.message).includes("fetch failed")) {
        try {
          const r = await fetchStockStooq(s, start, end);
          if (r.length) rows = r;
          else err = new Error("prazdna data");
        } catch (e) { err = e; }
      }
      if (rows && rows.length) {
        fs.writeFileSync(f, JSON.stringify(rows));
      } else {
        console.log(`  ${s}: nedostupne (${err.message}) — vynechano`);
      }
      await sleep(1000); // šetrnost k veřejným API — pauza jen po síťovém požadavku
    }
    out[s] = rows || [];
  }
  return out;
}

async function getPrices(symbols, start, end) {
  const endPrev = new Date(Date.parse(end) - 86400000).toISOString().slice(0, 10);
  const out = {};
  for (const s of symbols) {
    const f = path.join(DATA_DIR, `klines_${s.replace("/", "")}.json`);
    let rows = null;
    if (fs.existsSync(f)) {
      const cached = JSON.parse(fs.readFileSync(f, "utf8"));
      if (cached.length && cached[0].date <= start && cached[cached.length - 1].date >= endPrev) {
        rows = cached.filter(r => r.date >= start && r.date < end);
      }
    }
    if (!rows) {
      try {
        rows = await fetchKlinesBinance(s, start, end);
      } catch (e) {
        console.log(`  Binance nedostupná pro ${s} (${e.message}) -> CoinGecko`);
        rows = await fetchKlinesCoinGecko(s, start, end);
      }
      fs.writeFileSync(f, JSON.stringify(rows));
    }
    out[s] = rows;
  }
  // sjednocení datové osy (ffill chybějících dní)
  return alignPrices(out, symbols);
}

function alignPrices(pricesObj, symbols) {
  const allDates = [...new Set(symbols.flatMap(s => pricesObj[s].map(r => r.date)))].sort();
  for (const s of symbols) {
    const m = new Map(pricesObj[s].map(r => [r.date, r]));
    let last = null;
    pricesObj[s] = allDates.map(d => {
      const r = m.get(d);
      if (r) { last = r; return r; }
      if (!last) return { date: d, o: null, h: null, l: null, c: null, v: 0 };
      return { ...last, date: d };
    });
  }
  return pricesObj;
}

async function getFunding(symbol) {
  const sym = symbol.replace("/", "");
  const f = path.join(DATA_DIR, `funding_${sym}.json`);
  const nowPrev = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  if (fs.existsSync(f)) {
    const cached = JSON.parse(fs.readFileSync(f, "utf8"));
    if (cached.length && cached[0].date <= "2019-12-02" && cached[cached.length - 1].date >= nowPrev) return cached;
  }
  // celá historie od 2019-12, po 120denních oknech (limit endpointu je 1000 záznamů)
  let lastErr = null;
  for (const base of ["https://fapi.binance.com", "https://data-api.binance.vision"]) {
    try {
      const byDay = {};
      let winStart = Date.parse("2019-12-01T00:00:00Z");
      const endMs = Date.now();
      while (winStart < endMs) {
        const winEnd = Math.min(winStart + 120 * 86400000, endMs);
        const data = await getJSON(
          `${base}/fapi/v1/fundingRate?symbol=${sym}&startTime=${winStart}&endTime=${winEnd}&limit=1000`
        );
        for (const r of data) {
          const d = new Date(r.fundingTime).toISOString().slice(0, 10);
          (byDay[d] = byDay[d] || []).push(+r.fundingRate);
        }
        winStart = winEnd + 1;
      }
      const rows = Object.entries(byDay)
        .map(([date, rates]) => ({ date, rate: rates.reduce((a, b) => a + b, 0) / rates.length }))
        .sort((a, b) => a.date.localeCompare(b.date));
      if (!rows.length) throw new Error("prazdna data");
      fs.writeFileSync(f, JSON.stringify(rows));
      return rows;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("funding nedostupný");
}

// Kvartální (dated) futures z Binance fapi, např. BTCUSDT_260925
async function fetchFuturesKlines(sym, start, end) {
  const bin = sym.replace("/", "").replace(":", "_");
  const startMs = Date.parse(start + "T00:00:00Z");
  const endMs = Date.parse(end + "T00:00:00Z");
  let lastErr = null;
  for (const base of ["https://fapi.binance.com", "https://data-api.binance.vision"]) {
    try {
      const rows = [];
      const params = new URLSearchParams({
        symbol: bin, interval: "1d", startTime: startMs, endTime: endMs, limit: 1000,
      });
      while (true) {
        const data = await getJSON(`${base}/fapi/v1/klines?${params}`);
        if (!data.length) break;
        rows.push(...data);
        const next = data[data.length - 1][0] + 1;
        if (next > endMs) break;
        params.set("startTime", next);
      }
      return rows.map(r => ({
        date: new Date(r[0]).toISOString().slice(0, 10),
        o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5],
      }));
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("futures klines nedostupné");
}

// Bybit spot klines (druhá burza pro cross-exchange), po 350denních oknech
async function fetchBybitKlines(symbol, start, end) {
  const sym = symbol.replace("/", "");
  const startMs = Date.parse(start + "T00:00:00Z");
  const endMs = Date.parse(end + "T00:00:00Z");
  const rows = [];
  let s = startMs;
  while (s < endMs) {
    const w = Math.min(s + 350 * 86400000, endMs);
    const j = await getJSON(
      `https://api.bybit.com/v5/market/kline?category=spot&symbol=${sym}&interval=D&start=${s}&end=${w}&limit=1000`
    );
    if (!j.result || !j.result.list) throw new Error("Bybit: chybná odpověď");
    rows.push(...j.result.list);
    s = w + 86400000;
  }
  return rows
    .map(r => ({
      date: new Date(+r[0]).toISOString().slice(0, 10),
      o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5],
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function cachePath(key) {
  return path.join(DATA_DIR, `klines_${key.replace(/[/:]/g, "_")}.json`);
}

function cacheLoad(key, start, end) {
  const f = cachePath(key);
  if (!fs.existsSync(f)) return null;
  const endPrev = new Date(Date.parse(end) - 86400000).toISOString().slice(0, 10);
  const cached = JSON.parse(fs.readFileSync(f, "utf8"));
  // nevyžadujeme cached[0].date <= start — páry/aktiva s pozdějším startem (IPO, nové páry)
  if (cached.length && cached[cached.length - 1].date >= endPrev) {
    return cached.filter(r => r.date >= start && r.date < end);
  }
  return null;
}

async function getFutures(syms, start, end) {
  // kontrakty končí expirací (před END) a začínají až krátce před ní (listing),
  // takže cache je platná, když je neprázdná — historie kontraktu se nemění
  const out = {};
  for (const sym of syms) {
    const f = cachePath(sym);
    let rows = null;
    if (fs.existsSync(f)) {
      const cached = JSON.parse(fs.readFileSync(f, "utf8"));
      if (cached.length) {
        rows = cached.filter(r => r.date >= start && r.date < end);
      }
    }
    if (!rows) {
      try {
        rows = await fetchFuturesKlines(sym, start, end);
      } catch (e) {
        console.log(`  Futures ${sym} nedostupné (${e.message})`);
        continue;
      }
      fs.writeFileSync(cachePath(sym), JSON.stringify(rows));
    }
    out[sym] = rows;
  }
  return out;
}

async function getBybit(symbols, start, end) {
  const out = {};
  for (const s of symbols) {
    const key = `${s}@bybit`;
    let rows = cacheLoad(key, start, end);
    if (!rows) {
      try {
        rows = await fetchBybitKlines(s, start, end);
      } catch (e) {
        console.log(`  Bybit nedostupný pro ${s} (${e.message})`);
        continue;
      }
      fs.writeFileSync(cachePath(key), JSON.stringify(rows));
    }
    out[key] = rows;
  }
  return out;
}

async function getCrossPairs(pairs, start, end) {
  const out = {};
  const endPrev = new Date(Date.parse(end) - 86400000).toISOString().slice(0, 10);
  for (const p of pairs) {
    const bin = p.replace("/", "");
    let rows = cacheLoad(p, start, end);
    if (!rows) {
      try {
        // test existence páru (neexistující symbol vrací chybu)
        await getJSON(`https://api.binance.com/api/v3/klines?symbol=${bin}&interval=1d&limit=1`);
        rows = await fetchKlinesBinance(p, start, end);
      } catch (e) {
        continue; // pár neexistuje / nedostupný
      }
      fs.writeFileSync(cachePath(p), JSON.stringify(rows));
    }
    // vyřadit páry, které nepokrývají celé období (např. delisting)
    if (rows.length && rows[rows.length - 1].date >= endPrev) out[p] = rows;
    else console.log(`  Pár ${p} vynechán (data jen do ${rows[rows.length - 1]?.date || "?"})`);
  }
  return out;
}

// Crypto Fear & Greed Index (alternative.me, celá historie)
async function getFearGreed() {
  const f = path.join(DATA_DIR, "feargreed.json");
  const nowPrev = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  if (fs.existsSync(f)) {
    const cached = JSON.parse(fs.readFileSync(f, "utf8"));
    if (cached.length && cached[0].date <= "2020-01-01" && cached[cached.length - 1].date >= nowPrev) return cached;
  }
  const j = await getJSON("https://api.alternative.me/fng/?limit=0&format=json");
  if (!j.data || !j.data.length) throw new Error("fng: chybná odpověď");
  const rows = j.data
    .map(r => ({ date: new Date(+r.timestamp * 1000).toISOString().slice(0, 10), value: +r.value }))
    .sort((a, b) => a.date.localeCompare(b.date));
  fs.writeFileSync(f, JSON.stringify(rows));
  return rows;
}

module.exports = { getPrices, getStockPrices, getFx, getFunding, getFutures, getBybit, getCrossPairs, getFearGreed, alignPrices };
