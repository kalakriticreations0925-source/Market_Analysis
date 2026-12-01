import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BatchSignalItem,
  MarketRegion,
  MultiTimeframeSignalItem,
  TimeframeKey,
} from './src/types/market.ts';
import {
  DEFAULT_WATCHLIST_SYMBOLS,
  INDIAN_INDEX_SYMBOLS,
  MAJOR_INDEX_SYMBOLS,
  MARKET_CATALOG,
  US_INDEX_SYMBOLS,
} from './src/server/catalog.ts';
import {
  TIMEFRAME_MAP,
  getHistoricalBars,
  getQuotesBatch,
  sanitizeSymbol,
  searchSymbols,
} from './src/server/marketService.ts';
import { getNewsWithSentiment } from './src/server/newsService.ts';
import { getOptionChain, searchOptionDirectory } from './src/server/optionsService.ts';
import {
  DEFAULT_SIGNAL_CONFIG,
  classifyScoreAction,
  computeAllIndicators,
  computeBuySellSignal,
} from './src/lib/indicators.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefixed = process.argv.find((arg) => arg.startsWith(`${flag}=`));
  if (prefixed) {
    return prefixed.slice(flag.length + 1);
  }
  return undefined;
}

const cliPort = getCliArg('--port');
const resolvedPort = cliPort
  ? Number(cliPort)
  : process.env.NGINX_PORT
    ? Number(process.env.DEFAULT_APP_PORT) || 3000
    : Number(process.env.PORT) || 3000;
