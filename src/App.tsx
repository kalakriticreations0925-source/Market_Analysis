import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CandlestickChart,
  Compass,
  Layers,
  LayoutDashboard,
  Menu,
  Moon,
  Newspaper,
  Pause,
  Play,
  Plus,
  Search,
  Sun,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  ActiveTab,
  BatchSignalItem,
  CatalogInstrument,
  ChartDrawing,
  ChartType,
  IndicatorConfig,
  MarketRegion,
  NewsResponse,
  OHLCVBar,
  RecordedSignalEntry,
  StockQuote,
  TimeframeKey,
} from './types/market.ts';
import {
  formatPrice,
  formatSignedPercent,
  getDisplayTicker,
} from './lib/format.ts';
import {
  buildRecordKey,
  evaluateRecordedEntryLive,
  formatTimeframeShort,
  getLocalSessionDate,
  isDirectionalAction,
  loadRecordedSignals,
  saveRecordedSignals,
} from './lib/signalLedger.ts';
import { MarketOverview } from './components/overview/MarketOverview.tsx';
import { ChartStudio } from './components/chart/ChartStudio.tsx';
import { SignalsScannerView } from './components/signals/SignalsScannerView.tsx';
import { OptionChainView } from './components/options/OptionChainView.tsx';
import { NewsSentimentView } from './components/news/NewsSentimentView.tsx';
import { MarketScreener } from './components/screener/MarketScreener.tsx';
import { SymbolSearchModal } from './components/layout/SymbolSearchModal.tsx';

const DEFAULT_WATCHLIST = [
  'RELIANCE.NS',
  'TCS.NS',
  'HDFCBANK.NS',
  'ICICIBANK.NS',
  'INFY.NS',
  'TMPV.NS',
  'TMCV.NS',
  'NVDA',
  'AAPL',
  'MSFT',
  'GOOGL',
  'AMZN',
  'TSLA',
];
const US_INDICES = ['^GSPC', '^IXIC', '^DJI', '^VIX'];
const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK', '^INDIAVIX'];
const MAJOR_INDICES = [...US_INDICES, ...INDIAN_INDICES];

const DEFAULT_INDICATORS: IndicatorConfig = {
  sma20: true,
  sma50: true,
  ema12: false,
  ema26: false,
  bollinger: false,
  supertrend: true,
  volume: true,
  rsi: true,
  macd: false,
  signals: true,
  sma20Period: 20,
  sma50Period: 50,
  rsiPeriod: 14,
  bbPeriod: 20,
  bbStdDev: 2,
};

