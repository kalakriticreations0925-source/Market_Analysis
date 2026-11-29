import type {
  OptionChainResponse,
  OptionChainRow,
  OptionChainSummary,
  OptionLeg,
} from '../types/market.ts';
import { CATALOG_BY_SYMBOL } from './catalog.ts';
import { getQuote, sanitizeSymbol } from './marketService.ts';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const EXPIRY_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// Verified NSE/BSE F&O slugs for live Indian option chain data
export const INDIAN_OPTION_SLUGS: Record<string, string> = {
  '^NSEI': 'nifty',
  '^NSEBANK': 'nifty-bank',
  '^BSESN': 'sp-bse-sensex',
  'RELIANCE.NS': 'reliance-industries-ltd',
  'TCS.NS': 'tata-consultancy-services-ltd',
  'HDFCBANK.NS': 'hdfc-bank-ltd',
  'ICICIBANK.NS': 'icici-bank-ltd',
  'INFY.NS': 'infosys-ltd',
  'BHARTIARTL.NS': 'bharti-airtel-ltd',
  'SBIN.NS': 'state-bank-of-india',
  'ITC.NS': 'itc-ltd',
  'LT.NS': 'larsen-toubro-ltd',
  'HINDUNILVR.NS': 'hindustan-unilever-ltd',
  'TMPV.NS': 'tata-motors-ltd',
  'SUNPHARMA.NS': 'sun-pharmaceutical-industries-ltd',
  'BAJFINANCE.NS': 'bajaj-finance-ltd',
  'MARUTI.NS': 'maruti-suzuki-india-ltd',
  'WIPRO.NS': 'wipro-ltd',
  'TATASTEEL.NS': 'tata-steel-ltd',
  'KOTAKBANK.NS': 'kotak-mahindra-bank-ltd',
  'ADANIENT.NS': 'adani-enterprises-ltd',
};

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const chainCache = new Map<string, CacheEntry<OptionChainResponse>>();
let yahooAuthCache: { cookie: string; crumb: string; expiresAt: number } | null = null;

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

// Standard Normal CDF (Abramowitz & Stegun approximation)
function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp((-x * x) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

function blackScholesPrice(
  isCall: boolean,
  spot: number,
  strike: number,
  tYears: number,
  rate: number,
  sigma: number
): number {
  if (tYears <= 0 || sigma <= 0 || spot <= 0 || strike <= 0) {
    return isCall ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  }
  const sqrtT = Math.sqrt(tYears);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * sigma * sigma) * tYears) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  if (isCall) {
    return spot * normCdf(d1) - strike * Math.exp(-rate * tYears) * normCdf(d2);
  }
  return strike * Math.exp(-rate * tYears) * normCdf(-d2) - spot * normCdf(-d1);
}

// Bisection IV solver + Black-Scholes Delta for NSE contracts lacking raw IV/Greeks
function estimateIvAndDelta(
  isCall: boolean,
  optionPrice: number,
  spot: number,
  strike: number,
  expiryIso: string,
  rate = 0.065
): { iv: number | null; delta: number | null } {
  if (optionPrice <= 0.05 || spot <= 0 || strike <= 0) {
    return { iv: null, delta: null };
  }

  const expiryMs = Date.parse(`${expiryIso}T10:00:00Z`);
  const diffDays = Number.isNaN(expiryMs)
    ? 7
    : Math.max(0.25, (expiryMs - Date.now()) / (1000 * 60 * 60 * 24));
  const tYears = diffDays / 365;

  const intrinsic = isCall ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  if (optionPrice <= intrinsic + 0.02) {
    return {
      iv: null,
      delta: isCall ? (spot > strike ? 0.99 : 0.01) : spot < strike ? -0.99 : -0.01,
    };
  }

  let lo = 0.03;
  let hi = 2.5;
  let mid = 0.25;
  for (let iter = 0; iter < 22; iter++) {
    mid = (lo + hi) / 2;
    const est = blackScholesPrice(isCall, spot, strike, tYears, rate, mid);
    if (est > optionPrice) {
      hi = mid;
    } else {
      lo = mid;
    }
  }

  const ivPct = round2(mid * 100);
  if (ivPct < 3 || ivPct > 240) {
    return { iv: null, delta: null };
  }

  const sqrtT = Math.sqrt(tYears);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * mid * mid) * tYears) / (mid * sqrtT);
  const delta = round2(isCall ? normCdf(d1) : normCdf(d1) - 1);
  return { iv: ivPct, delta };
}