const PORT = Number.isFinite(resolvedPort) && resolvedPort > 0 ? resolvedPort : 3000;
const HOST = getCliArg('--host') ?? '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Health endpoint for readiness probes
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: Date.now() });
  });

  // 1. Market Catalog Endpoint
  app.get('/api/market/catalog', (_req, res) => {
    res.json({
      instruments: MARKET_CATALOG,
      defaultWatchlist: DEFAULT_WATCHLIST_SYMBOLS,
      majorIndices: MAJOR_INDEX_SYMBOLS,
      usIndices: US_INDEX_SYMBOLS,
      indianIndices: INDIAN_INDEX_SYMBOLS,
    });
  });

  // 2. Batch Real-Time Quotes Endpoint
  app.get('/api/market/quotes', async (req, res) => {
    try {
      const rawSymbols = typeof req.query.symbols === 'string' ? req.query.symbols : '';
      const requested = rawSymbols
        ? rawSymbols.split(',').map((s) => s.trim()).filter(Boolean)
        : [...MAJOR_INDEX_SYMBOLS, ...DEFAULT_WATCHLIST_SYMBOLS];

      const quotes = await getQuotesBatch(requested);
      res.json({ quotes, timestamp: Date.now() });
    } catch {
      res.status(500).json({ error: 'Failed to retrieve market quotes.' });
    }
  });

  // 3. Historical OHLCV Chart Data Endpoint
  app.get('/api/market/history/:symbol', async (req, res) => {
    try {
      const symbol = sanitizeSymbol(req.params.symbol ?? '');
      if (!symbol) {
        res.status(400).json({ error: 'Invalid ticker symbol format.' });
        return;
      }

      const rawTf = typeof req.query.timeframe === 'string' ? req.query.timeframe.trim() : '6M';
      const timeframe: TimeframeKey =
        rawTf in TIMEFRAME_MAP
          ? (rawTf as TimeframeKey)
          : rawTf.toUpperCase() in TIMEFRAME_MAP
            ? (rawTf.toUpperCase() as TimeframeKey)
            : '6M';

      const { bars, dataSource } = await getHistoricalBars(symbol, timeframe);
      res.json({
        symbol,
        timeframe,
        bars,
        dataSource,
        updatedAt: Date.now(),
      });
    } catch {
      res.status(500).json({ error: 'Failed to retrieve historical OHLCV bars.' });
    }
  });

  // 4. Symbol & Index Search Endpoint
  app.get('/api/market/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const results = await searchSymbols(q);
      res.json({ results });
    } catch {
      res.status(500).json({ error: 'Failed to search symbols.' });
    }
  });

  // 4B. Batch Technical Analysis Buy/Sell Signal Scanner Endpoint
  const signalCache = new Map<string, { item: BatchSignalItem; expiresAt: number }>();

  const computeSymbolSignal = async (
    symbol: string,
    timeframe: TimeframeKey
  ): Promise<BatchSignalItem> => {
    const cacheKey = `${symbol}:${timeframe}`;
    const cached = signalCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.item;
    }

    const { bars, dataSource } = await getHistoricalBars(symbol, timeframe);
    const indicators = computeAllIndicators(bars, DEFAULT_SIGNAL_CONFIG);
    const analysis = computeBuySellSignal(bars, indicators, DEFAULT_SIGNAL_CONFIG);

    const item: BatchSignalItem = {
      symbol,
      timeframe,
      action: analysis.action,
      score: analysis.score,
      buyCount: analysis.buyCount,
      neutralCount: analysis.neutralCount,
      sellCount: analysis.sellCount,
      entryPrice: analysis.entryPrice,
      currentPrice: analysis.currentPrice,
      stopLoss: analysis.stopLoss,
      target1: analysis.target1,
      target2: analysis.target2,
      riskReward: analysis.riskReward,
      supportLevel: analysis.supportLevel,
      resistanceLevel: analysis.resistanceLevel,
      rsiValue: analysis.rsiValue,
      supertrendState: analysis.supertrendState,
      macdState: analysis.macdState,
      summaryReason: analysis.summaryReason,
      signalTime: analysis.signalTime,
      signalAnchorType: analysis.signalAnchorType,
      outcome: analysis.outcome,
      outcomeTime: analysis.outcomeTime,
      pnlPercent: analysis.pnlPercent,
      recentWinRate: analysis.recentWinRate,
      recentTotalCalls: analysis.recentTotalCalls,
      dataSource,
    };

    const ttlMs = timeframe === '5m' || timeframe === '10m' || timeframe === '15m' ? 25000 : 45000;
    signalCache.set(cacheKey, { item, expiresAt: Date.now() + ttlMs });
    return item;
  };

  const resolveTimeframe = (raw: unknown, fallback: TimeframeKey = '15m'): TimeframeKey => {
    const val = typeof raw === 'string' ? raw.trim() : fallback;
    if (val in TIMEFRAME_MAP) return val as TimeframeKey;
    const upper = val.toUpperCase();
    if (upper in TIMEFRAME_MAP) return upper as TimeframeKey;
    return fallback;
  };

  app.get('/api/market/signals', async (req, res) => {
    try {
      const rawSymbols = typeof req.query.symbols === 'string' ? req.query.symbols : '';
      const requested = rawSymbols
        ? rawSymbols.split(',').map((s) => s.trim()).filter(Boolean)
        : DEFAULT_WATCHLIST_SYMBOLS;

      const safeSymbols = Array.from(
        new Set(requested.map(sanitizeSymbol).filter((s): s is string => s !== null))
      ).slice(0, 24);

      const timeframe = resolveTimeframe(req.query.timeframe, '15m');

      // Process in bounded batches of 6 to avoid upstream throttling
      const signals: BatchSignalItem[] = [];
      for (let i = 0; i < safeSymbols.length; i += 6) {
        const chunk = safeSymbols.slice(i, i + 6);
        const batchResults = await Promise.all(
          chunk.map((sym) => computeSymbolSignal(sym, timeframe))
        );
        signals.push(...batchResults);
      }

      res.json({
        timeframe,
        signals,
        updatedAt: Date.now(),
      });
    } catch {
      res.status(500).json({ error: 'Failed to compute technical analysis signals.' });
    }
  });

  // 4C. Multi-Timeframe Signal Confluence Endpoint (5m, 10m, 15m, 1h, Day)
  const MTF_PRESETS: Array<{ timeframe: TimeframeKey; label: string }> = [
    { timeframe: '5m', label: '5m' },
    { timeframe: '10m', label: '10m' },
    { timeframe: '15m', label: '15m' },
    { timeframe: '1h', label: '1h' },
    { timeframe: '6M', label: 'Day' },
  ];

  app.get('/api/market/signals/:symbol/mtf', async (req, res) => {
    try {
      const symbol = sanitizeSymbol(req.params.symbol ?? '');
      if (!symbol) {
        res.status(400).json({ error: 'Invalid ticker symbol format.' });
        return;
      }

      const items: MultiTimeframeSignalItem[] = await Promise.all(
        MTF_PRESETS.map(async (preset) => {
          const sig = await computeSymbolSignal(symbol, preset.timeframe);
          return {
            timeframe: preset.timeframe,
            label: preset.label,
            action: sig.action,
            score: sig.score,
            buyCount: sig.buyCount,
            neutralCount: sig.neutralCount,
            sellCount: sig.sellCount,
            rsiValue: sig.rsiValue,
            supertrendState: sig.supertrendState,
          };
        })
      );

      const avgScore = Math.round(
        items.reduce((acc, item) => acc + item.score, 0) / Math.max(1, items.length)
      );

      res.json({
        symbol,
        consensusAction: classifyScoreAction(avgScore),
        consensusScore: avgScore,
        timeframes: items,
        updatedAt: Date.now(),
      });
    } catch {
      res.status(500).json({ error: 'Failed to compute multi-timeframe signal confluence.' });
    }
  });

  // 4D. Optionable Stocks & Indices Directory + Live Search
  app.get('/api/market/options/directory', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const market = typeof req.query.market === 'string' ? req.query.market : 'ALL';
      const items = await searchOptionDirectory(q, market);
      res.json({ items });
    } catch {
      res.status(500).json({ error: 'Failed to load optionable stocks directory.' });
    }
  });

  // 4E. Live Option Chain Endpoint (All Indian NSE/BSE F&O + US Options)
  app.get('/api/market/options/:symbol', async (req, res) => {
    try {
      const symbol = sanitizeSymbol(req.params.symbol ?? '');
      if (!symbol) {
        res.status(400).json({ error: 'Invalid ticker symbol format.' });
        return;
      }

      const rawExpiry = typeof req.query.expiry === 'string' ? req.query.expiry.trim() : undefined;
      const chain = await getOptionChain(symbol, rawExpiry);
      if (!chain) {
        res.status(404).json({
          error: `No active F&O option chain found for ${symbol}. Cash-only stocks without listed derivatives contracts do not have option chains — try any NSE F&O stock (e.g. RELIANCE, AXISBANK, TITAN, HAL, SBIN) or US optionable stock (e.g. NVDA, AAPL, AMD, SPY).`,
        });
        return;
      }

      res.json(chain);
    } catch {
      res.status(500).json({ error: 'Failed to load live option chain data.' });
    }
  });

  // 5. Real-Time Dynamic Quote Stream (Server-Sent Events)
  app.get('/api/market/stream', async (req, res) => {
    const rawSymbols = typeof req.query.symbols === 'string' ? req.query.symbols : '';
    const requested = rawSymbols
      ? rawSymbols.split(',').map((s) => s.trim()).filter(Boolean)
      : [...MAJOR_INDEX_SYMBOLS, ...DEFAULT_WATCHLIST_SYMBOLS];

    const safeSymbols = Array.from(
      new Set(requested.map(sanitizeSymbol).filter((s): s is string => s !== null))
    ).slice(0, 30);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const cleanup = () => {
      closed = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    req.on('close', cleanup);
    res.on('error', cleanup);

    const safeWrite = (payload: unknown) => {
      if (closed || res.writableEnded || res.destroyed) {
        cleanup();
        return;
      }
      try {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      } catch {
        cleanup();
      }
    };

    try {
      let currentQuotes = await getQuotesBatch(safeSymbols);
      if (closed) return;

      safeWrite({ type: 'snapshot', quotes: currentQuotes, timestamp: Date.now() });

      // Refresh authentic market quotes every 8s (only live open exchanges change; closed exchanges hold official closing prices)
      timer = setInterval(async () => {
        if (closed || res.writableEnded || res.destroyed) {
          cleanup();
          return;
        }

        try {
          currentQuotes = await getQuotesBatch(safeSymbols);
          safeWrite({ type: 'tick', quotes: currentQuotes, timestamp: Date.now() });
        } catch {
          // Keep last verified exchange quotes on transient upstream errors
        }
      }, 8000);
    } catch {
      cleanup();
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // 6. Aggregated Financial News & Sentiment Analysis Endpoint
  app.get('/api/news', async (req, res) => {
    try {
      const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol : undefined;
      const symbol = rawSymbol ? sanitizeSymbol(rawSymbol) ?? undefined : undefined;
      const rawMarket = typeof req.query.market === 'string' ? req.query.market.toUpperCase() : 'ALL';
      const market: MarketRegion =
        rawMarket === 'IN' || rawMarket === 'US' ? rawMarket : 'ALL';
      const rawWatchlist = typeof req.query.watchlist === 'string' ? req.query.watchlist : '';
      const tracked = rawWatchlist
        ? rawWatchlist
            .split(',')
            .map(sanitizeSymbol)
            .filter((s): s is string => s !== null)
        : DEFAULT_WATCHLIST_SYMBOLS;

      const payload = await getNewsWithSentiment(symbol, tracked, market);
      res.json(payload);
    } catch {
      res.status(500).json({ error: 'Failed to aggregate financial news and sentiment.' });
    }
  });

  // Mount Vite middleware in development or static dist in production
  let viteServer: { close: () => Promise<void> } | null = null;

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`Meridian Markets server running on http://${HOST}:${PORT}`);
  });

  const shutdown = async () => {
    httpServer.close();
    if (viteServer) {
      await viteServer.close().catch(() => {});
    }
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Meridian Markets server:', err);
  process.exit(1);
});
