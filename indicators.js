// Indikátory počítané jen z minulých dat (bez lookaheadu), odolné vůči chybějícím hodnotám

function ema(values, n) {
  const k = 2 / (n + 1);
  const out = [];
  let prev = null;
  for (const v of values) {
    if (!Number.isFinite(v)) { out.push(prev === null ? null : prev); continue; }
    prev = prev === null ? v : v * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

// Wilderův ADX
function adx(highs, lows, closes, period = 14) {
  const out = [];
  const a = 1 / period;
  let atr = null, pdm = null, mdm = null, dxSmooth = null, prevClose = null;
  for (let i = 0; i < closes.length; i++) {
    const h = highs[i], l = lows[i], c = closes[i];
    if (!Number.isFinite(h + l + c)) {
      out.push(null); atr = null; pdm = null; mdm = null; dxSmooth = null; prevClose = null;
      continue;
    }
    const upMove = prevClose !== null ? h - highs[i - 1] : 0;
    const downMove = prevClose !== null ? lows[i - 1] - l : 0;
    const plusDM = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDM = downMove > upMove && downMove > 0 ? downMove : 0;
    const tr = prevClose === null ? h - l : Math.max(h - l, Math.abs(h - prevClose), Math.abs(l - prevClose));
    prevClose = c;
    atr = atr === null ? tr : tr * a + atr * (1 - a);
    pdm = pdm === null ? plusDM : plusDM * a + pdm * (1 - a);
    mdm = mdm === null ? minusDM : minusDM * a + mdm * (1 - a);
    const pdi = atr > 0 ? (100 * pdm) / atr : 0;
    const mdi = atr > 0 ? (100 * mdm) / atr : 0;
    const dx = pdi + mdi > 0 ? (100 * Math.abs(pdi - mdi)) / (pdi + mdi) : 0;
    dxSmooth = dxSmooth === null ? dx : dx * a + dxSmooth * (1 - a);
    out.push(dxSmooth);
  }
  return out;
}

// y = a + b*x
function ols(y, x) {
  const n = y.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i]; sy += y[i]; sxx += x[i] * x[i]; sxy += x[i] * y[i];
  }
  const denom = n * sxx - sx * sx;
  const b = denom !== 0 ? (n * sxy - sx * sy) / denom : 0;
  const a = (sy - b * sx) / n;
  const resid = y.map((yi, i) => yi - (a + b * x[i]));
  return { a, b, resid };
}

function solve(A, b) {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const d = M[col][col];
    if (Math.abs(d) < 1e-12) continue;
    for (let c = col; c <= n; c++) M[col][c] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map(row => row[n]);
}

function invert(A) {
  const n = A.length;
  const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const d = M[col][col];
    if (Math.abs(d) < 1e-12) return null;
    for (let c = col; c < 2 * n; c++) M[col][c] /= d;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col];
      for (let c = col; c < 2 * n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map(row => row.slice(n));
}

function linreg(X, y) {
  const n = y.length, k = X[0].length;
  const A = Array.from({ length: k }, () => new Array(k).fill(0));
  const b = new Array(k).fill(0);
  for (let i = 0; i < n; i++) {
    for (let p = 0; p < k; p++) {
      b[p] += X[i][p] * y[i];
      for (let q = 0; q < k; q++) A[p][q] += X[i][p] * X[i][q];
    }
  }
  const beta = solve(A, b);
  const resid = y.map((yi, i) => yi - X[i].reduce((s, x, p) => s + x * beta[p], 0));
  return { beta, resid };
}

// Augmented Dickey-Fuller p-hodnota (lag 1, s konstantou)
function adfPValue(series) {
  const y = series.filter(v => Number.isFinite(v));
  const n = y.length;
  if (n < 40) return 1;
  const dy = [], ylag = [], dylag = [];
  for (let t = 2; t < n; t++) {
    dy.push(y[t] - y[t - 1]);
    ylag.push(y[t - 1]);
    dylag.push(y[t - 1] - y[t - 2]);
  }
  const X = dy.map((_, i) => [1, ylag[i], dylag[i]]);
  const { beta, resid } = linreg(X, dy);
  const m = dy.length, k = 3;
  const sse = resid.reduce((s, e) => s + e * e, 0);
  const sigma2 = sse / (m - k);
  const A = Array.from({ length: k }, () => new Array(k).fill(0));
  for (const row of X) for (let p = 0; p < k; p++) for (let q = 0; q < k; q++) A[p][q] += row[p] * row[q];
  const inv = invert(A);
  const se = Math.sqrt(sigma2 * (inv ? inv[1][1] : 1));
  const t = se > 0 ? beta[1] / se : 0;
  // kritické hodnoty (přibližně): 1% -3.46, 5% -2.87, 10% -2.57
  if (t <= -3.46) return 0.005;
  if (t >= -2.57) return 0.12;
  if (t <= -2.87) return 0.01 + 0.04 * (t + 3.46) / (3.46 - 2.87);
  return 0.05 + 0.05 * (t + 2.87) / (2.87 - 2.57);
}

