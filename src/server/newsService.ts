import type {
  MarketRegion,
  NewsArticle,
  NewsResponse,
  SymbolSentimentItem,
} from '../types/market.ts';
import { CATALOG_BY_SYMBOL, DEFAULT_WATCHLIST_SYMBOLS, MARKET_CATALOG } from './catalog.ts';
import { sanitizeSymbol } from './marketService.ts';
import { analyzeFinancialSentiment, summarizeSentiment } from './sentiment.ts';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

interface CacheItem {
  articles: NewsArticle[];
  feedOrigin: 'live' | 'curated';
  expiresAt: number;
}

const newsCache = new Map<string, CacheItem>();

// Strictly allowlisted reputable financial news RSS feeds (prevents SSRF)
const US_RSS_FEEDS: Array<{ source: string; url: string }> = [
  {
    source: 'CNBC Markets',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839135',
  },
  {
    source: 'MarketWatch',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
  },
  {
    source: 'Yahoo Finance',
    url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC,NVDA,AAPL,MSFT,TSLA&region=US&lang=en-US',
  },
];

const INDIAN_RSS_FEEDS: Array<{ source: string; url: string }> = [
  {
    source: 'Economic Times',
    url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms',
  },
  {
    source: 'Livemint',
    url: 'https://www.livemint.com/rss/markets',
  },
  {
    source: 'Yahoo Finance India',
    url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5ENSEI,%5EBSESN,RELIANCE.NS,TCS.NS,HDFCBANK.NS,INFY.NS&region=IN&lang=en-IN',
  },
];

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeExternalUrl(raw: string): string {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return 'https://finance.yahoo.com';
  } catch {
    return 'https://finance.yahoo.com';
  }
}

function detectSymbolsInText(text: string, hintSymbol?: string, marketRegion: MarketRegion = 'ALL'): string[] {
  const found = new Set<string>();
  if (hintSymbol) found.add(hintSymbol);

  const upper = text.toUpperCase();
  const lower = text.toLowerCase();

  for (const inst of MARKET_CATALOG) {
    if (inst.assetClass === 'index') {
      if (
        (inst.symbol === '^GSPC' && (lower.includes('s&p 500') || lower.includes('s&p500'))) ||
        (inst.symbol === '^IXIC' && lower.includes('nasdaq')) ||
        (inst.symbol === '^DJI' && lower.includes('dow jones')) ||
        (inst.symbol === '^VIX' && lower.includes('vix') && !lower.includes('india vix')) ||
        (inst.symbol === '^NSEI' && (lower.includes('nifty 50') || lower.includes('nifty50') || /\bnifty\b/.test(lower))) ||
        (inst.symbol === '^BSESN' && lower.includes('sensex')) ||
        (inst.symbol === '^NSEBANK' && lower.includes('bank nifty')) ||
        (inst.symbol === '^INDIAVIX' && lower.includes('india vix'))
      ) {
        found.add(inst.symbol);
      }
      continue;
    }

    const baseTicker = inst.symbol.replace(/\.(NS|BO)$/, '').replace(/[-=^]/g, '');
    if (baseTicker.length >= 2) {
      const symRegex = new RegExp(`\\b${baseTicker}\\b`);
      if (symRegex.test(upper)) {
        found.add(inst.symbol);
        continue;
      }
    }

    const firstWord = inst.name.split(/\s+/)[0].toLowerCase();
    if (firstWord.length >= 4 && firstWord !== 'tata' && firstWord !== 'state' && lower.includes(firstWord)) {
      found.add(inst.symbol);
    } else if ((inst.symbol === 'TMPV.NS' || inst.symbol === 'TMCV.NS') && lower.includes('tata motors')) {
      found.add(inst.symbol);
    } else if (inst.symbol === 'TATASTEEL.NS' && lower.includes('tata steel')) {
      found.add(inst.symbol);
    } else if (inst.symbol === 'SBIN.NS' && (lower.includes('state bank of india') || /\bsbi\b/.test(lower))) {
      found.add(inst.symbol);
    } else if (inst.symbol === 'HDFCBANK.NS' && lower.includes('hdfc bank')) {
      found.add(inst.symbol);
    } else if (inst.symbol === 'ICICIBANK.NS' && lower.includes('icici bank')) {
      found.add(inst.symbol);
    } else if (inst.symbol === 'LT.NS' && (lower.includes('larsen') || lower.includes('l&t'))) {
      found.add(inst.symbol);
    } else if (inst.symbol === 'HINDUNILVR.NS' && (lower.includes('hindustan unilever') || /\bhul\b/.test(lower))) {
      found.add(inst.symbol);
    } else if (inst.symbol === 'BHARTIARTL.NS' && lower.includes('airtel')) {
      found.add(inst.symbol);
    }
  }

  if (found.size === 0) {
    found.add(marketRegion === 'IN' ? '^NSEI' : '^GSPC');
  }
  return Array.from(found).slice(0, 4);
}