function computeSummary(rows: OptionChainRow[], spotPrice: number): OptionChainSummary {
  let totalCallOi = 0;
  let totalPutOi = 0;
  let totalCallVolume = 0;
  let totalPutVolume = 0;
  let maxCallOi = 0;
  let maxCallOiStrike: number | null = null;
  let maxPutOi = 0;
  let maxPutOiStrike: number | null = null;

  let atmRow: OptionChainRow | null = null;
  let minSpotDiff = Number.POSITIVE_INFINITY;

  for (const row of rows) {
    const diff = Math.abs(row.strike - spotPrice);
    if (diff < minSpotDiff) {
      minSpotDiff = diff;
      atmRow = row;
    }

    if (row.call) {
      totalCallOi += row.call.oi;
      totalCallVolume += row.call.volume;
      if (row.call.oi > maxCallOi) {
        maxCallOi = row.call.oi;
        maxCallOiStrike = row.strike;
      }
    }
    if (row.put) {
      totalPutOi += row.put.oi;
      totalPutVolume += row.put.volume;
      if (row.put.oi > maxPutOi) {
        maxPutOi = row.put.oi;
        maxPutOiStrike = row.strike;
      }
    }
  }

  const atmStrike = atmRow?.strike ?? Math.round(spotPrice);
  for (const row of rows) {
    row.isAtm = row.strike === atmStrike;
  }

  const pcr = totalCallOi > 0 ? round2(totalPutOi / totalCallOi) : 1;
  const pcrSignal: 'Bullish' | 'Neutral' | 'Bearish' =
    pcr >= 1.15 ? 'Bullish' : pcr <= 0.75 ? 'Bearish' : 'Neutral';

  // Compute Max Pain strike (strike where aggregate intrinsic payout to option buyers is minimized)
  let maxPain: number | null = null;
  if (rows.length > 0 && totalCallOi + totalPutOi > 0) {
    // Evaluate candidates around spot to keep computation instant even on 400+ strike chains
    const sortedByDist = [...rows]
      .sort((a, b) => Math.abs(a.strike - spotPrice) - Math.abs(b.strike - spotPrice))
      .slice(0, 60);

    let minPainCost = Number.POSITIVE_INFINITY;
    for (const candidate of sortedByDist) {
      const s = candidate.strike;
      let totalCost = 0;
      for (const r of rows) {
        if (r.call && r.call.oi > 0 && s > r.strike) {
          totalCost += (s - r.strike) * r.call.oi;
        }
        if (r.put && r.put.oi > 0 && s < r.strike) {
          totalCost += (r.strike - s) * r.put.oi;
        }
      }
      if (totalCost < minPainCost) {
        minPainCost = totalCost;
        maxPain = s;
      }
    }
  }

  const atmCallLtp = atmRow?.call?.ltp ?? 0;
  const atmPutLtp = atmRow?.put?.ltp ?? 0;
  const atmStraddle =
    atmCallLtp > 0 && atmPutLtp > 0 ? round2(atmCallLtp + atmPutLtp) : null;
  const expectedMovePct =
    atmStraddle !== null && spotPrice > 0 ? round2((atmStraddle / spotPrice) * 100) : null;

  return {
    totalCallOi,
    totalPutOi,
    totalCallVolume,
    totalPutVolume,
    pcr,
    pcrSignal,
    maxPain,
    maxCallOiStrike,
    maxCallOi,
    maxPutOiStrike,
    maxPutOi,
    atmStrike,
    atmStraddle,
    expectedMovePct,
  };
}

