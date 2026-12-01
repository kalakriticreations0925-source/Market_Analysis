import type {
  AssetClass,
  InstrumentMarket,
  OHLCVBar,
  SearchResult,
  StockQuote,
  TimeframeKey,
} from '../types/market.ts';
import { CATALOG_BY_SYMBOL, MARKET_CATALOG } from './catalog.ts';

const SYMBOL_REGEX = /^[A-Z0-9^.&=_-]{1,20}$/;

export const TIMEFRAME_MAP: Record<
  TimeframeKey,
  {
    interval: string;
    range: string;
    barSeconds: number;
    barCount: number;
    aggregateToSeconds?: number;
  }
> = {
  '5m': { interval: '5m', range: '5d', barSeconds: 300, barCount: 150 },
  '10m': {
    interval: '5m',
    range: '5d',
    barSeconds: 600,
    barCount: 110,
    aggregateToSeconds: 600,
  },
  '15m': { interval: '15m', range: '1mo', barSeconds: 900, barCount: 150 },
  '1h': { interval: '1h', range: '3mo', barSeconds: 3600, barCount: 160 },
  '1D': { interval: '5m', range: '1d', barSeconds: 300, barCount: 78 },
  '5D': { interval: '15m', range: '5d', barSeconds: 900, barCount: 130 },
  '1M': { interval: '1h', range: '1mo', barSeconds: 3600, barCount: 140 },
  '3M': { interval: '1d', range: '3mo', barSeconds: 86400, barCount: 65 },
  '6M': { interval: '1d', range: '6mo', barSeconds: 86400, barCount: 128 },
  '1Y': { interval: '1d', range: '1y', barSeconds: 86400, barCount: 252 },
  '5Y': { interval: '1wk', range: '5y', barSeconds: 604800, barCount: 260 },
};