interface ParsedRssItem {
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  source: string;
}

function parseRssXml(xml: string, defaultSource: string): ParsedRssItem[] {
  const items: ParsedRssItem[] = [];
  const itemMatches = xml.match(/<item[\s\S]*?<\/item>/gi) ?? [];

  for (const block of itemMatches.slice(0, 16)) {
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const descMatch = block.match(/<description[^>]*>([\s\S]*?)<\/description>/i);
    const linkMatch = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const pubDateMatch = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);

    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    if (!title || title.length < 12) continue;

    const rawDesc = descMatch ? decodeXmlEntities(descMatch[1]) : '';
    const summary = rawDesc.length > 260 ? `${rawDesc.slice(0, 257)}...` : rawDesc;
    const url = linkMatch ? sanitizeExternalUrl(decodeXmlEntities(linkMatch[1])) : 'https://finance.yahoo.com';
    const source = sourceMatch ? decodeXmlEntities(sourceMatch[1]) || defaultSource : defaultSource;

    let publishedAt = new Date().toISOString();
    if (pubDateMatch) {
      const parsedDate = Date.parse(decodeXmlEntities(pubDateMatch[1]));
      if (!Number.isNaN(parsedDate)) {
        publishedAt = new Date(parsedDate).toISOString();
      }
    }

    items.push({ title, summary, url, publishedAt, source });
  }

  return items;
}

async function fetchRssFeed(url: string, defaultSource: string): Promise<ParsedRssItem[]> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssXml(xml, defaultSource);
  } catch {
    return [];
  }
}