interface GrowwOptionContract {
  strikePrice?: number;
  growwContractId?: string;
  marketLot?: number;
  ltp?: number;
  dayChange?: number;
  dayChangePerc?: number;
  openInterest?: number;
  prevOpenInterest?: number;
  volume?: number;
}

interface GrowwOptionChainPayload {
  livePrice?: {
    ltp?: number;
    value?: number;
    dayChange?: number;
    dayChangePerc?: number;
  };
  optionChain?: {
    expiryDetailsDto?: {
      expiryDates?: string[];
      currentExpiry?: string;
    };
    optionChains?: Array<{
      strikePrice?: number;
      callOption?: GrowwOptionContract;
      putOption?: GrowwOptionContract;
    }>;
  };
}

async function fetchIndianOptionChain(
  symbol: string,
  expiry?: string
): Promise<OptionChainResponse | null> {
  const slug = INDIAN_OPTION_SLUGS[symbol];
  if (!slug) return null;

  const qs = expiry && EXPIRY_DATE_REGEX.test(expiry) ? `?expiry=${encodeURIComponent(expiry)}` : '';
  const url = `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${encodeURIComponent(
    slug
  )}${qs}`;

  try {
    const [res, quote] = await Promise.all([
      fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(5500),
      }),
      getQuote(symbol),
    ]);

    if (!res.ok) return null;
    const data = (await res.json()) as GrowwOptionChainPayload;
    const rawChains = data?.optionChain?.optionChains ?? [];
    if (rawChains.length === 0) return null;

    const expiries = (data?.optionChain?.expiryDetailsDto?.expiryDates ?? []).filter((d) =>
      EXPIRY_DATE_REGEX.test(d)
    );
    const selectedExpiry =
      data?.optionChain?.expiryDetailsDto?.currentExpiry ?? expiries[0] ?? '';

    const spotPrice = round2(
      data?.livePrice?.value ?? data?.livePrice?.ltp ?? quote?.price ?? 0
    );
    const spotChange = round2(data?.livePrice?.dayChange ?? quote?.change ?? 0);
    const spotChangePercent = round2(data?.livePrice?.dayChangePerc ?? quote?.changePercent ?? 0);

    let lotSize = 1;
    const rows: OptionChainRow[] = [];

    for (const item of rawChains) {
      const strikeRaw = item.strikePrice ?? item.callOption?.strikePrice ?? item.putOption?.strikePrice;
      if (typeof strikeRaw !== 'number' || strikeRaw <= 0) continue;
      // Groww returns strikePrice in paise (x100)
      const strike = round2(strikeRaw / 100);

      const mapLeg = (c: GrowwOptionContract | undefined, isCall: boolean): OptionLeg | null => {
        if (!c) return null;
        if (typeof c.marketLot === 'number' && c.marketLot > 0) {
          lotSize = c.marketLot;
        }
        const ltp = round2(c.ltp ?? 0);
        const oi = Math.max(0, Math.round(c.openInterest ?? 0));
        const prevOi = Math.max(0, Math.round(c.prevOpenInterest ?? oi));
        const oiChange = oi - prevOi;
        const { iv, delta } = estimateIvAndDelta(isCall, ltp, spotPrice, strike, selectedExpiry);

        return {
          contractSymbol: c.growwContractId ?? `${symbol}-${strike}${isCall ? 'CE' : 'PE'}`,
          ltp,
          change: round2(c.dayChange ?? 0),
          changePercent: round2(c.dayChangePerc ?? 0),
          bid: null,
          ask: null,
          oi,
          oiChange,
          volume: Math.max(0, Math.round(c.volume ?? 0)),
          iv,
          delta,
          inTheMoney: isCall ? strike < spotPrice : strike > spotPrice,
        };
      };

      const call = mapLeg(item.callOption, true);
      const put = mapLeg(item.putOption, false);
      if (!call && !put) continue;

      rows.push({
        strike,
        isAtm: false,
        call,
        put,
      });
    }

    rows.sort((a, b) => a.strike - b.strike);
    const catalog = CATALOG_BY_SYMBOL.get(symbol);
    const summary = computeSummary(rows, spotPrice);

    return {
      symbol,
      name: catalog?.name ?? quote?.name ?? symbol,
      exchange: symbol === '^BSESN' ? 'BSE' : 'NSE',
      market: 'IN',
      currency: 'INR',
      spotPrice,
      spotChange,
      spotChangePercent,
      lotSize,
      selectedExpiry,
      expiries,
      rows,
      summary,
      dataSource: 'live',
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

async function getYahooCrumbAuth(): Promise<{ cookie: string; crumb: string } | null> {
  if (yahooAuthCache && yahooAuthCache.expiresAt > Date.now()) {
    return { cookie: yahooAuthCache.cookie, crumb: yahooAuthCache.crumb };
  }

  try {
    const cookieRes = await fetch('https://fc.yahoo.com', {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(4000),
    });
    const setCookies = cookieRes.headers.getSetCookie ? cookieRes.headers.getSetCookie() : [];
    const cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
    if (!cookie) return null;

    const crumbRes = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
      headers: { 'User-Agent': USER_AGENT, Cookie: cookie },
      signal: AbortSignal.timeout(4000),
    });
    if (!crumbRes.ok) return null;
    const crumb = (await crumbRes.text()).trim();
    if (!crumb) return null;

    yahooAuthCache = {
      cookie,
      crumb,
      expiresAt: Date.now() + 20 * 60 * 1000,
    };
    return { cookie, crumb };
  } catch {
    return null;
  }
}

