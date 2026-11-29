import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CandlestickChart,
  Layers,
  Minus,
  RefreshCw,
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

interface SelectedContract {
  side: 'CALL' | 'PUT';
  strike: number;
  leg: OptionLeg;
}

const INDIA_QUICK_OPTIONS: Array<{ symbol: string; label: string }> = [
  { symbol: '^NSEI', label: 'NIFTY 50' },
  { symbol: '^NSEBANK', label: 'BANKNIFTY' },
  { symbol: '^BSESN', label: 'SENSEX' },
  { symbol: 'RELIANCE.NS', label: 'RELIANCE' },
  { symbol: 'HDFCBANK.NS', label: 'HDFCBANK' },
  { symbol: 'TCS.NS', label: 'TCS' },
  { symbol: 'ICICIBANK.NS', label: 'ICICIBANK' },
  { symbol: 'INFY.NS', label: 'INFY' },
  { symbol: 'SBIN.NS', label: 'SBIN' },
  { symbol: 'TMPV.NS', label: 'TMPV' },
];

const US_QUICK_OPTIONS: Array<{ symbol: string; label: string }> = [
  { symbol: 'NVDA', label: 'NVDA' },
  { symbol: 'AAPL', label: 'AAPL' },
  { symbol: 'TSLA', label: 'TSLA' },
  { symbol: 'MSFT', label: 'MSFT' },
  { symbol: 'AMZN', label: 'AMZN' },
  { symbol: 'META', label: 'META' },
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

  const quickGroups = useMemo(() => {
    if (marketRegion === 'IN') return [{ label: 'India F&O', items: INDIA_QUICK_OPTIONS }];
    if (marketRegion === 'US') return [{ label: 'US Options', items: US_QUICK_OPTIONS }];
    return [
      { label: 'India F&O', items: INDIA_QUICK_OPTIONS },
      { label: 'US Options', items: US_QUICK_OPTIONS },
    ];
  }, [marketRegion]);

  const currency = data?.currency ?? (selectedSymbol.endsWith('.NS') || selectedSymbol.startsWith('^NSE') || selectedSymbol.startsWith('^BSE') ? 'INR' : 'USD');
  const market = data?.market ?? (currency === 'INR' ? 'IN' : 'US');

  return (
    <div className="flex flex-col gap-5">
      {/* Page Header & Controls */}
      <div className="flex flex-col gap-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 font-display">
                {getDisplayTicker(selectedSymbol)} Option Chain
              </h1>
              {data && (
                <span className="text-sm text-slate-500 dark:text-slate-400">
                  {data.name}
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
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

        {/* Quick Optionable Underlyings Switcher */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-y-2 gap-x-4">
          {quickGroups.map((group, gIdx) => (
            <div key={group.label} className="flex flex-wrap items-center gap-1.5">
              {gIdx > 0 && (
                <span
                  aria-hidden="true"
                  className="hidden sm:inline-block h-4 w-px bg-slate-200 dark:bg-slate-700 mr-2"
                />
              )}
              <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 mr-1 whitespace-nowrap">
                {group.label}:
              </span>
              {group.items.map((item) => {
                const active = selectedSymbol === item.symbol;
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => handleSelectUnderlying(item.symbol)}
                    className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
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
          ))}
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
          <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
            {/* KPI 1: Put-Call Ratio */}
            <div className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                Put-Call Ratio (PCR)
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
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
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                PE {formatOiValue(data.summary.totalPutOi, market)} · CE{' '}
                {formatOiValue(data.summary.totalCallOi, market)}
              </div>
            </div>

            {/* KPI 2: Max Pain Strike */}
            <div className="p-4">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                Max Pain Strike
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                  {data.summary.maxPain !== null
                    ? formatStrike(data.summary.maxPain, currency)
                    : '—'}
                </span>
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {data.summary.maxPain !== null && data.spotPrice > 0
                  ? `${formatSignedPercent(
                      ((data.summary.maxPain - data.spotPrice) / data.spotPrice) * 100
                    )} from Spot`
                  : 'Expiry equilibrium'}
              </div>
            </div>

            {/* KPI 3: Strongest Support (Max Put OI) */}
            <div className="p-4">
              <div className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                OI Support (Max Put)
              </div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {data.summary.maxPutOiStrike !== null
                  ? formatStrike(data.summary.maxPutOiStrike, currency)
                  : '—'}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Put OI {formatOiValue(data.summary.maxPutOi, market)}
              </div>
            </div>

            {/* KPI 4: Strongest Resistance (Max Call OI) */}
            <div className="p-4">
              <div className="flex items-center gap-1 text-xs text-red-700 dark:text-red-400 font-medium">
                <Target className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                OI Resistance (Max Call)
              </div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {data.summary.maxCallOiStrike !== null
                  ? formatStrike(data.summary.maxCallOiStrike, currency)
                  : '—'}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Call OI {formatOiValue(data.summary.maxCallOi, market)}
              </div>
            </div>

            {/* KPI 5: ATM Straddle & Expected Move */}
            <div className="p-4 col-span-2 lg:col-span-1">
              <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
                <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ATM Straddle ({formatStrike(data.summary.atmStrike, currency)})
              </div>
              <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {data.summary.atmStraddle !== null
                  ? formatPrice(data.summary.atmStraddle, currency)
                  : '—'}
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {data.summary.expectedMovePct !== null
                  ? `Implied Move ±${data.summary.expectedMovePct.toFixed(2)}%`
                  : 'Combined CE + PE premium'}
              </div>
            </div>
          </div>

          {/* Open Interest Wall Distribution Chart (±6 Strikes around ATM) */}
          {oiProfileRows.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-4">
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
                      className={`grid grid-cols-[1fr_76px_1fr] items-center gap-2 py-1 px-1.5 rounded ${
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
            <div className="border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/25 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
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
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Option Chain Matrix
                </span>
                <span aria-hidden="true">·</span>
                <span>Click any Call or Put row cell to calculate breakeven &amp; lot capital</span>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-100 dark:bg-amber-900/50 border border-amber-300/70 dark:border-amber-700/70" />
                  In-the-Money (ITM)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-blue-100 dark:bg-blue-900/50 border border-blue-400/70 dark:border-blue-700" />
                  At-the-Money (ATM)
                </span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs font-mono tabular-nums">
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