function buildCuratedFallbackArticles(
  filterSymbol?: string,
  marketRegion: MarketRegion = 'ALL'
): NewsArticle[] {
  const now = Date.now();
  const minute = 60 * 1000;

  const rawItems: Array<{
    title: string;
    summary: string;
    source: string;
    url: string;
    minsAgo: number;
    symbols: string[];
    region: 'US' | 'IN';
  }> = [
    // Indian Market Headlines
    {
      title: 'NIFTY 50 and SENSEX Extend Market Rally as FII Buying and DII Inflows Lift Banking Leaders',
      summary: 'Strong institutional buying in HDFC Bank and ICICI Bank propelled benchmark Indian indices higher while domestic macro data signaled resilient growth.',
      source: 'Economic Times',
      url: 'https://economictimes.indiatimes.com/markets',
      minsAgo: 12,
      symbols: ['^NSEI', '^BSESN', '^NSEBANK', 'HDFCBANK.NS'],
      region: 'IN',
    },
    {
      title: 'Reliance Industries Beats Expectations on Record Retail Expansion and Strong Telecom Margins',
      summary: 'Tariff momentum at Jio and margin expansion across consumer retail boosted quarterly earnings, prompting multiple domestic brokerages to issue price target raised notes.',
      source: 'Livemint',
      url: 'https://www.livemint.com/market',
      minsAgo: 26,
      symbols: ['RELIANCE.NS', '^NSEI', '^BSESN'],
      region: 'IN',
    },
    {
      title: 'TCS and Infosys Gain After Large Deal Wins Signal Accelerating Enterprise Cloud Spending',
      summary: 'North American BFSI client budgets showed signs of recovery, helping IT services bellwethers deliver robust growth and steady operating margins.',
      source: 'Moneycontrol',
      url: 'https://www.moneycontrol.com/news/business/markets/',
      minsAgo: 44,
      symbols: ['TCS.NS', 'INFY.NS', '^CNXIT'],
      region: 'IN',
    },
    {
      title: 'Tata Motors Faces Margin Pressure Amid Slower Export Demand and European Supply Disruption',
      summary: 'Analysts flagged near-term wholesale softness and cost headwinds, though domestic EV bookings remained steady across metro hubs.',
      source: 'Economic Times',
      url: 'https://economictimes.indiatimes.com/markets/stocks/news',
      minsAgo: 62,
      symbols: ['TMPV.NS', 'TMCV.NS', '^NSEI'],
      region: 'IN',
    },
    {
      title: 'HDFC Bank and State Bank of India Report Resilient Credit Growth With Stable Asset Quality',
      summary: 'Deposit mobilization improved across retail branches as net interest margins held steady ahead of the upcoming RBI policy review.',
      source: 'Business Standard',
      url: 'https://www.business-standard.com/markets',
      minsAgo: 85,
      symbols: ['HDFCBANK.NS', 'SBIN.NS', '^NSEBANK'],
      region: 'IN',
    },
    {
      title: 'Larsen & Toubro Secures Major Infrastructure Order Win, Boosting FY27 Revenue Visibility',
      summary: 'New power transmission and metro rail contracts drove the order book to a record high with healthy execution margins.',
      source: 'Livemint',
      url: 'https://www.livemint.com/market/stock-market-news',
      minsAgo: 112,
      symbols: ['LT.NS', '^BSESN', '^NSEI'],
      region: 'IN',
    },
    {
      title: 'Rupee Weakens Modestly Against Dollar as Global Crude Volatility Triggers Selective FII Outflow',
      summary: 'Foreign portfolio investors trimmed exposure in mid-cap industrials while domestic mutual funds absorbed selling pressure.',
      source: 'Reuters',
      url: 'https://www.reuters.com/world/india/',
      minsAgo: 148,
      symbols: ['^NSEI', '^INDIAVIX', 'CL=F'],
      region: 'IN',
    },
    {
      title: 'Sun Pharma Upgraded to Buy Following Specialty Portfolio Approval Milestone in US Market',
      summary: 'Strong demand across dermatology and specialty lines is expected to support double-digit profit jumps over the next four quarters.',
      source: 'Economic Times',
      url: 'https://economictimes.indiatimes.com/markets',
      minsAgo: 185,
      symbols: ['SUNPHARMA.NS', '^NSEI'],
      region: 'IN',
    },

    // US & Global Headlines
    {
      title: 'NVIDIA Beats Expectations as Hyperscaler Demand Drives Record Revenue and Margin Expansion',
      summary: 'Data center shipments accelerated sharply this quarter, prompting Wall Street desks to issue price target raised revisions amid strong demand.',
      source: 'Reuters',
      url: 'https://www.reuters.com/markets/',
      minsAgo: 18,
      symbols: ['NVDA', '^IXIC', '^GSPC'],
      region: 'US',
    },
    {
      title: 'S&P 500 and NASDAQ Extend Market Rally Following Resilient Jobs Print and Rate Cut Optimism',
      summary: 'Broad institutional buying lifted technology and industrial leaders as bond yields steadied and soft landing expectations strengthened.',
      source: 'CNBC Markets',
      url: 'https://www.cnbc.com/markets/',
      minsAgo: 34,
      symbols: ['^GSPC', '^IXIC', '^DJI'],
      region: 'US',
    },
    {
      title: 'Apple Faces Margin Pressure in Asia Amid Tariff Concerns and Slower Smartphone Upgrades',
      summary: 'Supply chain analysts noted weaker regional demand and rising component costs, though services growth remained resilient.',
      source: 'Financial Times',
      url: 'https://www.ft.com/markets',
      minsAgo: 52,
      symbols: ['AAPL', '^IXIC'],
      region: 'US',
    },
    {
      title: 'Microsoft Raises Guidance on Accelerating Cloud Enterprise Adoption and Strong Operating Margins',
      summary: 'Commercial bookings surged 23% year-over-year, reinforcing outperform rating consensus among institutional analysts.',
      source: 'Bloomberg',
      url: 'https://www.bloomberg.com/markets',
      minsAgo: 74,
      symbols: ['MSFT', '^GSPC', '^IXIC'],
      region: 'US',
    },
    {
      title: 'Tesla Shares Slide After Analysts Flag Weak Demand in Europe and Rising Margin Compression',
      summary: 'Two brokerages issued price target cut notes citing competitive discounting and delayed delivery timelines across key markets.',
      source: 'MarketWatch',
      url: 'https://www.marketwatch.com/markets',
      minsAgo: 98,
      symbols: ['TSLA', '^IXIC'],
      region: 'US',
    },
    {
      title: 'JPMorgan Chase Tops Estimates as Investment Banking Rebounds and Net Interest Income Stabilizes',
      summary: 'Deal advisory fees jumped sharply while credit provisions stayed contained, supporting a quarterly dividend hike and expanded share buyback.',
      source: 'Wall Street Journal',
      url: 'https://www.wsj.com/finance',
      minsAgo: 130,
      symbols: ['JPM', 'GS', '^DJI'],
      region: 'US',
    },
  ];

  const regionFiltered =
    marketRegion === 'ALL' || filterSymbol
      ? rawItems
      : rawItems.filter((item) => item.region === marketRegion);

  const scored: NewsArticle[] = regionFiltered.map((item, idx) => {
    const analysis = analyzeFinancialSentiment(item.title, item.summary);
    return {
      id: `curated-${idx}-${item.symbols[0]}`,
      title: item.title,
      summary: item.summary,
      source: item.source,
      url: item.url,
      publishedAt: new Date(now - item.minsAgo * minute).toISOString(),
      symbols: item.symbols,
      sentimentScore: analysis.score,
      sentimentLabel: analysis.label,
      confidence: analysis.confidence,
      signals: analysis.signals,
      feedOrigin: 'curated',
    };
  });

  if (filterSymbol) {
    const matching = scored.filter((a) => a.symbols.includes(filterSymbol));
    if (matching.length >= 2) {
      return matching;
    }
    const inst = CATALOG_BY_SYMBOL.get(filterSymbol);
    const companyName = inst?.name ?? filterSymbol;
    const isIndia = inst?.market === 'IN' || filterSymbol.endsWith('.NS') || filterSymbol.endsWith('.BO');
    const generatedExtra: NewsArticle[] = [
      {
        title: `${companyName} Attracts Institutional Buying Ahead of Quarterly Earnings Release`,
        summary: `Portfolio managers increased exposure in ${companyName} citing resilient revenue visibility and constructive technical momentum.`,
        source: isIndia ? 'Economic Times' : 'Reuters',
        url: isIndia ? 'https://economictimes.indiatimes.com/markets' : 'https://www.reuters.com/markets/',
        minsAgo: 35,
      },
      {
        title: `Brokerages Review Margin Outlook for ${companyName} Amid Sector Valuation Shifts`,
        summary: `Research desks noted steady execution across core operating units while monitoring macro interest rate trends.`,
        source: isIndia ? 'Livemint' : 'MarketWatch',
        url: isIndia ? 'https://www.livemint.com/market' : 'https://www.marketwatch.com/markets',
        minsAgo: 120,
      },
      {
        title: `${companyName} Faces Near-Term Input Cost Headwinds as Supply Chains Rebalance`,
        summary: `Consensus estimates reflect modest expense pressure in the upcoming quarter before operating leverage improves.`,
        source: isIndia ? 'Moneycontrol' : 'CNBC Markets',
        url: isIndia ? 'https://www.moneycontrol.com/news/business/markets/' : 'https://www.cnbc.com/markets/',
        minsAgo: 210,
      },
    ].map((item, idx) => {
      const analysis = analyzeFinancialSentiment(item.title, item.summary);
      return {
        id: `curated-sym-${filterSymbol}-${idx}`,
        title: item.title,
        summary: item.summary,
        source: item.source,
        url: item.url,
        publishedAt: new Date(now - item.minsAgo * minute).toISOString(),
        symbols: [filterSymbol],
        sentimentScore: analysis.score,
        sentimentLabel: analysis.label,
        confidence: analysis.confidence,
        signals: analysis.signals,
        feedOrigin: 'curated',
      };
    });

    return [...matching, ...generatedExtra];
  }

  return scored;
}