interface YahooOptionContract {
  contractSymbol?: string;
  strike?: number;
  lastPrice?: number;
  change?: number;
  percentChange?: number;
  bid?: number;
  ask?: number;
  volume?: number;
  openInterest?: number;
  impliedVolatility?: number;
  inTheMoney?: boolean;
}

interface YahooOptionChainPayload {
  optionChain?: {
    result?: Array<{
      expirationDates?: number[];
      quote?: {
        shortName?: string;
        longName?: string;
        currency?: string;
        exchangeName?: string;
        regularMarketPrice?: number;
        regularMarketChange?: number;
        regularMarketChangePercent?: number;
      };
      options?: Array<{
        expirationDate?: number;
        calls?: YahooOptionContract[];
        puts?: YahooOptionContract[];
      }>;
    }>;
  };
}

function epochSecToIsoDate(sec: number): string {
  return new Date(sec * 1000).toISOString().slice(0, 10);
}

async function fetchYahooOptionChain(
  symbol: string,
  expiry?: string
): Promise<OptionChainResponse | null> {
  const auth = await getYahooCrumbAuth();
  if (!auth) return null;

  const fetchRaw = async (dateSec?: number): Promise<YahooOptionChainPayload | null> => {
    const dateParam = dateSec ? `&date=${dateSec}` : '';
    const url = `https://query1.finance.yahoo.com/v7/finance/options/${encodeURIComponent(
      symbol
    )}?crumb=${encodeURIComponent(auth.crumb)}${dateParam}`;

    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        Cookie: auth.cookie,
      },
      signal: AbortSignal.timeout(5500),
    });
    if (!res.ok) return null;
    return (await res.json()) as YahooOptionChainPayload;
  };

  try {
    let payload = await fetchRaw();
    let result = payload?.optionChain?.result?.[0];
    if (!result) return null;

    const expEpochs = result.expirationDates ?? [];
    const expiries = expEpochs.map(epochSecToIsoDate);

    // If user requested a specific expiry date, re-query with that exact Yahoo epoch timestamp
    if (expiry && EXPIRY_DATE_REGEX.test(expiry)) {
      const targetEpoch = expEpochs.find((sec) => epochSecToIsoDate(sec) === expiry);
      const currentEpoch = result.options?.[0]?.expirationDate;
      if (targetEpoch && targetEpoch !== currentEpoch) {
        const nextPayload = await fetchRaw(targetEpoch);
        if (nextPayload?.optionChain?.result?.[0]) {
          result = nextPayload.optionChain.result[0];
        }
      }
    }

    const optBlock = result.options?.[0];
    if (!optBlock) return null;

    const selectedExpiry = optBlock.expirationDate
      ? epochSecToIsoDate(optBlock.expirationDate)
      : expiries[0] ?? '';

    const spotPrice = round2(result.quote?.regularMarketPrice ?? 0);
    const spotChange = round2(result.quote?.regularMarketChange ?? 0);
    const spotChangePercent = round2(result.quote?.regularMarketChangePercent ?? 0);

    const strikeMap = new Map<number, OptionChainRow>();

    const mapYahooLeg = (c: YahooOptionContract, isCall: boolean): OptionLeg => {
      const ltp = round2(c.lastPrice ?? 0);
      const strike = round2(c.strike ?? 0);
      const rawIv =
        typeof c.impliedVolatility === 'number' && Number.isFinite(c.impliedVolatility)
          ? round2(c.impliedVolatility * 100)
          : null;
      const estimated = estimateIvAndDelta(isCall, ltp, spotPrice, strike, selectedExpiry, 0.045);

      return {
        contractSymbol: c.contractSymbol ?? `${symbol}-${strike}${isCall ? 'C' : 'P'}`,
        ltp,
        change: round2(c.change ?? 0),
        changePercent: round2(c.percentChange ?? 0),
        bid: typeof c.bid === 'number' ? round2(c.bid) : null,
        ask: typeof c.ask === 'number' ? round2(c.ask) : null,
        oi: Math.max(0, Math.round(c.openInterest ?? 0)),
        oiChange: 0,
        volume: Math.max(0, Math.round(c.volume ?? 0)),
        iv: rawIv && rawIv > 0 && rawIv < 400 ? rawIv : estimated.iv,
        delta: estimated.delta,
        inTheMoney: Boolean(c.inTheMoney ?? (isCall ? strike < spotPrice : strike > spotPrice)),
      };
    };

    for (const c of optBlock.calls ?? []) {
      if (typeof c.strike !== 'number' || c.strike <= 0) continue;
      const strike = round2(c.strike);
      const row = strikeMap.get(strike) ?? { strike, isAtm: false, call: null, put: null };
      row.call = mapYahooLeg(c, true);
      strikeMap.set(strike, row);
    }

    for (const p of optBlock.puts ?? []) {
      if (typeof p.strike !== 'number' || p.strike <= 0) continue;
      const strike = round2(p.strike);
      const row = strikeMap.get(strike) ?? { strike, isAtm: false, call: null, put: null };
      row.put = mapYahooLeg(p, false);
      strikeMap.set(strike, row);
    }

    const rows = Array.from(strikeMap.values()).sort((a, b) => a.strike - b.strike);
    if (rows.length === 0) return null;

    const catalog = CATALOG_BY_SYMBOL.get(symbol);
    const summary = computeSummary(rows, spotPrice);

    return {
      symbol,
      name: catalog?.name ?? result.quote?.shortName ?? result.quote?.longName ?? symbol,
      exchange: catalog?.exchange ?? result.quote?.exchangeName ?? 'OPRA',
      market: catalog?.market ?? 'US',
      currency: result.quote?.currency ?? catalog?.currency ?? 'USD',
      spotPrice,
      spotChange,
      spotChangePercent,
      lotSize: 100,
      selectedExpiry,
      expiries,
      rows,
      summary,
      dataSource: 'live',
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

export async function getOptionChain(
  symbolInput: string,
  expiryInput?: string
): Promise<OptionChainResponse | null> {
  const symbol = sanitizeSymbol(symbolInput);
  if (!symbol) return null;

  const expiry =
    expiryInput && EXPIRY_DATE_REGEX.test(expiryInput.trim())
      ? expiryInput.trim()
      : undefined;

  const cacheKey = `${symbol}:${expiry ?? 'default'}`;
  const cached = chainCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  let data: OptionChainResponse | null = null;
  if (symbol in INDIAN_OPTION_SLUGS) {
    data = await fetchIndianOptionChain(symbol, expiry);
  } else {
    data = await fetchYahooOptionChain(symbol, expiry);
  }

  if (data) {
    chainCache.set(cacheKey, { value: data, expiresAt: Date.now() + 15000 });
  }
  return data;
}