function rollingZ(x, w) {
  const out = new Array(x.length).fill(null);
  let sum = 0, sumSq = 0;
  const q = [];
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (v === null || !Number.isFinite(v)) { q.length = 0; sum = 0; sumSq = 0; continue; }
    q.push(v); sum += v; sumSq += v * v;
    if (q.length > w) { const old = q.shift(); sum -= old; sumSq -= old * old; }
    if (q.length === w) {
      const m = sum / w;
      const sd = Math.sqrt(Math.max(sumSq / w - m * m, 0));
      out[i] = sd > 0 ? (v - m) / sd : 0;
    }
  }
  return out;
}

function rollingMean(x, w) {
  const out = new Array(x.length).fill(null);
  let sum = 0;
  const q = [];
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (v === null || !Number.isFinite(v)) { q.length = 0; sum = 0; continue; }
    q.push(v); sum += v;
    if (q.length > w) sum -= q.shift();
    if (q.length === w) out[i] = sum / w;
  }
  return out;
}

// Wilderův RSI (odolné vůči chybějícím hodnotám na začátku série)
function rsi(closes, period = 14) {
  const n = closes.length;
  const out = new Array(n).fill(null);
  let start = 0;
  while (start < n && !Number.isFinite(closes[start])) start++;
  if (n - start <= period) return out;
  let gSum = 0, lSum = 0;
  for (let i = start + 1; i <= start + period; i++) {
    const ch = closes[i] - closes[i - 1];
    if (ch > 0) gSum += ch; else lSum -= ch;
  }
  let avgG = gSum / period, avgL = lSum / period;
  out[start + period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  for (let i = start + period + 1; i < n; i++) {
    const ch = closes[i] - closes[i - 1];
    const g = ch > 0 ? ch : 0, l = ch < 0 ? -ch : 0;
    avgG = (avgG * (period - 1) + g) / period;
    avgL = (avgL * (period - 1) + l) / period;
    out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  }
  return out;
}

// Donchian kanály: long = hi nad entryW + exit pod low exitW; short = low pod entryW + exit nad high exitW
function donchian(highs, lows, entryW, exitW) {
  const n = highs.length;
  const hiEntry = new Array(n).fill(null);
  const loExit = new Array(n).fill(null);
  const loEntry = new Array(n).fill(null);
  const hiExit = new Array(n).fill(null);
  for (let i = 1; i < n; i++) {
    let m = -Infinity, mn = Infinity;
    for (let k = Math.max(0, i - entryW); k < i; k++) {
      if (Number.isFinite(highs[k])) m = Math.max(m, highs[k]);
      if (Number.isFinite(lows[k])) mn = Math.min(mn, lows[k]);
    }
    hiEntry[i] = Number.isFinite(m) ? m : null;
    loEntry[i] = Number.isFinite(mn) ? mn : null;
    m = -Infinity; mn = Infinity;
    for (let k = Math.max(0, i - exitW); k < i; k++) {
      if (Number.isFinite(highs[k])) m = Math.max(m, highs[k]);
      if (Number.isFinite(lows[k])) mn = Math.min(mn, lows[k]);
    }
    hiExit[i] = Number.isFinite(m) ? m : null;
    loExit[i] = Number.isFinite(mn) ? mn : null;
  }
  return { hiEntry, loExit, loEntry, hiExit };
}

// Bollingerova pásma (20, 2)
function bollinger(closes, period = 20, mult = 2) {
  const n = closes.length;
  const mid = new Array(n).fill(null);
  const up = new Array(n).fill(null);
  const lo = new Array(n).fill(null);
  let sum = 0, sumSq = 0, cnt = 0;
  const q = [];
  for (let i = 0; i < n; i++) {
    const v = closes[i];
    if (!Number.isFinite(v)) { q.length = 0; sum = 0; sumSq = 0; cnt = 0; continue; }
    q.push(v); sum += v; sumSq += v * v; cnt++;
    if (cnt > period) { const old = q.shift(); sum -= old; sumSq -= old * old; cnt--; }
    if (cnt === period) {
      const m = sum / period;
      const sd = Math.sqrt(Math.max(sumSq / period - m * m, 0));
      mid[i] = m; up[i] = m + mult * sd; lo[i] = m - mult * sd;
    }
  }
  return { mid, up, lo };
}

module.exports = { ema, adx, ols, adfPValue, rollingZ, rollingMean, rsi, donchian, bollinger };