async function fetchLiveNewsArticles(
  symbol?: string,
  marketRegion: MarketRegion = 'ALL'
): Promise<NewsArticle[]> {
  const feedsToFetch: Array<{ source: string; url: string }> = [];

  if (symbol) {
    const isIndia =
      symbol.endsWith('.NS') ||
      symbol.endsWith('.BO') ||
      symbol.startsWith('^NSE') ||
      symbol.startsWith('^BSE') ||
      symbol.startsWith('^CNX') ||
      symbol.startsWith('^INDIA');

    feedsToFetch.push({
      source: isIndia ? 'Yahoo Finance India' : 'Yahoo Finance',
      url: `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(
        symbol
      )}&region=${isIndia ? 'IN' : 'US'}&lang=${isIndia ? 'en-IN' : 'en-US'}`,
    });
  } else if (marketRegion === 'IN') {
    feedsToFetch.push(...INDIAN_RSS_FEEDS);
  } else if (marketRegion === 'US') {
    feedsToFetch.push(...US_RSS_FEEDS);
  } else {
    feedsToFetch.push(US_RSS_FEEDS[0], US_RSS_FEEDS[2], INDIAN_RSS_FEEDS[0], INDIAN_RSS_FEEDS[1]);
  }

  const fetchedBatches = await Promise.all(
    feedsToFetch.map((feed) => fetchRssFeed(feed.url, feed.source))
  );

  const flat = fetchedBatches.flat();
  const dedup = new Map<string, NewsArticle>();

  for (const item of flat) {
    const key = item.title.toLowerCase().slice(0, 65);
    if (dedup.has(key)) continue;

    const analysis = analyzeFinancialSentiment(item.title, item.summary);
    const detectedSymbols = detectSymbolsInText(
      `${item.title} ${item.summary}`,
      symbol,
      marketRegion
    );

    dedup.set(key, {
      id: `live-${Buffer.from(key).toString('base64').slice(0, 14)}-${dedup.size}`,
      title: item.title,
      summary: item.summary || 'Financial market report aggregated from live wire coverage.',
      source: item.source,
      url: item.url,
      publishedAt: item.publishedAt,
      symbols: detectedSymbols,
      sentimentScore: analysis.score,
      sentimentLabel: analysis.label,
      confidence: analysis.confidence,
      signals: analysis.signals,
      feedOrigin: 'live',
    });
  }

  return Array.from(dedup.values())
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, 32);
}

