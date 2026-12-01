import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CandlestickChart,
  ChevronDown,
  ChevronUp,
  Layers,
  Minus,
  RefreshCw,
  Search,
  Shield,
  Target,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  MarketRegion,
  OptionChainResponse,
  OptionChainRow,
  OptionDirectoryItem,
  OptionLeg,
} from '../../types/market.ts';
import {
  formatCompactNumber,
  formatPrice,
  formatSignedPercent,
  getDisplayTicker,
} from '../../lib/format.ts';

interface OptionChainViewProps {
  selectedSymbol: string;
  marketRegion: MarketRegion;
  onSelectSymbol: (symbol: string) => void;
  onOpenChart: (symbol: string) => void;
}

type StrikeWindow = '10' | '20' | 'all';
type ChainMetricMode = 'oi' | 'greeks';
type DirectoryTab = 'indices' | 'in_stocks' | 'us_stocks';

interface SelectedContract {
  side: 'CALL' | 'PUT';
  strike: number;
  leg: OptionLeg;
}

const FALLBACK_DIRECTORY: OptionDirectoryItem[] = [
  { symbol: '^NSEI', label: 'NIFTY 50', name: 'Nifty 50 Index', category: 'index', market: 'IN', exchange: 'NSE', sector: 'Index' },
  { symbol: '^NSEBANK', label: 'BANKNIFTY', name: 'Nifty Bank Index', category: 'index', market: 'IN', exchange: 'NSE', sector: 'Index' },
  { symbol: '^BSESN', label: 'SENSEX', name: 'BSE Sensex 30 Index', category: 'index', market: 'IN', exchange: 'BSE', sector: 'Index' },
  { symbol: '^CNXFIN', label: 'FINNIFTY', name: 'Nifty Financial Services', category: 'index', market: 'IN', exchange: 'NSE', sector: 'Index' },
  { symbol: '^NSEMDCP50', label: 'MIDCPNIFTY', name: 'Nifty Midcap Select', category: 'index', market: 'IN', exchange: 'NSE', sector: 'Index' },
  { symbol: 'RELIANCE.NS', label: 'RELIANCE', name: 'Reliance Industries', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Energy' },
  { symbol: 'HDFCBANK.NS', label: 'HDFCBANK', name: 'HDFC Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'ICICIBANK.NS', label: 'ICICIBANK', name: 'ICICI Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'TCS.NS', label: 'TCS', name: 'Tata Consultancy Services', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'INFY.NS', label: 'INFY', name: 'Infosys', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'IT' },
  { symbol: 'SBIN.NS', label: 'SBIN', name: 'State Bank of India', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'AXISBANK.NS', label: 'AXISBANK', name: 'Axis Bank', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Banking' },
  { symbol: 'BAJFINANCE.NS', label: 'BAJFINANCE', name: 'Bajaj Finance', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Financials' },
  { symbol: 'TITAN.NS', label: 'TITAN', name: 'Titan Company', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Consumer' },
  { symbol: 'HAL.NS', label: 'HAL', name: 'Hindustan Aeronautics', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Defence' },
  { symbol: 'TMPV.NS', label: 'TMPV', name: 'Tata Motors Passenger Vehicles', category: 'stock', market: 'IN', exchange: 'NSE', sector: 'Auto' },
  { symbol: 'SPY', label: 'SPY', name: 'SPDR S&P 500 ETF', category: 'index', market: 'US', exchange: 'NYSE ARCA', sector: 'Index ETF' },
  { symbol: 'QQQ', label: 'QQQ', name: 'Invesco QQQ Trust', category: 'index', market: 'US', exchange: 'NASDAQ', sector: 'Index ETF' },
  { symbol: 'NVDA', label: 'NVDA', name: 'NVIDIA Corp', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Semiconductors' },
  { symbol: 'AAPL', label: 'AAPL', name: 'Apple Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Technology' },
  { symbol: 'TSLA', label: 'TSLA', name: 'Tesla Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Auto & AI' },
  { symbol: 'MSFT', label: 'MSFT', name: 'Microsoft Corp', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Technology' },
  { symbol: 'AMZN', label: 'AMZN', name: 'Amazon.com Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Consumer Tech' },
  { symbol: 'META', label: 'META', name: 'Meta Platforms Inc', category: 'stock', market: 'US', exchange: 'NASDAQ', sector: 'Technology' },
];

function formatStrike(value: number, currency: string): string {
  if (!Number.isFinite(value)) return '—';
  const isWhole = Math.abs(value - Math.round(value)) < 0.001;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return value.toLocaleString(locale, {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  });
}

function formatOiValue(value: number, market: 'US' | 'IN' | 'GLOBAL'): string {
  if (!Number.isFinite(value) || value === 0) return '—';
  const abs = Math.abs(value);
  if (market === 'IN') {
    if (abs >= 1e7) return `${(value / 1e7).toFixed(2)}Cr`;
    if (abs >= 1e5) return `${(value / 1e5).toFixed(2)}L`;
    if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
    return value.toLocaleString('en-IN');
  }
  return formatCompactNumber(value);
}

function formatSignedOiChange(value: number, market: 'US' | 'IN' | 'GLOBAL'): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const sign = value > 0 ? '+' : '-';
  return `${sign}${formatOiValue(Math.abs(value), market)}`;
}

function formatExpiryLabel(expiryIso: string): string {
  const ts = Date.parse(`${expiryIso}T12:00:00Z`);
  if (Number.isNaN(ts)) return expiryIso;
  const date = new Date(ts);
  const label = date.toLocaleDateString('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const daysLeft = Math.ceil((ts - Date.now()) / (24 * 60 * 60 * 1000));
  if (daysLeft >= 0 && daysLeft <= 365) {
    return `${label} (${daysLeft}d)`;
  }
  return label;
}

export const OptionChainView: React.FC<OptionChainViewProps> = ({
  selectedSymbol,
  marketRegion,
  onSelectSymbol,
  onOpenChart,
}) => {
  const [selectedExpiry, setSelectedExpiry] = useState<string>('');
  const [strikeWindow, setStrikeWindow] = useState<StrikeWindow>('10');
  const [metricMode, setMetricMode] = useState<ChainMetricMode>('oi');
  const [data, setData] = useState<OptionChainResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshSeq, setRefreshSeq] = useState<number>(0);
  const [selectedContract, setSelectedContract] = useState<SelectedContract | null>(null);

  // All-stock Option Chain directory & live search state
  const [directory, setDirectory] = useState<OptionDirectoryItem[]>(FALLBACK_DIRECTORY);
  const [dirTab, setDirTab] = useState<DirectoryTab>(() =>
    marketRegion === 'US' ? 'us_stocks' : 'in_stocks'
  );
  const [showAllStocks, setShowAllStocks] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<OptionDirectoryItem[]>([]);
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searching, setSearching] = useState<boolean>(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  // Hydrate full optionable directory (all India F&O stocks + Indices + US stocks)
  useEffect(() => {
    let active = true;
    fetch('/api/market/options/directory')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { items?: OptionDirectoryItem[] } | null) => {
        if (active && Array.isArray(payload?.items) && payload.items.length > 0) {
          setDirectory(payload.items);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Keep directory category tab aligned with global Market Region switcher
  useEffect(() => {
    if (marketRegion === 'US' && dirTab === 'in_stocks') {
      setDirTab('us_stocks');
    } else if (marketRegion === 'IN' && dirTab === 'us_stocks') {
      setDirTab('in_stocks');
    }
  }, [marketRegion, dirTab]);

  // Live search across curated directory + live NSE F&O / US stock exchanges
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    const qLower = q.toLowerCase();
    const instantLocal = directory.filter(
      (item) =>
        item.symbol.toLowerCase().includes(qLower) ||
        item.label.toLowerCase().includes(qLower) ||
        item.name.toLowerCase().includes(qLower) ||
        item.sector.toLowerCase().includes(qLower)
    );
    setSearchResults(instantLocal.slice(0, 18));

    if (q.length < 2) {
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/market/options/directory?q=${encodeURIComponent(q)}&market=${encodeURIComponent(
            marketRegion
          )}`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const payload = (await res.json()) as { items?: OptionDirectoryItem[] };
          if (Array.isArray(payload.items)) {
            setSearchResults(payload.items);
          }
        }
      } catch {
        // ignore abort/network error
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, directory, marketRegion]);

  // Close search dropdown on outside click or Escape
  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSearchOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [searchOpen]);

  // Reset expiry & inspected contract when underlying symbol changes
  useEffect(() => {
    setSelectedExpiry('');
    setSelectedContract(null);
  }, [selectedSymbol]);

  // Fetch live Option Chain from backend
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    const query = selectedExpiry ? `?expiry=${encodeURIComponent(selectedExpiry)}` : '';
    fetch(`/api/market/options/${encodeURIComponent(selectedSymbol)}${query}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const body = (await res.json()) as OptionChainResponse & { error?: string };
        if (!res.ok) {
          throw new Error(
            body.error || `Live option chain data is unavailable for ${getDisplayTicker(selectedSymbol)}.`
          );
        }
        return body;
      })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setData(payload);
        setErrorMsg(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          err instanceof Error ? err.message : 'Unable to load option chain data.';
        setErrorMsg(message);
        setData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedSymbol, selectedExpiry, refreshSeq]);

  const handleSelectUnderlying = useCallback(
    (sym: string) => {
      if (sym === selectedSymbol) {
        setRefreshSeq((n) => n + 1);
      } else {
        onSelectSymbol(sym);
      }
    },
    [selectedSymbol, onSelectSymbol]
  );

  // Filter rows around ATM based on StrikeWindow
  const visibleRows = useMemo<OptionChainRow[]>(() => {
    if (!data || data.rows.length === 0) return [];
    if (strikeWindow === 'all') return data.rows;
    const radius = strikeWindow === '10' ? 10 : 20;
    const atmIdx = data.rows.findIndex((r) => r.isAtm);
    const center = atmIdx >= 0 ? atmIdx : Math.floor(data.rows.length / 2);
    const start = Math.max(0, center - radius);
    const end = Math.min(data.rows.length, center + radius + 1);
    return data.rows.slice(start, end);
  }, [data, strikeWindow]);

  // Max OI across visible rows for proportional depth bars
  const maxVisibleOi = useMemo(() => {
    let maxVal = 1;
    for (const row of visibleRows) {
      if (row.call && row.call.oi > maxVal) maxVal = row.call.oi;
      if (row.put && row.put.oi > maxVal) maxVal = row.put.oi;
    }
    return maxVal;
  }, [visibleRows]);

  // Compact ±6 strikes around ATM for OI Wall profile
  const oiProfileRows = useMemo<OptionChainRow[]>(() => {
    if (!data || data.rows.length === 0) return [];
    const atmIdx = data.rows.findIndex((r) => r.isAtm);
    const center = atmIdx >= 0 ? atmIdx : Math.floor(data.rows.length / 2);
    const start = Math.max(0, center - 6);
    const end = Math.min(data.rows.length, center + 7);
    return data.rows.slice(start, end);
  }, [data]);

  const maxProfileOi = useMemo(() => {
    let maxVal = 1;
    for (const row of oiProfileRows) {
      if (row.call && row.call.oi > maxVal) maxVal = row.call.oi;
      if (row.put && row.put.oi > maxVal) maxVal = row.put.oi;
    }
    return maxVal;
  }, [oiProfileRows]);

  const directoryTabs = useMemo(() => {
    const indices = directory.filter((item) => {
      if (item.category !== 'index') return false;
      if (marketRegion === 'IN') return item.market === 'IN';
      if (marketRegion === 'US') return item.market === 'US';
      return true;
    });
    const inStocks = directory.filter((item) => item.category === 'stock' && item.market === 'IN');
    const usStocks = directory.filter((item) => item.category === 'stock' && item.market === 'US');

    const tabs: Array<{ id: DirectoryTab; label: string; items: OptionDirectoryItem[] }> = [
      { id: 'indices', label: marketRegion === 'US' ? 'US ETFs' : 'Indices', items: indices },
    ];
    if (marketRegion !== 'US') {
      tabs.push({ id: 'in_stocks', label: `India F&O Stocks (${inStocks.length})`, items: inStocks });
    }
    if (marketRegion !== 'IN') {
      tabs.push({ id: 'us_stocks', label: `US Stocks (${usStocks.length})`, items: usStocks });
    }
    return tabs;
  }, [directory, marketRegion]);

  const activeTabItems = useMemo(() => {
    const found = directoryTabs.find((t) => t.id === dirTab) ?? directoryTabs[0];
    return found?.items ?? [];
  }, [directoryTabs, dirTab]);

  const displayedQuickItems = useMemo(() => {
    if (showAllStocks) return activeTabItems;
    const sliced = activeTabItems.slice(0, 14);
    if (!sliced.some((item) => item.symbol === selectedSymbol)) {
      const selectedItem = activeTabItems.find((item) => item.symbol === selectedSymbol);
      if (selectedItem) return [selectedItem, ...sliced.slice(0, 13)];
    }
    return sliced;
  }, [activeTabItems, showAllStocks, selectedSymbol]);

  const currency = data?.currency ?? (selectedSymbol.endsWith('.NS') || selectedSymbol.startsWith('^NSE') || selectedSymbol.startsWith('^BSE') ? 'INR' : 'USD');
  const market = data?.market ?? (currency === 'INR' ? 'IN' : 'US');

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {/* Page Header & Controls */}
      <div className="flex flex-col gap-3 sm:gap-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-3.5 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 font-display">
                {getDisplayTicker(selectedSymbol)} Option Chain
              </h1>
              {data && (
                <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                  {data.name}
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
              <span>{data?.exchange ?? 'Derivatives'}</span>
              {data && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    Spot {formatPrice(data.spotPrice, data.currency)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 font-mono tabular-nums font-medium ${
                      data.spotChangePercent >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {data.spotChangePercent >= 0 ? (
                      <TrendingUp className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <TrendingDown className="h-3 w-3" aria-hidden="true" />
                    )}
                    {formatSignedPercent(data.spotChangePercent)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Lot {data.lotSize.toLocaleString(data.currency === 'INR' ? 'en-IN' : 'en-US')}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {data.rows.length} Strikes
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Right Controls: Expiry, Window, Mode, Refresh, Open Chart */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Expiry Selector */}
            {data && data.expiries.length > 0 && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="sr-only">Expiry Date</span>
                <select
                  value={data.selectedExpiry}
                  onChange={(e) => {
                    setSelectedExpiry(e.target.value);
                    setSelectedContract(null);
                  }}
                  aria-label="Select option expiry date"
                  className="px-2.5 py-1.5 text-xs font-mono font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 cursor-pointer"
                >
                  {data.expiries.map((exp) => (
                    <option key={exp} value={exp}>
                      Exp: {formatExpiryLabel(exp)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {/* Strike Window Filter */}
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
              {(
                [
                  ['10', '±10'],
                  ['20', '±20'],
                  ['all', 'All'],
                ] as const
              ).map(([win, label]) => (
                <button
                  key={win}
                  type="button"
                  onClick={() => setStrikeWindow(win)}
                  className={`px-2 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    strikeWindow === win
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* OI & Vol vs IV & Delta Toggle */}
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70">
              {(
                [
                  ['oi', 'OI & Vol'],
                  ['greeks', 'IV & Delta'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setMetricMode(mode)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    metricMode === mode
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setRefreshSeq((n) => n + 1)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => onOpenChart(selectedSymbol)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <CandlestickChart className="h-3.5 w-3.5" />
              Open Chart
            </button>
          </div>
        </div>

        {/* Search Any Stock Option Chain + Categorized F&O Directory */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            {/* Inline Stock Option Chain Search Picker */}
            <div ref={searchBoxRef} className="relative w-full sm:w-80 lg:w-96">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchOpen(true);
                }}
                placeholder="Search any NSE F&O or US stock (e.g. AXISBANK, TITAN, HAL, SPY)..."
                aria-label="Search stock option chain"
                className="w-full pl-8 pr-8 py-2 sm:py-1.5 text-base sm:text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  aria-label="Clear option search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {/* Live Dropdown Results */}
              {searchOpen && (searchQuery.trim().length > 0 || searchResults.length > 0) && (
                <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {searching && searchResults.length === 0 ? (
                    <div className="px-3.5 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                      Searching NSE F&amp;O &amp; US option chains...
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="px-3.5 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                      No matching stocks found for &ldquo;{searchQuery.trim()}&rdquo;.
                    </div>
                  ) : (
                    searchResults.map((item) => {
                      const active = selectedSymbol === item.symbol;
                      return (
                        <button
                          key={item.symbol}
                          type="button"
                          onClick={() => {
                            handleSelectUnderlying(item.symbol);
                            setSearchQuery('');
                            setSearchOpen(false);
                            setShowAllStocks(false);
                          }}
                          className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-950/40'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                                {item.label}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {item.name}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 dark:text-slate-500">
                              {item.exchange} · {item.sector}
                            </div>
                          </div>
                          <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400 shrink-0">
                            Open Chain
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Category Switcher: Indices | India F&O Stocks | US Stocks */}
            <div className="flex items-center justify-between sm:justify-end gap-2 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 shrink-0">
                {directoryTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setDirTab(tab.id);
                      setShowAllStocks(false);
                    }}
                    className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      dirTab === tab.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {activeTabItems.length > 14 && (
                <button
                  type="button"
                  onClick={() => setShowAllStocks((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {showAllStocks ? (
                    <>
                      Compact
                      <ChevronUp className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      All {activeTabItems.length}
                      <ChevronDown className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Quick Horizontal Rail OR Expanded All-Stocks Grid */}
          {showAllStocks ? (
            <div className="pt-1 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-1.5 max-h-64 overflow-y-auto pr-1">
              {activeTabItems.map((item) => {
                const active = selectedSymbol === item.symbol;
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => {
                      handleSelectUnderlying(item.symbol);
                      setShowAllStocks(false);
                    }}
                    title={`${item.name} (${item.exchange})`}
                    className={`px-2.5 py-2 text-left rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700/70 text-slate-800 dark:text-slate-200 hover:border-blue-400 dark:hover:border-blue-500'
                    }`}
                  >
                    <div className="font-mono text-xs font-semibold truncate">{item.label}</div>
                    <div
                      className={`text-[10px] truncate ${
                        active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.sector}
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap">
              {displayedQuickItems.map((item) => {
                const active = selectedSymbol === item.symbol;
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => handleSelectUnderlying(item.symbol)}
                    title={`${item.name} (${item.exchange})`}
                    className={`px-2.5 py-1.5 sm:py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Loading Skeleton (first load) */}
      {loading && !data && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-12 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
          <RefreshCw className="h-5 w-5 animate-spin text-blue-600 dark:text-blue-400" />
          <p className="text-sm">
            Fetching live option chain &amp; open interest for {getDisplayTicker(selectedSymbol)}...
          </p>
        </div>
      )}

      {/* Guided Empty State (for indices/symbols without listed option chains like VIX, Crypto, or TMCV) */}
      {!loading && errorMsg && !data && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-8 flex flex-col items-center text-center gap-4">
          <div className="h-10 w-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400">
            <Layers className="h-5 w-5" />
          </div>
          <div className="max-w-lg space-y-1">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 font-display">
              No Listed Option Chain for {getDisplayTicker(selectedSymbol)}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {errorMsg}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {(
              [
                ['^NSEI', 'Load NIFTY 50'],
                ['^NSEBANK', 'Load BANKNIFTY'],
                ['RELIANCE.NS', 'Load RELIANCE'],
                ['NVDA', 'Load NVDA'],
              ] as const
            ).map(([sym, label]) => (
              <button
                key={sym}
                type="button"
                onClick={() => handleSelectUnderlying(sym)}
                className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-blue-300 dark:hover:border-blue-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Live Option Chain Workspace */}
      {data && (
        <>
          {/* 5-Column Derivatives Intelligence KPI Strip */}
          <div className="border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-800 rounded-lg grid grid-cols-2 lg:grid-cols-5 gap-px overflow-hidden">
            {/* KPI 1: Put-Call Ratio */}
            <div className="p-3 sm:p-4 bg-white dark:bg-slate-900">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium">
                Put-Call Ratio (PCR)
              </div>
              <div className="mt-1 flex flex-wrap items-baseline gap-1.5 sm:gap-2">
                <span className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                  {data.summary.pcr.toFixed(2)}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
                    data.summary.pcrSignal === 'Bullish'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : data.summary.pcrSignal === 'Bearish'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {data.summary.pcrSignal === 'Bullish' ? (
                    <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : data.summary.pcrSignal === 'Bearish' ? (
                    <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {data.summary.pcrSignal}
                </span>
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                PE {formatOiValue(data.summary.totalPutOi, market)} · CE{' '}
                {formatOiValue(data.summary.totalCallOi, market)}
              </div>
            </div>

            {/* KPI 2: Max Pain Strike */}
            <div className="p-3 sm:p-4 bg-white dark:bg-slate-900">
              <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium">
                Max Pain Strike
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                  {data.summary.maxPain !== null
                    ? formatStrike(data.summary.maxPain, currency)
                    : '—'}
                </span>
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                {data.summary.maxPain !== null && data.spotPrice > 0
                  ? `${formatSignedPercent(
                      ((data.summary.maxPain - data.spotPrice) / data.spotPrice) * 100
                    )} from Spot`
                  : 'Expiry equilibrium'}
              </div>
            </div>

            {/* KPI 3: Strongest Support (Max Put OI) */}
            <div className="p-3 sm:p-4 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-1 text-[11px] sm:text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">OI Support</span>
              </div>
              <div className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {data.summary.maxPutOiStrike !== null
                  ? formatStrike(data.summary.maxPutOiStrike, currency)
                  : '—'}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                Put OI {formatOiValue(data.summary.maxPutOi, market)}
              </div>
            </div>

            {/* KPI 4: Strongest Resistance (Max Call OI) */}
            <div className="p-3 sm:p-4 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-1 text-[11px] sm:text-xs text-red-700 dark:text-red-400 font-medium">
                <Target className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">OI Resistance</span>
              </div>
              <div className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {data.summary.maxCallOiStrike !== null
                  ? formatStrike(data.summary.maxCallOiStrike, currency)
                  : '—'}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                Call OI {formatOiValue(data.summary.maxCallOi, market)}
              </div>
            </div>

            {/* KPI 5: ATM Straddle & Expected Move */}
            <div className="p-3 sm:p-4 bg-white dark:bg-slate-900 col-span-2 lg:col-span-1">
              <div className="flex items-center gap-1 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 font-medium">
                <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ATM Straddle ({formatStrike(data.summary.atmStrike, currency)})
              </div>
              <div className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {data.summary.atmStraddle !== null
                  ? formatPrice(data.summary.atmStraddle, currency)
                  : '—'}
              </div>
              <div className="mt-1 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {data.summary.expectedMovePct !== null
                  ? `Implied Move ±${data.summary.expectedMovePct.toFixed(2)}%`
                  : 'Combined CE + PE premium'}
              </div>
            </div>
          </div>

          {/* Open Interest Wall Distribution Chart (±6 Strikes around ATM) */}
          {oiProfileRows.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
                    Open Interest Wall Profile (Around ATM)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Compare Call OI resistance walls against Put OI support buildup across active strikes.
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-red-500/80" />
                    Call OI (Resistance)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500/80" />
                    Put OI (Support)
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1.5">
                {oiProfileRows.map((row) => {
                  const callOi = row.call?.oi ?? 0;
                  const putOi = row.put?.oi ?? 0;
                  const callPct = Math.min(100, (callOi / maxProfileOi) * 100);
                  const putPct = Math.min(100, (putOi / maxProfileOi) * 100);
                  return (
                    <div
                      key={row.strike}
                      className={`grid grid-cols-[1fr_64px_1fr] sm:grid-cols-[1fr_76px_1fr] items-center gap-1.5 sm:gap-2 py-1 px-1.5 rounded ${
                        row.isAtm ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                      }`}
                    >
                      {/* Call OI Bar (grows right-to-left) */}
                      <div className="flex items-center justify-end gap-1.5 min-w-0">
                        <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          {formatOiValue(callOi, market)}
                        </span>
                        <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-xs overflow-hidden flex justify-end">
                          <div
                            style={{ width: `${callPct}%` }}
                            className="h-full bg-red-500/80 dark:bg-red-500/75"
                          />
                        </div>
                      </div>

                      {/* Strike Label */}
                      <div
                        className={`text-center font-mono text-[11px] tabular-nums font-semibold ${
                          row.isAtm
                            ? 'text-blue-700 dark:text-blue-300'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {formatStrike(row.strike, currency)}
                      </div>

                      {/* Put OI Bar (grows left-to-right) */}
                      <div className="flex items-center gap-1.5 min-w-0">
                        <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-xs overflow-hidden">
                          <div
                            style={{ width: `${putPct}%` }}
                            className="h-full bg-emerald-500/80 dark:bg-emerald-500/75"
                          />
                        </div>
                        <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          {formatOiValue(putOi, market)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Selected Contract Inspector Strip */}
          {selectedContract && (
            <div className="border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/25 rounded-lg px-3.5 sm:px-4 py-3 flex items-start sm:items-center justify-between gap-3 sm:gap-4">
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-x-4 sm:gap-x-5 gap-y-2.5 text-xs flex-1">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Selected Contract
                  </div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {getDisplayTicker(data.symbol)} {formatStrike(selectedContract.strike, currency)}{' '}
                    <span
                      className={
                        selectedContract.side === 'CALL'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }
                    >
                      {selectedContract.side === 'CALL' ? 'CALL (CE)' : 'PUT (PE)'}
                    </span>
                  </div>
                </div>

                <div className="font-mono tabular-nums">
                  <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    Premium (LTP)
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {formatPrice(selectedContract.leg.ltp, currency)}
                  </div>
                </div>

                <div className="font-mono tabular-nums">
                  <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    Breakeven
                  </div>
                  {(() => {
                    const be =
                      selectedContract.side === 'CALL'
                        ? selectedContract.strike + selectedContract.leg.ltp
                        : selectedContract.strike - selectedContract.leg.ltp;
                    const distPct =
                      data.spotPrice > 0 ? ((be - data.spotPrice) / data.spotPrice) * 100 : 0;
                    return (
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatPrice(be, currency)}{' '}
                        <span className="text-slate-500 dark:text-slate-400 font-normal">
                          ({formatSignedPercent(distPct)})
                        </span>
                      </div>
                    );
                  })()}
                </div>

                <div className="font-mono tabular-nums">
                  <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    1 Lot Cost ({data.lotSize} qty)
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {formatPrice(selectedContract.leg.ltp * data.lotSize, currency)}
                  </div>
                </div>

                <div className="font-mono tabular-nums">
                  <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    IV / Delta
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {selectedContract.leg.iv !== null ? `${selectedContract.leg.iv.toFixed(1)}%` : '—'}{' '}
                    ·{' '}
                    {selectedContract.leg.delta !== null
                      ? selectedContract.leg.delta.toFixed(2)
                      : '—'}
                  </div>
                </div>

                <div className="font-mono tabular-nums">
                  <div className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                    OI / Chg OI
                  </div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {formatOiValue(selectedContract.leg.oi, market)} ·{' '}
                    {formatSignedOiChange(selectedContract.leg.oiChange, market)}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedContract(null)}
                aria-label="Close contract inspector"
                className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Classic Split Option Chain Table: CALLS | STRIKE | PUTS */}
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
            <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Option Chain Matrix
                </span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:inline">Click any Call or Put row cell to calculate breakeven &amp; lot capital</span>
                <span className="sm:hidden text-[11px] text-slate-500 dark:text-slate-400">
                  Tap any CE/PE cell · Swipe for full columns
                </span>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-100 dark:bg-amber-900/50 border border-amber-300/70 dark:border-amber-700/70" />
                  ITM
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-blue-100 dark:bg-blue-900/50 border border-blue-400/70 dark:border-blue-700" />
                  ATM
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[11px] sm:text-xs font-mono tabular-nums">
                <thead>
                  {/* Top Split Banner */}
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 font-sans text-[11px] font-semibold tracking-wide">
                    <th
                      colSpan={5}
                      className="py-2 px-3 text-center text-emerald-700 dark:text-emerald-400 border-r border-slate-200 dark:border-slate-800"
                    >
                      CALLS (CE)
                    </th>
                    <th className="py-2 px-3 text-center text-slate-700 dark:text-slate-200 border-r border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/70">
                      STRIKE
                    </th>
                    <th
                      colSpan={5}
                      className="py-2 px-3 text-center text-red-700 dark:text-red-400"
                    >
                      PUTS (PE)
                    </th>
                  </tr>

                  {/* Column Labels */}
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 font-sans text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">OI</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">
                      {metricMode === 'oi' ? 'Chg OI' : 'Delta'}
                    </th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">
                      {metricMode === 'oi' ? 'Volume' : 'IV %'}
                    </th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Chg %</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap border-r border-slate-200 dark:border-slate-800">
                      LTP
                    </th>

                    <th className="py-2 px-3 text-center whitespace-nowrap border-r border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/70">
                      {currency}
                    </th>

                    <th className="py-2 px-2.5 text-left whitespace-nowrap">LTP</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Chg %</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">
                      {metricMode === 'oi' ? 'Volume' : 'IV %'}
                    </th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">
                      {metricMode === 'oi' ? 'Chg OI' : 'Delta'}
                    </th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">OI</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {visibleRows.map((row) => {
                    const call = row.call;
                    const put = row.put;
                    const callItm = call?.inTheMoney ?? row.strike < data.spotPrice;
                    const putItm = put?.inTheMoney ?? row.strike > data.spotPrice;
                    const callOiPct = call ? Math.min(100, (call.oi / maxVisibleOi) * 100) : 0;
                    const putOiPct = put ? Math.min(100, (put.oi / maxVisibleOi) * 100) : 0;

                    const isMaxCallWall =
                      data.summary.maxCallOiStrike !== null &&
                      row.strike === data.summary.maxCallOiStrike;
                    const isMaxPutWall =
                      data.summary.maxPutOiStrike !== null &&
                      row.strike === data.summary.maxPutOiStrike;

                    const callSelected =
                      selectedContract?.side === 'CALL' &&
                      selectedContract.strike === row.strike;
                    const putSelected =
                      selectedContract?.side === 'PUT' &&
                      selectedContract.strike === row.strike;

                    const callCellBg = callSelected
                      ? 'bg-blue-100/70 dark:bg-blue-900/40'
                      : row.isAtm
                        ? 'bg-blue-50/40 dark:bg-blue-950/25'
                        : callItm
                          ? 'bg-amber-50/45 dark:bg-amber-950/15'
                          : '';

                    const putCellBg = putSelected
                      ? 'bg-blue-100/70 dark:bg-blue-900/40'
                      : row.isAtm
                        ? 'bg-blue-50/40 dark:bg-blue-950/25'
                        : putItm
                          ? 'bg-amber-50/45 dark:bg-amber-950/15'
                          : '';

                    return (
                      <tr
                        key={row.strike}
                        className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors ${
                          row.isAtm
                            ? 'border-y border-blue-300 dark:border-blue-800'
                            : ''
                        }`}
                      >
                        {/* CALL OI with inline strength bar */}
                        <td
                          onClick={() =>
                            call &&
                            setSelectedContract({ side: 'CALL', strike: row.strike, leg: call })
                          }
                          className={`relative py-2 px-2.5 text-right cursor-pointer ${callCellBg}`}
                        >
                          {callOiPct > 0 && (
                            <span
                              aria-hidden="true"
                              style={{ width: `${callOiPct}%` }}
                              className="pointer-events-none absolute inset-y-0.5 right-0 bg-red-500/12 dark:bg-red-400/15"
                            />
                          )}
                          <span
                            className={`relative z-10 ${
                              isMaxCallWall
                                ? 'font-bold text-red-700 dark:text-red-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {call ? formatOiValue(call.oi, market) : '—'}
                          </span>
                        </td>

                        {/* CALL Chg OI or Delta */}
                        <td
                          onClick={() =>
                            call &&
                            setSelectedContract({ side: 'CALL', strike: row.strike, leg: call })
                          }
                          className={`py-2 px-2.5 text-right cursor-pointer ${callCellBg}`}
                        >
                          {call ? (
                            metricMode === 'oi' ? (
                              <span
                                className={
                                  call.oiChange > 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : call.oiChange < 0
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-slate-400 dark:text-slate-500'
                                }
                              >
                                {formatSignedOiChange(call.oiChange, market)}
                              </span>
                            ) : (
                              <span className="text-slate-700 dark:text-slate-300">
                                {call.delta !== null ? call.delta.toFixed(2) : '—'}
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* CALL Volume or IV% */}
                        <td
                          onClick={() =>
                            call &&
                            setSelectedContract({ side: 'CALL', strike: row.strike, leg: call })
                          }
                          className={`py-2 px-2.5 text-right text-slate-600 dark:text-slate-400 cursor-pointer ${callCellBg}`}
                        >
                          {call
                            ? metricMode === 'oi'
                              ? formatOiValue(call.volume, market)
                              : call.iv !== null
                                ? `${call.iv.toFixed(1)}%`
                                : '—'
                            : '—'}
                        </td>

                        {/* CALL Chg % */}
                        <td
                          onClick={() =>
                            call &&
                            setSelectedContract({ side: 'CALL', strike: row.strike, leg: call })
                          }
                          className={`py-2 px-2.5 text-right cursor-pointer ${callCellBg}`}
                        >
                          {call && call.ltp > 0 ? (
                            <span
                              className={
                                call.changePercent >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {formatSignedPercent(call.changePercent)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* CALL LTP */}
                        <td
                          onClick={() =>
                            call &&
                            setSelectedContract({ side: 'CALL', strike: row.strike, leg: call })
                          }
                          className={`py-2 px-2.5 text-right font-semibold text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 cursor-pointer ${callCellBg}`}
                        >
                          {call && call.ltp > 0 ? call.ltp.toFixed(2) : '—'}
                        </td>

                        {/* CENTER STRIKE */}
                        <td
                          className={`py-2 px-3 text-center font-bold border-r border-slate-200 dark:border-slate-800 whitespace-nowrap ${
                            row.isAtm
                              ? 'bg-blue-100/80 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200'
                              : 'bg-slate-50/90 dark:bg-slate-800/60 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          <div>{formatStrike(row.strike, currency)}</div>
                          {(row.isAtm || isMaxCallWall || isMaxPutWall) && (
                            <div className="text-[9px] font-sans font-semibold tracking-wider uppercase leading-tight mt-0.5">
                              {row.isAtm && (
                                <span className="text-blue-700 dark:text-blue-300">ATM</span>
                              )}
                              {row.isAtm && (isMaxCallWall || isMaxPutWall) && (
                                <span className="mx-1 text-slate-400">·</span>
                              )}
                              {isMaxCallWall && (
                                <span className="text-red-600 dark:text-red-400">RES</span>
                              )}
                              {isMaxCallWall && isMaxPutWall && (
                                <span className="mx-1 text-slate-400">·</span>
                              )}
                              {isMaxPutWall && (
                                <span className="text-emerald-600 dark:text-emerald-400">SUP</span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* PUT LTP */}
                        <td
                          onClick={() =>
                            put &&
                            setSelectedContract({ side: 'PUT', strike: row.strike, leg: put })
                          }
                          className={`py-2 px-2.5 text-left font-semibold text-slate-900 dark:text-slate-100 cursor-pointer ${putCellBg}`}
                        >
                          {put && put.ltp > 0 ? put.ltp.toFixed(2) : '—'}
                        </td>

                        {/* PUT Chg % */}
                        <td
                          onClick={() =>
                            put &&
                            setSelectedContract({ side: 'PUT', strike: row.strike, leg: put })
                          }
                          className={`py-2 px-2.5 text-left cursor-pointer ${putCellBg}`}
                        >
                          {put && put.ltp > 0 ? (
                            <span
                              className={
                                put.changePercent >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {formatSignedPercent(put.changePercent)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* PUT Volume or IV% */}
                        <td
                          onClick={() =>
                            put &&
                            setSelectedContract({ side: 'PUT', strike: row.strike, leg: put })
                          }
                          className={`py-2 px-2.5 text-left text-slate-600 dark:text-slate-400 cursor-pointer ${putCellBg}`}
                        >
                          {put
                            ? metricMode === 'oi'
                              ? formatOiValue(put.volume, market)
                              : put.iv !== null
                                ? `${put.iv.toFixed(1)}%`
                                : '—'
                            : '—'}
                        </td>

                        {/* PUT Chg OI or Delta */}
                        <td
                          onClick={() =>
                            put &&
                            setSelectedContract({ side: 'PUT', strike: row.strike, leg: put })
                          }
                          className={`py-2 px-2.5 text-left cursor-pointer ${putCellBg}`}
                        >
                          {put ? (
                            metricMode === 'oi' ? (
                              <span
                                className={
                                  put.oiChange > 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : put.oiChange < 0
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-slate-400 dark:text-slate-500'
                                }
                              >
                                {formatSignedOiChange(put.oiChange, market)}
                              </span>
                            ) : (
                              <span className="text-slate-700 dark:text-slate-300">
                                {put.delta !== null ? put.delta.toFixed(2) : '—'}
                              </span>
                            )
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        {/* PUT OI with inline strength bar */}
                        <td
                          onClick={() =>
                            put &&
                            setSelectedContract({ side: 'PUT', strike: row.strike, leg: put })
                          }
                          className={`relative py-2 px-2.5 text-left cursor-pointer ${putCellBg}`}
                        >
                          {putOiPct > 0 && (
                            <span
                              aria-hidden="true"
                              style={{ width: `${putOiPct}%` }}
                              className="pointer-events-none absolute inset-y-0.5 left-0 bg-emerald-500/12 dark:bg-emerald-400/15"
                            />
                          )}
                          <span
                            className={`relative z-10 ${
                              isMaxPutWall
                                ? 'font-bold text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {put ? formatOiValue(put.oi, market) : '—'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>

                {/* Totals Footer */}
                <tfoot>
                  <tr className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 font-semibold text-slate-800 dark:text-slate-200">
                    <td className="py-2.5 px-2.5 text-right">
                      {formatOiValue(data.summary.totalCallOi, market)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-[11px] font-sans text-slate-400">
                      Total CE
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-slate-600 dark:text-slate-400">
                      {formatOiValue(data.summary.totalCallVolume, market)}
                    </td>
                    <td colSpan={2} className="border-r border-slate-200 dark:border-slate-800" />
                    <td className="py-2.5 px-3 text-center text-[11px] border-r border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800/70">
                      PCR {data.summary.pcr.toFixed(2)}
                    </td>
                    <td colSpan={2} />
                    <td className="py-2.5 px-2.5 text-left text-slate-600 dark:text-slate-400">
                      {formatOiValue(data.summary.totalPutVolume, market)}
                    </td>
                    <td className="py-2.5 px-2.5 text-left text-[11px] font-sans text-slate-400">
                      Total PE
                    </td>
                    <td className="py-2.5 px-2.5 text-left">
                      {formatOiValue(data.summary.totalPutOi, market)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