const STORAGE_KEYS = {
  watchlist: 'meridian_watchlist_v2',
  drawings: 'meridian_drawings_v1',
  indicators: 'meridian_indicators_v1',
  theme: 'meridian_theme_v1',
  region: 'meridian_region_v1',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [marketRegion, setMarketRegion] = useState<MarketRegion>(() =>
    readStorage<MarketRegion>(STORAGE_KEYS.region, 'ALL')
  );
  const [selectedSymbol, setSelectedSymbol] = useState<string>('RELIANCE.NS');
  const [trackedSymbols, setTrackedSymbols] = useState<string[]>(() => {
    const saved = readStorage<string[]>(STORAGE_KEYS.watchlist, DEFAULT_WATCHLIST);
    // Migrate delisted TATAMOTORS.NS -> active demerged TMPV.NS & TMCV.NS
    if (saved.includes('TATAMOTORS.NS') || saved.includes('TATAMOTORS.BO')) {
      const migrated: string[] = [];
      for (const sym of saved) {
        if (sym === 'TATAMOTORS.NS' || sym === 'TATAMOTORS.BO') {
          if (!migrated.includes('TMPV.NS')) migrated.push('TMPV.NS');
          if (!migrated.includes('TMCV.NS')) migrated.push('TMCV.NS');
        } else if (!migrated.includes(sym)) {
          migrated.push(sym);
        }
      }
      return migrated;
    }
    return saved;
  });
  const [timeframe, setTimeframe] = useState<TimeframeKey>('6M');
  const [chartType, setChartType] = useState<ChartType>('candlestick');
  const [indicatorConfig, setIndicatorConfig] = useState<IndicatorConfig>(() => ({
    ...DEFAULT_INDICATORS,
    ...readStorage<Partial<IndicatorConfig>>(STORAGE_KEYS.indicators, {}),
  }));
  const [drawings, setDrawings] = useState<ChartDrawing[]>(() =>
    readStorage<ChartDrawing[]>(STORAGE_KEYS.drawings, [])
  );

  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = readStorage<string | null>(STORAGE_KEYS.theme, null);
    return saved === 'dark';
  });

  const [catalog, setCatalog] = useState<CatalogInstrument[]>([]);
  const [quotesMap, setQuotesMap] = useState<Map<string, StockQuote>>(new Map());
  const [bars, setBars] = useState<OHLCVBar[]>([]);
  const [loadingBars, setLoadingBars] = useState<boolean>(false);

  const [marketNews, setMarketNews] = useState<NewsResponse | null>(null);
  const [symbolNews, setSymbolNews] = useState<NewsResponse | null>(null);
  const [newsScopeMode, setNewsScopeMode] = useState<'market' | 'symbol'>('market');
  const [loadingNews, setLoadingNews] = useState<boolean>(false);
  const [batchSignals, setBatchSignals] = useState<BatchSignalItem[]>([]);
  const [loadingSignals, setLoadingSignals] = useState<boolean>(false);
  const [recordedSignals, setRecordedSignals] = useState<RecordedSignalEntry[]>(() =>
    loadRecordedSignals()
  );

  const [streamPaused, setStreamPaused] = useState<boolean>(false);
  const [streamStatus, setStreamStatus] = useState<'connected' | 'reconnecting' | 'paused'>(
    'reconnecting'
  );
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  const selectedSymbolRef = useRef(selectedSymbol);
  selectedSymbolRef.current = selectedSymbol;

  // Sync Tailwind dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, JSON.stringify(isDark ? 'dark' : 'light'));
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Persist user watchlist, drawings, and indicator settings
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.watchlist, JSON.stringify(trackedSymbols));
    } catch {
      // ignore
    }
  }, [trackedSymbols]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.drawings, JSON.stringify(drawings));
    } catch {
      // ignore
    }
  }, [drawings]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.indicators, JSON.stringify(indicatorConfig));
    } catch {
      // ignore
    }
  }, [indicatorConfig]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.region, JSON.stringify(marketRegion));
    } catch {
      // ignore
    }
  }, [marketRegion]);

  useEffect(() => {
    saveRecordedSignals(recordedSignals);
  }, [recordedSignals]);

  // Keyboard shortcut '/' to open search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (!inInput && e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 1. Load initial market catalog + hydrate live quotes for all catalog instruments
  useEffect(() => {
    let active = true;
    fetch('/api/market/catalog')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { instruments?: CatalogInstrument[] } | null) => {
        if (!active || !data?.instruments) return;
        setCatalog(data.instruments);

        const allSymbols = data.instruments.map((inst) => inst.symbol).join(',');
        if (allSymbols) {
          fetch(`/api/market/quotes?symbols=${encodeURIComponent(allSymbols)}`)
            .then((qr) => (qr.ok ? qr.json() : null))
            .then((qData: { quotes?: StockQuote[] } | null) => {
              if (!active || !Array.isArray(qData?.quotes)) return;
              setQuotesMap((prev) => {
                const next = new Map(prev);
                for (const q of qData.quotes!) {
                  next.set(q.symbol, q);
                }
                return next;
              });
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // 2. Real-time SSE Quote Stream for all tracked symbols + major indices + selected symbol
  const allStreamSymbols = useMemo(() => {
    return Array.from(new Set([...MAJOR_INDICES, ...trackedSymbols, selectedSymbol]));
  }, [trackedSymbols, selectedSymbol]);

  const streamSymbolsParam = useMemo(() => allStreamSymbols.join(','), [allStreamSymbols]);

  useEffect(() => {
    if (streamPaused) {
      setStreamStatus('paused');
      return;
    }

    setStreamStatus('reconnecting');
    const url = `/api/market/stream?symbols=${encodeURIComponent(streamSymbolsParam)}`;
    const es = new EventSource(url);

    es.onopen = () => {
      setStreamStatus('connected');
    };

    es.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as {
          type: 'snapshot' | 'tick';
          quotes: StockQuote[];
        };
        if (!Array.isArray(payload.quotes)) return;

        setStreamStatus('connected');
        setQuotesMap((prev) => {
          const next = new Map(prev);
          for (const q of payload.quotes) {
            next.set(q.symbol, q);
          }
          return next;
        });

        // Dynamically update the live last bar of the active chart
        const activeQuote = payload.quotes.find((q) => q.symbol === selectedSymbolRef.current);
        if (activeQuote) {
          setBars((prevBars) => {
            if (prevBars.length === 0) return prevBars;
            const last = prevBars[prevBars.length - 1];
            const updatedLast: OHLCVBar = {
              ...last,
              close: activeQuote.price,
              high: Math.max(last.high, activeQuote.price),
              low: Math.min(last.low, activeQuote.price),
            };
            const clone = prevBars.slice(0, -1);
            clone.push(updatedLast);
            return clone;
          });
        }
      } catch {
        // ignore malformed chunk
      }
    };

    es.onerror = () => {
      setStreamStatus('reconnecting');
    };

    return () => {
      es.close();
    };
  }, [streamSymbolsParam, streamPaused]);

  // 3. Load historical OHLCV bars whenever selectedSymbol or timeframe changes
  useEffect(() => {
    const controller = new AbortController();
    setLoadingBars(true);

    fetch(
      `/api/market/history/${encodeURIComponent(selectedSymbol)}?timeframe=${encodeURIComponent(
        timeframe
      )}`,
      { signal: controller.signal }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { bars?: OHLCVBar[] } | null) => {
        if (data?.bars) {
          setBars(data.bars);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingBars(false);
        }
      });

    return () => controller.abort();
  }, [selectedSymbol, timeframe]);

  // 4. Fetch Market-Wide News & Sentiment (region-aware)
  const fetchMarketNews = useCallback(async () => {
    setLoadingNews(true);
    try {
      const res = await fetch(
        `/api/news?market=${encodeURIComponent(marketRegion)}&watchlist=${encodeURIComponent(
          trackedSymbols.join(',')
        )}`
      );
      if (res.ok) {
        const data = (await res.json()) as NewsResponse;
        setMarketNews(data);
      }
    } catch {
      // ignore
    } finally {
      setLoadingNews(false);
    }
  }, [trackedSymbols, marketRegion]);

  // 5. Fetch Symbol-Specific News & Sentiment
  const fetchSymbolNews = useCallback(
    async (symbol: string) => {
      setLoadingNews(true);
      try {
        const res = await fetch(
          `/api/news?symbol=${encodeURIComponent(symbol)}&watchlist=${encodeURIComponent(
            trackedSymbols.join(',')
          )}`
        );
        if (res.ok) {
          const data = (await res.json()) as NewsResponse;
          setSymbolNews(data);
        }
      } catch {
        // ignore
      } finally {
        setLoadingNews(false);
      }
    },
    [trackedSymbols]
  );

  useEffect(() => {
    fetchMarketNews();
  }, [fetchMarketNews]);

  useEffect(() => {
    fetchSymbolNews(selectedSymbol);
  }, [selectedSymbol, fetchSymbolNews]);

  // 6. Fetch Live Technical Analysis Buy/Sell Signals for Tracked Watchlist & Indices
  const signalSymbolsParam = useMemo(() => {
    return Array.from(new Set([...trackedSymbols, '^NSEI', '^BSESN', '^GSPC', '^IXIC']))
      .slice(0, 24)
      .join(',');
  }, [trackedSymbols]);

  const fetchBatchSignals = useCallback(async () => {
    if (!signalSymbolsParam) return;
    setLoadingSignals(true);
    try {
      const res = await fetch(
        `/api/market/signals?symbols=${encodeURIComponent(
          signalSymbolsParam
        )}&timeframe=${encodeURIComponent(timeframe)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { signals?: BatchSignalItem[] };
        if (Array.isArray(data.signals)) {
          setBatchSignals(data.signals);
        }
      }
    } catch {
      // ignore transient network failure
    } finally {
      setLoadingSignals(false);
    }
  }, [signalSymbolsParam, timeframe]);

  useEffect(() => {
    fetchBatchSignals();
  }, [fetchBatchSignals]);

  const signalsBySymbol = useMemo(() => {
    const map = new Map<string, BatchSignalItem>();
    for (const item of batchSignals) {
      map.set(item.symbol, item);
    }
    return map;
  }, [batchSignals]);

  // Auto-record first session analysis per (symbol + timeframe + sessionDate) so Market Open / Signal Trigger
  // levels are permanently captured and can be verified later in the day without shifting.
  useEffect(() => {
    if (batchSignals.length === 0) return;

    setRecordedSignals((prev) => {
      const existingKeys = new Set(
        prev.map((e) => buildRecordKey(e.symbol, e.timeframe, e.signalTime))
      );
      const existingAutoSessionKeys = new Set(
        prev
          .filter((e) => e.source === 'auto_open')
          .map((e) => `${e.symbol}::${formatTimeframeShort(e.timeframe)}::${e.sessionDate}`)
      );

      const additions: RecordedSignalEntry[] = [];
      for (const sig of batchSignals) {
        if (
          !isDirectionalAction(sig.action) ||
          sig.stopLoss === null ||
          sig.target1 === null ||
          sig.target2 === null
        ) {
          continue;
        }
        const sessionDate = getLocalSessionDate(sig.signalTime);
        const recKey = buildRecordKey(sig.symbol, sig.timeframe, sig.signalTime);
        const autoKey = `${sig.symbol}::${formatTimeframeShort(sig.timeframe)}::${sessionDate}`;
        if (existingKeys.has(recKey) || existingAutoSessionKeys.has(autoKey)) {
          continue;
        }

        const q = quotesMap.get(sig.symbol);
        const isIndia =
          q?.market === 'IN' ||
          sig.symbol.endsWith('.NS') ||
          sig.symbol.endsWith('.BO') ||
          sig.symbol.startsWith('^NSE') ||
          sig.symbol.startsWith('^BSE');

        existingKeys.add(recKey);
        existingAutoSessionKeys.add(autoKey);
        additions.push({
          id: `rec-${sig.symbol}-${formatTimeframeShort(sig.timeframe)}-${sig.signalTime}`,
          symbol: sig.symbol,
          name: q?.name ?? sig.symbol,
          exchange: q?.exchange ?? (isIndia ? 'NSE' : 'NASDAQ'),
          currency: q?.currency ?? (isIndia ? 'INR' : 'USD'),
          timeframe: sig.timeframe,
          action: sig.action,
          score: sig.score,
          entryPrice: sig.entryPrice,
          stopLoss: sig.stopLoss,
          target1: sig.target1,
          target2: sig.target2,
          signalTime: sig.signalTime,
          recordedAt: Date.now(),
          sessionDate,
          anchorType: sig.signalAnchorType,
          source: 'auto_open',
          summaryReason: sig.summaryReason,
          outcome: sig.outcome,
          outcomeTime: sig.outcomeTime,
          highestSeen: Math.max(sig.entryPrice, sig.currentPrice, q?.price ?? sig.currentPrice),
          lowestSeen: Math.min(sig.entryPrice, sig.currentPrice, q?.price ?? sig.currentPrice),
        });
      }

      if (additions.length === 0) return prev;
      return [...additions, ...prev].slice(0, 120);
    });
  }, [batchSignals, quotesMap]);

  // Continuously grade active recorded calls against live quote ticks (NEVER alters locked Entry/Target/SL)
  useEffect(() => {
    if (quotesMap.size === 0) return;

    setRecordedSignals((prev) => {
      let changed = false;
      const next = prev.map((entry) => {
        if (entry.outcome === 'sl_hit' || entry.outcome === 'target2_hit') {
          return entry;
        }
        const q = quotesMap.get(entry.symbol);
        if (!q) return entry;

        const graded = evaluateRecordedEntryLive(entry, q);
        if (
          graded.outcome !== entry.outcome ||
          graded.highestSeen !== entry.highestSeen ||
          graded.lowestSeen !== entry.lowestSeen
        ) {
          changed = true;
          return {
            ...entry,
            outcome: graded.outcome,
            outcomeTime:
              graded.outcome !== entry.outcome && graded.outcome !== 'active'
                ? Math.floor(Date.now() / 1000)
                : entry.outcomeTime,
            highestSeen: graded.highestSeen,
            lowestSeen: graded.lowestSeen,
          };
        }
        return entry;
      });

      return changed ? next : prev;
    });
  }, [quotesMap]);

  const handleRecordSignal = useCallback(
    (
      payload: Omit<
        RecordedSignalEntry,
        'id' | 'recordedAt' | 'sessionDate' | 'highestSeen' | 'lowestSeen'
      >
    ) => {
      setRecordedSignals((prev) => {
        const key = buildRecordKey(payload.symbol, payload.timeframe, payload.signalTime);
        if (
          prev.some((e) => buildRecordKey(e.symbol, e.timeframe, e.signalTime) === key)
        ) {
          return prev;
        }
        const q = quotesMap.get(payload.symbol);
        const livePx = q?.price ?? payload.entryPrice;
        const entry: RecordedSignalEntry = {
          ...payload,
          id: `manual-${payload.symbol}-${formatTimeframeShort(payload.timeframe)}-${Date.now()}`,
          recordedAt: Date.now(),
          sessionDate: getLocalSessionDate(payload.signalTime),
          highestSeen: Math.max(payload.entryPrice, livePx),
          lowestSeen: Math.min(payload.entryPrice, livePx),
        };
        return [entry, ...prev].slice(0, 120);
      });
    },
    [quotesMap]
  );

  const handleDeleteRecordedSignal = useCallback((id: string) => {
    setRecordedSignals((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const handleClearRecordedSignals = useCallback(() => {
    setRecordedSignals([]);
  }, []);

  // Watchlist & Drawing Handlers
  const handleToggleTrack = useCallback((symbol: string) => {
    setTrackedSymbols((prev) =>
      prev.includes(symbol) ? prev.filter((s) => s !== symbol) : [symbol, ...prev]
    );
  }, []);

  const handleRemoveFromWatchlist = useCallback((symbol: string) => {
    setTrackedSymbols((prev) => prev.filter((s) => s !== symbol));
  }, []);

  const handleAddDrawing = useCallback((drawing: Omit<ChartDrawing, 'id' | 'createdAt'>) => {
    const newDrawing: ChartDrawing = {
      ...drawing,
      id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
    };
    setDrawings((prev) => [...prev, newDrawing]);
  }, []);

  const handleRemoveDrawing = useCallback((id: string) => {
    setDrawings((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const handleUndoDrawing = useCallback(() => {
    setDrawings((prev) => {
      const idx = [...prev].reverse().findIndex((d) => d.symbol === selectedSymbol);
      if (idx === -1) return prev;
      const targetIdx = prev.length - 1 - idx;
      return [...prev.slice(0, targetIdx), ...prev.slice(targetIdx + 1)];
    });
  }, [selectedSymbol]);

  const handleClearDrawings = useCallback(() => {
    setDrawings((prev) => prev.filter((d) => d.symbol !== selectedSymbol));
  }, [selectedSymbol]);

  const handleOpenChart = useCallback((symbol: string, nextTimeframe?: TimeframeKey) => {
    setSelectedSymbol(symbol);
    if (nextTimeframe) {
      setTimeframe(nextTimeframe);
    }
    setActiveTab('charts');
    setMobileMenuOpen(false);
  }, []);

  const handleOpenOptions = useCallback((symbol: string) => {
    setSelectedSymbol(symbol);
    setActiveTab('options');
    setMobileMenuOpen(false);
  }, []);

  const usIndexQuotes = useMemo(
    () =>
      US_INDICES.map((sym) => quotesMap.get(sym)).filter(
        (q): q is StockQuote => q !== undefined
      ),
    [quotesMap]
  );

  const indianIndexQuotes = useMemo(
    () =>
      INDIAN_INDICES.map((sym) => quotesMap.get(sym)).filter(
        (q): q is StockQuote => q !== undefined
      ),
    [quotesMap]
  );

  const isSymbolInRegion = useCallback(
    (sym: string) => {
      if (marketRegion === 'ALL') return true;
      const q = quotesMap.get(sym);
      const isIndia =
        q?.market === 'IN' ||
        sym.endsWith('.NS') ||
        sym.endsWith('.BO') ||
        sym.startsWith('^NSE') ||
        sym.startsWith('^BSE') ||
        sym.startsWith('^CNX') ||
        sym.startsWith('^INDIA');
      return marketRegion === 'IN' ? isIndia : !isIndia;
    },
    [marketRegion, quotesMap]
  );

  const filteredWatchlistSymbols = useMemo(
    () => trackedSymbols.filter(isSymbolInRegion),
    [trackedSymbols, isSymbolInRegion]
  );

  const watchlistQuotes = useMemo(
    () =>
      filteredWatchlistSymbols
        .map((sym) => quotesMap.get(sym))
        .filter((q): q is StockQuote => q !== undefined),
    [filteredWatchlistSymbols, quotesMap]
  );

  const selectedQuote = quotesMap.get(selectedSymbol);

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview', label: 'Overview', mobileLabel: 'Overview', icon: LayoutDashboard },
    { id: 'charts', label: 'Chart Studio', mobileLabel: 'Chart', icon: CandlestickChart },
    { id: 'signals', label: 'Buy/Sell Signals', mobileLabel: 'Signals', icon: Activity },
    { id: 'options', label: 'Option Chain', mobileLabel: 'Options', icon: Layers },
    { id: 'news', label: 'News & Sentiment', mobileLabel: 'News', icon: Newspaper },
    { id: 'screener', label: 'Market Screener', mobileLabel: 'Screener', icon: Compass },
  ];

  const mobileBottomNavItems = navItems.filter((item) => item.id !== 'screener');

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label ?? 'Overview';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 pb-safe">
      {/* Brand Wordmark */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveTab('overview');
            setMobileMenuOpen(false);
          }}
          className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-50 font-display whitespace-nowrap cursor-pointer"
        >
          Meridian Markets
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close sidebar"
          className="lg:hidden p-2 -mr-2 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Workspace Navigation */}
      <nav aria-label="Workspace Views" className="px-3 py-3 space-y-0.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 lg:py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Live Watchlist Panel */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-3.5 py-2.5 space-y-2 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Watchlist ({filteredWatchlistSymbols.length})
            </span>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setSearchOpen(true);
              }}
              className="inline-flex items-center gap-1 py-1 px-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              Add
            </button>
          </div>

          {/* Market Focus Region Switcher */}
          <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
            {(
              [
                ['ALL', 'All'],
                ['IN', 'India'],
                ['US', 'US'],
              ] as const
            ).map(([region, label]) => (
              <button
                key={region}
                type="button"
                onClick={() => {
                  setMarketRegion(region);
                  const isSelectedIndia =
                    selectedSymbol.endsWith('.NS') ||
                    selectedSymbol.endsWith('.BO') ||
                    selectedSymbol.startsWith('^NSE') ||
                    selectedSymbol.startsWith('^BSE') ||
                    selectedSymbol.startsWith('^CNX') ||
                    selectedSymbol.startsWith('^INDIA');
                  if (region === 'IN' && !isSelectedIndia) {
                    setSelectedSymbol('RELIANCE.NS');
                  } else if (region === 'US' && isSelectedIndia) {
                    setSelectedSymbol('NVDA');
                  }
                }}
                className={`py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  marketRegion === region
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
          {filteredWatchlistSymbols.map((sym) => {
            const q = quotesMap.get(sym);
            const active = selectedSymbol === sym;
            const pos = (q?.changePercent ?? 0) >= 0;

            return (
              <button
                key={sym}
                type="button"
                onClick={() => {
                  setSelectedSymbol(sym);
                  setMobileMenuOpen(false);
                }}
                className={`w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-100 dark:bg-slate-800/90'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {getDisplayTicker(sym)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {q?.name ?? sym}
                  </div>
                </div>

                <div className="text-right shrink-0 font-mono tabular-nums">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                    {q ? formatPrice(q.price, q.currency) : '—'}
                  </div>
                  {q && (
                    <div
                      className={`inline-flex items-center justify-end gap-0.5 text-[11px] font-medium ${
                        pos
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {pos ? (
                        <TrendingUp className="h-2.5 w-2.5" aria-hidden="true" />
                      ) : (
                        <TrendingDown className="h-2.5 w-2.5" aria-hidden="true" />
                      )}
                      {formatSignedPercent(q.changePercent)}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Sidebar Footer: Live Feed Control & Theme Toggle */}
      <div className="px-3.5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setStreamPaused((p) => !p)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap cursor-pointer"
        >
          {streamPaused ? (
            <>
              <Play className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              Resume Feed
            </>
          ) : (
            <>
              <Pause className="h-3 w-3 text-slate-500 dark:text-slate-400" />
              {streamStatus === 'connected' ? 'Live Feed' : 'Connecting'}
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => setIsDark((d) => !d)}
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-slate-950/50"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] h-full"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (3-Zone SaaS Dashboard Contract) */}
        <header className="sticky top-0 z-20 h-12 sm:h-14 px-3 sm:px-6 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 sm:gap-6">
          {/* Zone 1: Contextual Breadcrumb */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu and watchlist"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center -ml-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm min-w-0 truncate">
              <span className="font-semibold text-slate-900 dark:text-slate-50 font-display whitespace-nowrap lg:hidden">
                Meridian
              </span>
              <span className="text-slate-300 dark:text-slate-700 lg:hidden">/</span>
              <span className="hidden sm:inline text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {activeNavLabel}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                {getDisplayTicker(selectedSymbol)}
              </span>
            </div>
          </div>

          {/* Zone 2: Quick Symbol Search Trigger (Tablet & Desktop) */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden sm:flex items-center justify-between gap-3 w-full max-w-sm px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400 bg-slate-100/80 dark:bg-slate-800/80 hover:bg-slate-200/70 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Search ticker, company, or index...</span>
            </span>
            <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500">
              /
            </kbd>
          </button>

          {/* Zone 3: Mobile Search + Primary Action */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search symbols"
              className="sm:hidden min-h-[38px] min-w-[38px] flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              <Search className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 min-h-[38px] sm:min-h-0 py-1.5 sm:py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="sm:hidden">Track</span>
              <span className="hidden sm:inline">Track Symbol</span>
            </button>
          </div>
        </header>

        {/* Active Workspace Viewport */}
        <main className="flex-1 px-3 py-3 sm:p-6 pb-20 lg:pb-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'overview' && (
            <MarketOverview
              usIndices={usIndexQuotes}
              indianIndices={indianIndexQuotes}
              marketRegion={marketRegion}
              onMarketRegionChange={setMarketRegion}
              watchlistQuotes={watchlistQuotes}
              signalsBySymbol={signalsBySymbol}
              selectedSymbol={selectedSymbol}
              selectedQuote={selectedQuote}
              bars={bars}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              chartType={chartType}
              onChartTypeChange={setChartType}
              indicatorConfig={indicatorConfig}
              marketNews={marketNews}
              onSelectSymbol={setSelectedSymbol}
              onOpenChartStudio={handleOpenChart}
              onOpenOptions={handleOpenOptions}
              onOpenSignalsTab={() => setActiveTab('signals')}
              onOpenNewsTab={() => setActiveTab('news')}
              onOpenScreener={() => setActiveTab('screener')}
              onRemoveFromWatchlist={handleRemoveFromWatchlist}
              isDark={isDark}
            />
          )}

          {activeTab === 'charts' && (
            <ChartStudio
              symbol={selectedSymbol}
              quote={selectedQuote}
              bars={bars}
              loadingBars={loadingBars}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              chartType={chartType}
              onChartTypeChange={setChartType}
              indicatorConfig={indicatorConfig}
              onIndicatorConfigChange={setIndicatorConfig}
              drawings={drawings}
              onAddDrawing={handleAddDrawing}
              onRemoveDrawing={handleRemoveDrawing}
              onUndoDrawing={handleUndoDrawing}
              onClearDrawings={handleClearDrawings}
              isTracked={trackedSymbols.includes(selectedSymbol)}
              onToggleTrack={handleToggleTrack}
              symbolNews={symbolNews}
              onOpenNewsTab={() => {
                setNewsScopeMode('symbol');
                setActiveTab('news');
              }}
              onOpenOptions={handleOpenOptions}
              recordedSignals={recordedSignals}
              onRecordSignal={handleRecordSignal}
              isDark={isDark}
            />
          )}

          {activeTab === 'signals' && (
            <SignalsScannerView
              signals={batchSignals}
              loading={loadingSignals}
              timeframe={timeframe}
              onTimeframeChange={setTimeframe}
              marketRegion={marketRegion}
              onMarketRegionChange={setMarketRegion}
              quotesBySymbol={quotesMap}
              recordedSignals={recordedSignals}
              onRecordSignal={handleRecordSignal}
              onDeleteRecordedSignal={handleDeleteRecordedSignal}
              onClearRecordedSignals={handleClearRecordedSignals}
              onRefresh={fetchBatchSignals}
              onOpenChart={handleOpenChart}
            />
          )}

          {activeTab === 'options' && (
            <OptionChainView
              selectedSymbol={selectedSymbol}
              marketRegion={marketRegion}
              onSelectSymbol={setSelectedSymbol}
              onOpenChart={handleOpenChart}
            />
          )}

          {activeTab === 'news' && (
            <NewsSentimentView
              selectedSymbol={selectedSymbol}
              scopeMode={newsScopeMode}
              onScopeModeChange={setNewsScopeMode}
              marketRegion={marketRegion}
              onMarketRegionChange={setMarketRegion}
              newsData={newsScopeMode === 'symbol' ? symbolNews : marketNews}
              loading={loadingNews}
              onRefresh={() =>
                newsScopeMode === 'symbol'
                  ? fetchSymbolNews(selectedSymbol)
                  : fetchMarketNews()
              }
              quotesBySymbol={quotesMap}
              onSelectSymbolForChart={handleOpenChart}
              onFilterBySymbol={(sym) => {
                setSelectedSymbol(sym);
                setNewsScopeMode('symbol');
              }}
            />
          )}

          {activeTab === 'screener' && (
            <MarketScreener
              catalog={catalog}
              quotesBySymbol={quotesMap}
              trackedSymbols={trackedSymbols}
              marketRegion={marketRegion}
              onToggleTrack={handleToggleTrack}
              onOpenChart={handleOpenChart}
              onOpenOptions={handleOpenOptions}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Navigation) */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-14">
          {mobileBottomNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-4.5 w-4.5" />
                <span className="text-[10px] font-medium leading-none whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global Search & Add Symbol Modal */}
      <SymbolSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        trackedSymbols={trackedSymbols}
        onToggleTrack={handleToggleTrack}
        onSelectForChart={handleOpenChart}
        onSelectForOptions={handleOpenOptions}
      />
    </div>
  );
}