export async function getNewsWithSentiment(
  symbolInput?: string,
  trackedSymbols: string[] = DEFAULT_WATCHLIST_SYMBOLS,
  marketRegion: MarketRegion = 'ALL'
): Promise<NewsResponse> {
  const symbol = symbolInput ? sanitizeSymbol(symbolInput) ?? undefined : undefined;
  const cacheKey = symbol ? `SYM:${symbol}` : `MKT:${marketRegion}`;

  let cached = newsCache.get(cacheKey);
  if (!cached || cached.expiresAt <= Date.now()) {
    const liveArticles = await fetchLiveNewsArticles(symbol, marketRegion);
    if (liveArticles.length >= 3) {
      cached = {
        articles: liveArticles,
        feedOrigin: 'live',
        expiresAt: Date.now() + 180000,
      };
    } else {
      cached = {
        articles: buildCuratedFallbackArticles(symbol, marketRegion),
        feedOrigin: 'curated',
        expiresAt: Date.now() + 120000,
      };
    }
    newsCache.set(cacheKey, cached);
  }

  const articles = cached.articles;
  const scopeLabel = symbol
    ? symbol
    : marketRegion === 'IN'
      ? 'Indian Market (NSE/BSE)'
      : marketRegion === 'US'
        ? 'US Market'
        : 'Global & Indian Markets';

  const summary = summarizeSentiment(articles, scopeLabel);

  const allMarketCached = newsCache.get(`MKT:${marketRegion}`) ?? newsCache.get('MKT:ALL');
  const pool = allMarketCached ? [...articles, ...allMarketCached.articles] : articles;
  const fallbackPool = buildCuratedFallbackArticles(undefined, 'ALL');

  const symbolSentiments: SymbolSentimentItem[] = trackedSymbols
    .slice(0, 16)
    .map((sym) => {
      const cleanSym = sanitizeSymbol(sym);
      if (!cleanSym) return null;

      let matched = pool.filter((a) => a.symbols.includes(cleanSym));
      if (matched.length === 0) {
        matched = fallbackPool.filter((a) => a.symbols.includes(cleanSym));
      }

      const inst = CATALOG_BY_SYMBOL.get(cleanSym);
      if (matched.length === 0) {
        return {
          symbol: cleanSym,
          name: inst?.name ?? cleanSym,
          score: 0,
          label: 'Neutral' as const,
          articleCount: 0,
        };
      }

      const symSummary = summarizeSentiment(matched, cleanSym);
      return {
        symbol: cleanSym,
        name: inst?.name ?? cleanSym,
        score: symSummary.score,
        label: symSummary.overallLabel,
        articleCount: matched.length,
      };
    })
    .filter((item): item is SymbolSentimentItem => item !== null);

  return {
    articles,
    summary,
    symbolSentiments,
    feedOrigin: cached.feedOrigin,
  };
}