function aggregateBars(bars: OHLCVBar[], bucketSeconds: number): OHLCVBar[] {
  const buckets = new Map<number, OHLCVBar>();
  for (const bar of bars) {
    const bucketTime = Math.floor(bar.time / bucketSeconds) * bucketSeconds;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      });
    } else {
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      existing.volume += bar.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const quoteCache = new Map<string, CacheEntry<StockQuote>>();
const historyCache = new Map<string, CacheEntry<{ bars: OHLCVBar[]; dataSource: 'live' | 'simulated' }>>();
const liveStateStore = new Map<string, StockQuote>();

export function sanitizeSymbol(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase();
  if (!SYMBOL_REGEX.test(cleaned)) {
    return null;
  }
  return cleaned;
}

// Deterministic seeded PRNG so simulated fallback charts remain coherent per symbol
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function inferAssetClass(symbol: string, quoteType?: string): AssetClass {
  const qt = (quoteType ?? '').toUpperCase();
  if (symbol.startsWith('^') || qt === 'INDEX') return 'index';
  if (symbol.endsWith('=F') || qt === 'FUTURE') return 'commodity';
  if (symbol.endsWith('-USD') || qt === 'CRYPTOCURRENCY') return 'crypto';
  return 'equity';
}

function inferMarket(symbol: string, exchange?: string): InstrumentMarket {
  const s = symbol.toUpperCase();
  const ex = (exchange ?? '').toUpperCase();
  if (
    s.endsWith('.NS') ||
    s.endsWith('.BO') ||
    s.startsWith('^NSE') ||
    s.startsWith('^BSE') ||
    s.startsWith('^CNX') ||
    s.startsWith('^INDIA') ||
    ex === 'NSE' ||
    ex === 'BSE' ||
    ex === 'NSI' ||
    ex === 'BOM'
  ) {
    return 'IN';
  }
  if (s.endsWith('=F') || s.endsWith('-USD') || s === '^FTSE' || s === '^N225') {
    return 'GLOBAL';
  }
  return 'US';
}

function roundPrice(value: number): number {
  if (value >= 1000) return Math.round(value * 100) / 100;
  if (value >= 1) return Math.round(value * 100) / 100;
  return Math.round(value * 10000) / 10000;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        shortName?: string;
        longName?: string;
        exchangeName?: string;
        fullExchangeName?: string;
        currency?: string;
        instrumentType?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketVolume?: number;
        fiftyTwoWeekHigh?: number;
        fiftyTwoWeekLow?: number;
        currentTradingPeriod?: {
          regular?: {
            start?: number;
            end?: number;
          };
        };
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

function isExchangeOpenFallback(market: InstrumentMarket, assetClass: AssetClass): boolean {
  if (assetClass === 'crypto') return true;
  const now = new Date();
  const tz = market === 'IN' ? 'Asia/Kolkata' : 'America/New_York';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
    if (weekday === 'Sat' || weekday === 'Sun') return false;
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const totalMins = hour * 60 + minute;
    if (market === 'IN') {
      // NSE / BSE regular session: 09:15 - 15:30 IST
      return totalMins >= 9 * 60 + 15 && totalMins <= 15 * 60 + 30;
    }
    // NYSE / NASDAQ regular session: 09:30 - 16:00 ET
    return totalMins >= 9 * 60 + 30 && totalMins <= 16 * 60;
  } catch {
    return false;
  }
}

async function fetchYahooChart(
  symbol: string,
  interval: string,
  range: string
): Promise<YahooChartResponse | null> {
  const safeSymbol = sanitizeSymbol(symbol);
  if (!safeSymbol) return null;

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    safeSymbol
  )}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}&includePrePost=false`;

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(4500),
    });

    if (!res.ok) {
      return null;
    }

    const data = (await res.json()) as YahooChartResponse;
    if (!data?.chart?.result?.[0]) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

async function fetchFinnhubQuote(symbol: string): Promise<{ c: number; pc: number; o: number; h: number; l: number } | null> {
  const apiKey = process.env.FINNHUB_API_KEY?.trim();
  if (!apiKey || symbol.startsWith('^') || symbol.includes('=')) {
    return null;
  }
  const safeSymbol = sanitizeSymbol(symbol);
  if (!safeSymbol) return null;

  try {
    const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(safeSymbol)}&token=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return null;
    const data = (await res.json()) as { c?: number; pc?: number; o?: number; h?: number; l?: number };
    if (typeof data.c === 'number' && data.c > 0 && typeof data.pc === 'number' && data.pc > 0) {
      return {
        c: data.c,
        pc: data.pc,
        o: data.o ?? data.c,
        h: data.h ?? data.c,
        l: data.l ?? data.c,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function buildSimulatedQuote(symbol: string): StockQuote {
  const existing = liveStateStore.get(symbol);
  if (existing) {
    return existing;
  }

  const entry = CATALOG_BY_SYMBOL.get(symbol);
  const seed = hashString(symbol + new Date().toISOString().slice(0, 10));
  const rand = mulberry32(seed);

  const basePrice = entry?.basePrice ?? Math.round((45 + rand() * 320) * 100) / 100;
  const vol = entry?.volatility ?? 0.018;
  const dailyDrift = (rand() - 0.47) * vol * 2.1;
  const previousClose = roundPrice(basePrice);
  const open = roundPrice(previousClose * (1 + (rand() - 0.5) * vol * 0.45));
  const price = roundPrice(previousClose * (1 + dailyDrift));
  const dayHigh = roundPrice(Math.max(open, price) * (1 + rand() * vol * 0.6));
  const dayLow = roundPrice(Math.min(open, price) * (1 - rand() * vol * 0.6));
  const change = roundPrice(price - previousClose);
  const changePercent = Math.round(((price - previousClose) / previousClose) * 10000) / 100;

  // Generate 28-point intraday sparkline ending at current price
  const sparkline: number[] = [];
  let cursor = open;
  for (let i = 0; i < 27; i++) {
    const progress = (i + 1) / 28;
    const target = open + (price - open) * progress;
    cursor = cursor + (target - cursor) * 0.45 + (rand() - 0.5) * basePrice * vol * 0.25;
    sparkline.push(roundPrice(Math.max(dayLow * 0.995, Math.min(dayHigh * 1.005, cursor))));
  }
  sparkline.push(price);

  const spread = Math.max(0.01, roundPrice(price * 0.00025));
  const avgVol = entry?.avgVolume ?? Math.round(1500000 + rand() * 14000000);
  const currentVolume = Math.round(avgVol * (0.55 + rand() * 0.65));

  const inferredMarket = entry?.market ?? inferMarket(symbol, entry?.exchange);
  const quote: StockQuote = {
    symbol,
    name: entry?.name ?? `${symbol} Holdings`,
    exchange: entry?.exchange ?? (inferredMarket === 'IN' ? 'NSE' : 'NASDAQ'),
    sector: entry?.sector ?? 'Equities',
    assetClass: entry?.assetClass ?? inferAssetClass(symbol),
    market: inferredMarket,
    currency: entry?.currency ?? (inferredMarket === 'IN' ? 'INR' : 'USD'),
    price,
    previousClose,
    open,
    dayHigh,
    dayLow,
    change,
    changePercent,
    volume: currentVolume,
    avgVolume: avgVol,
    marketCap: entry?.marketCap ?? null,
    peRatio: entry?.peRatio ?? null,
    week52High: roundPrice(basePrice * (1.14 + rand() * 0.22)),
    week52Low: roundPrice(basePrice * (0.68 + rand() * 0.16)),
    bid: roundPrice(price - spread),
    ask: roundPrice(price + spread),
    sparkline,
    updatedAt: Date.now(),
    dataSource: 'simulated',
    marketOpen: isExchangeOpenFallback(
      inferredMarket,
      entry?.assetClass ?? inferAssetClass(symbol)
    ),
  };

  liveStateStore.set(symbol, quote);
  return quote;
}

const DELISTED_SYMBOLS = new Set(['TATAMOTORS.NS', 'TATAMOTORS.BO']);

export async function getQuote(symbolInput: string): Promise<StockQuote | null> {
  const symbol = sanitizeSymbol(symbolInput);
  if (!symbol || DELISTED_SYMBOLS.has(symbol)) return null;

  const cached = quoteCache.get(symbol);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const catalogEntry = CATALOG_BY_SYMBOL.get(symbol);
  const yahoo = await fetchYahooChart(symbol, '5m', '1d');

  if (yahoo?.chart?.result?.[0]?.meta) {
    const res0 = yahoo.chart.result[0];
    const meta = res0.meta!;
    const quotes = res0.indicators?.quote?.[0];
    const closes = (quotes?.close ?? []).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const opens = (quotes?.open ?? []).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

    const finnhub = await fetchFinnhubQuote(symbol);
    const price = roundPrice(finnhub?.c ?? meta.regularMarketPrice ?? closes[closes.length - 1] ?? catalogEntry?.basePrice ?? 100);
    const previousClose = roundPrice(finnhub?.pc ?? meta.chartPreviousClose ?? meta.previousClose ?? price);
    const open = roundPrice(finnhub?.o ?? opens[0] ?? previousClose);
    const dayHigh = roundPrice(finnhub?.h ?? meta.regularMarketDayHigh ?? Math.max(price, open, ...closes.slice(-30)));
    const dayLow = roundPrice(finnhub?.l ?? meta.regularMarketDayLow ?? Math.min(price, open, ...closes.slice(-30)));
    const change = roundPrice(price - previousClose);
    const changePercent = previousClose > 0 ? Math.round((change / previousClose) * 10000) / 100 : 0;

    // Downsample sparkline to ~28 points
    const sparkRaw = closes.length >= 2 ? closes : [previousClose, open, price];
    const step = Math.max(1, Math.floor(sparkRaw.length / 28));
    const sparkline: number[] = [];
    for (let i = 0; i < sparkRaw.length; i += step) {
      sparkline.push(roundPrice(sparkRaw[i]));
    }
    if (sparkline[sparkline.length - 1] !== price) {
      sparkline.push(price);
    }

    const spread = Math.max(0.01, roundPrice(price * 0.0002));
    const resolvedExchange = catalogEntry?.exchange ?? meta.exchangeName ?? 'NASDAQ';
    const resolvedMarket = catalogEntry?.market ?? inferMarket(symbol, resolvedExchange);
    const resolvedAssetClass = catalogEntry?.assetClass ?? inferAssetClass(symbol, meta.instrumentType);
    const nowSec = Math.floor(Date.now() / 1000);
    const regPeriod = meta.currentTradingPeriod?.regular;
    const marketOpen =
      resolvedAssetClass === 'crypto'
        ? true
        : typeof regPeriod?.start === 'number' && typeof regPeriod?.end === 'number'
          ? nowSec >= regPeriod.start && nowSec <= regPeriod.end
          : isExchangeOpenFallback(resolvedMarket, resolvedAssetClass);

    const quote: StockQuote = {
      symbol,
      name: catalogEntry?.name ?? meta.shortName ?? meta.longName ?? symbol,
      exchange: resolvedExchange === 'NSI' ? 'NSE' : resolvedExchange === 'BOM' ? 'BSE' : resolvedExchange,
      sector: catalogEntry?.sector ?? (resolvedAssetClass === 'index' ? 'Market Index' : 'Equities'),
      assetClass: resolvedAssetClass,
      market: resolvedMarket,
      currency: meta.currency ?? catalogEntry?.currency ?? (resolvedMarket === 'IN' ? 'INR' : 'USD'),
      price,
      previousClose,
      open,
      dayHigh,
      dayLow,
      change,
      changePercent,
      volume: meta.regularMarketVolume ?? catalogEntry?.avgVolume ?? 0,
      avgVolume: catalogEntry?.avgVolume ?? meta.regularMarketVolume ?? 0,
      marketCap: catalogEntry?.marketCap ?? null,
      peRatio: catalogEntry?.peRatio ?? null,
      week52High: roundPrice(meta.fiftyTwoWeekHigh ?? dayHigh * 1.18),
      week52Low: roundPrice(meta.fiftyTwoWeekLow ?? dayLow * 0.78),
      bid: roundPrice(price - spread),
      ask: roundPrice(price + spread),
      sparkline,
      updatedAt: Date.now(),
      dataSource: 'live',
      marketOpen,
    };

    const cacheTtlMs = marketOpen ? 6000 : 45000;
    quoteCache.set(symbol, { value: quote, expiresAt: Date.now() + cacheTtlMs });
    liveStateStore.set(symbol, quote);
    return quote;
  }

  const fallback = buildSimulatedQuote(symbol);
  quoteCache.set(symbol, { value: fallback, expiresAt: Date.now() + 30000 });
  return fallback;
}

export async function getQuotesBatch(symbols: string[]): Promise<StockQuote[]> {
  const unique = Array.from(
    new Set(
      symbols
        .map(sanitizeSymbol)
        .filter((s): s is string => s !== null && !DELISTED_SYMBOLS.has(s))
    )
  ).slice(0, 65);

  const results: Array<StockQuote | null> = [];
  for (let i = 0; i < unique.length; i += 12) {
    const chunk = unique.slice(i, i + 12);
    const batch = await Promise.all(chunk.map((sym) => getQuote(sym)));
    results.push(...batch);
  }
  return results.filter((q): q is StockQuote => q !== null);
}

// Preserves exact official market quotes without artificial random jitter
export function generateLiveTick(quote: StockQuote): StockQuote {
  return quote;
}

function generateSimulatedHistory(
  symbol: string,
  timeframe: TimeframeKey,
  anchorPrice: number
): OHLCVBar[] {
  const cfg = TIMEFRAME_MAP[timeframe];
  const entry = CATALOG_BY_SYMBOL.get(symbol);
  const vol = entry?.volatility ?? 0.018;
  const avgVol = entry?.avgVolume ?? 8500000;

  // Scale per-bar volatility to timeframe
  const scaleFactor =
    timeframe === '1D' || timeframe === '5m'
      ? 0.16
      : timeframe === '10m'
        ? 0.22
        : timeframe === '15m' || timeframe === '5D'
          ? 0.28
          : timeframe === '1h' || timeframe === '1M'
            ? 0.45
            : timeframe === '5Y'
              ? 2.1
              : 1.0;

  const barVol = vol * scaleFactor;
  const rand = mulberry32(hashString(`${symbol}:${timeframe}:history`));

  const nowSec = Math.floor(Date.now() / 1000);
  const alignedNow = nowSec - (nowSec % cfg.barSeconds);

  // Build backwards from anchorPrice so the final bar ends cleanly at live quote price
  const closes: number[] = new Array(cfg.barCount);
  closes[cfg.barCount - 1] = anchorPrice;

  for (let i = cfg.barCount - 2; i >= 0; i--) {
    // Include subtle sinusoidal regime wave + random walk for realistic technical patterns
    const regime = Math.sin(i * 0.12) * barVol * 0.22;
    const shock = (rand() - 0.502) * barVol * 1.85;
    const prevClose = closes[i + 1] / (1 + regime + shock);
    closes[i] = Math.max(0.05, prevClose);
  }

  const bars: OHLCVBar[] = [];
  for (let i = 0; i < cfg.barCount; i++) {
    const time = alignedNow - (cfg.barCount - 1 - i) * cfg.barSeconds;
    const close = roundPrice(closes[i]);
    const open =
      i === 0
        ? roundPrice(close * (1 + (rand() - 0.5) * barVol * 0.6))
        : roundPrice(closes[i - 1] * (1 + (rand() - 0.5) * barVol * 0.22));
    const upperWick = rand() * barVol * 0.85;
    const lowerWick = rand() * barVol * 0.85;
    const high = roundPrice(Math.max(open, close) * (1 + upperWick));
    const low = roundPrice(Math.max(0.01, Math.min(open, close) * (1 - lowerWick)));

    const barVolumeBase =
      timeframe === '1D' || timeframe === '5m'
        ? avgVol / 78
        : timeframe === '10m'
          ? avgVol / 39
          : timeframe === '15m' || timeframe === '5D'
            ? avgVol / 26
            : timeframe === '1h' || timeframe === '1M'
              ? avgVol / 7
              : timeframe === '5Y'
                ? avgVol * 5
                : avgVol;

    const moveBoost = 1 + (Math.abs(close - open) / Math.max(open, 1)) * 18;
    const volume = Math.max(0, Math.round(barVolumeBase * (0.55 + rand() * 0.9) * moveBoost));

    bars.push({ time, open, high, low, close, volume });
  }

  return bars;
}

export async function getHistoricalBars(
  symbolInput: string,
  timeframe: TimeframeKey
): Promise<{ bars: OHLCVBar[]; dataSource: 'live' | 'simulated' }> {
  const symbol = sanitizeSymbol(symbolInput);
  if (!symbol) {
    return { bars: [], dataSource: 'simulated' };
  }

  const cfg = TIMEFRAME_MAP[timeframe] ?? TIMEFRAME_MAP['6M'];
  const cacheKey = `${symbol}:${timeframe}`;
  const cached = historyCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const yahoo = await fetchYahooChart(symbol, cfg.interval, cfg.range);
  if (yahoo?.chart?.result?.[0]) {
    const res0 = yahoo.chart.result[0];
    const timestamps = res0.timestamp ?? [];
    const q = res0.indicators?.quote?.[0];
    const bars: OHLCVBar[] = [];

    for (let i = 0; i < timestamps.length; i++) {
      const o = q?.open?.[i];
      const h = q?.high?.[i];
      const l = q?.low?.[i];
      const c = q?.close?.[i];
      const v = q?.volume?.[i] ?? 0;

      if (
        typeof o === 'number' &&
        typeof h === 'number' &&
        typeof l === 'number' &&
        typeof c === 'number' &&
        Number.isFinite(o) &&
        Number.isFinite(h) &&
        Number.isFinite(l) &&
        Number.isFinite(c) &&
        c > 0
      ) {
        bars.push({
          time: timestamps[i],
          open: roundPrice(o),
          high: roundPrice(h),
          low: roundPrice(l),
          close: roundPrice(c),
          volume: typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0,
        });
      }
    }

    const finalBars = cfg.aggregateToSeconds
      ? aggregateBars(bars, cfg.aggregateToSeconds)
      : bars;

    if (finalBars.length >= 12) {
      const result = { bars: finalBars, dataSource: 'live' as const };
      historyCache.set(cacheKey, { value: result, expiresAt: Date.now() + 60000 });
      return result;
    }
  }

  const quote = await getQuote(symbol);
  const anchorPrice = quote?.price ?? CATALOG_BY_SYMBOL.get(symbol)?.basePrice ?? 150;
  const simBars = generateSimulatedHistory(symbol, timeframe, anchorPrice);
  const result = { bars: simBars, dataSource: 'simulated' as const };
  historyCache.set(cacheKey, { value: result, expiresAt: Date.now() + 45000 });
  return result;
}

export async function searchSymbols(queryInput: string): Promise<SearchResult[]> {
  const q = queryInput.trim().slice(0, 40);
  if (!q) {
    return MARKET_CATALOG.slice(0, 16).map((item) => ({
      symbol: item.symbol,
      name: item.name,
      exchange: item.exchange,
      sector: item.sector,
      assetClass: item.assetClass,
      market: item.market,
    }));
  }

  const qLower = q.toLowerCase();
  const localMatches: SearchResult[] = MARKET_CATALOG.filter(
    (item) =>
      item.symbol.toLowerCase().includes(qLower) ||
      item.name.toLowerCase().includes(qLower) ||
      item.sector.toLowerCase().includes(qLower) ||
      item.exchange.toLowerCase().includes(qLower)
  ).map((item) => ({
    symbol: item.symbol,
    name: item.name,
    exchange: item.exchange,
    sector: item.sector,
    assetClass: item.assetClass,
    market: item.market,
  }));

  // Augment with live Yahoo Finance search results
  try {
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      q
    )}&quotesCount=10&newsCount=0`;
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        quotes?: Array<{
          symbol?: string;
          shortname?: string;
          longname?: string;
          exchDisp?: string;
          exchange?: string;
          sector?: string;
          quoteType?: string;
        }>;
      };

      const seen = new Set(localMatches.map((m) => m.symbol));
      for (const item of data.quotes ?? []) {
        const sym = item.symbol ? sanitizeSymbol(item.symbol) : null;
        if (!sym || seen.has(sym)) continue;
        seen.add(sym);
        const exch = item.exchDisp ?? item.exchange ?? 'MARKET';
        localMatches.push({
          symbol: sym,
          name: item.shortname ?? item.longname ?? sym,
          exchange: exch === 'NSI' ? 'NSE' : exch === 'BOM' ? 'BSE' : exch,
          sector: item.sector ?? (item.quoteType === 'INDEX' ? 'Market Index' : 'Equities'),
          assetClass: inferAssetClass(sym, item.quoteType),
          market: inferMarket(sym, exch),
        });
      }
    }
  } catch {
    // Local matches are returned seamlessly
  }

  return localMatches.slice(0, 18);
}
