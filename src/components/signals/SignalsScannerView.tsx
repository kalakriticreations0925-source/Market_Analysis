import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  LineChart,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  BatchSignalItem,
  MarketRegion,
  SignalAction,
  StockQuote,
  TimeframeKey,
} from '../../types/market.ts';
import {
  formatPrice,
  formatSignedPercent,
  getDisplayTicker,
} from '../../lib/format.ts';

interface SignalsScannerViewProps {
  signals: BatchSignalItem[];
  loading: boolean;
  timeframe: TimeframeKey;
  onTimeframeChange: (tf: TimeframeKey) => void;
  marketRegion: MarketRegion;
  onMarketRegionChange: (region: MarketRegion) => void;
  quotesBySymbol: Map<string, StockQuote>;
  onRefresh: () => void;
  onOpenChart: (symbol: string, timeframe?: TimeframeKey) => void;
}

const SCANNER_TIMEFRAMES: Array<{ key: TimeframeKey; label: string }> = [
  { key: '5m', label: '5m' },
  { key: '10m', label: '10m' },
  { key: '15m', label: '15m' },
  { key: '1h', label: '1h' },
  { key: '6M', label: 'Day' },
];

type SignalFilter = 'all' | 'buy' | 'sell' | 'hold';
type SortField = 'score' | 'rsiValue' | 'symbol' | 'changePercent';

function isBuyAction(action: SignalAction): boolean {
  return action === 'Strong Buy' || action === 'Buy';
}

function isSellAction(action: SignalAction): boolean {
  return action === 'Strong Sell' || action === 'Sell';
}

export const SignalsScannerView: React.FC<SignalsScannerViewProps> = ({
  signals,
  loading,
  timeframe,
  onTimeframeChange,
  marketRegion,
  onMarketRegionChange,
  quotesBySymbol,
  onRefresh,
  onOpenChart,
}) => {
  const [signalFilter, setSignalFilter] = useState<SignalFilter>('all');
  const [query, setQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('score');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const activeScanTf: TimeframeKey =
    timeframe === '5m' || timeframe === '10m' || timeframe === '15m' || timeframe === '1h'
      ? timeframe
      : '6M';

  const enriched = useMemo(() => {
    return signals.map((sig) => {
      const quote = quotesBySymbol.get(sig.symbol);
      const isIndia =
        quote?.market === 'IN' ||
        sig.symbol.endsWith('.NS') ||
        sig.symbol.endsWith('.BO') ||
        sig.symbol.startsWith('^NSE') ||
        sig.symbol.startsWith('^BSE');
      return {
        sig,
        quote,
        isIndia,
        name: quote?.name ?? sig.symbol,
        exchange: quote?.exchange ?? (isIndia ? 'NSE' : 'NASDAQ'),
        currency: quote?.currency ?? (isIndia ? 'INR' : 'USD'),
        price: quote?.price ?? sig.entryPrice,
        changePercent: quote?.changePercent ?? 0,
      };
    });
  }, [signals, quotesBySymbol]);

  const regionFiltered = useMemo(() => {
    if (marketRegion === 'ALL') return enriched;
    return enriched.filter((item) =>
      marketRegion === 'IN' ? item.isIndia : !item.isIndia
    );
  }, [enriched, marketRegion]);

  const counts = useMemo(() => {
    let buy = 0;
    let hold = 0;
    let sell = 0;
    let topItem = regionFiltered[0] ?? null;

    for (const item of regionFiltered) {
      if (isBuyAction(item.sig.action)) buy += 1;
      else if (isSellAction(item.sig.action)) sell += 1;
      else hold += 1;

      if (topItem && Math.abs(item.sig.score) > Math.abs(topItem.sig.score)) {
        topItem = item;
      }
    }

    return { buy, hold, sell, topItem };
  }, [regionFiltered]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = regionFiltered.filter((item) => {
      if (signalFilter === 'buy' && !isBuyAction(item.sig.action)) return false;
      if (signalFilter === 'sell' && !isSellAction(item.sig.action)) return false;
      if (signalFilter === 'hold' && (isBuyAction(item.sig.action) || isSellAction(item.sig.action))) {
        return false;
      }
      if (
        q &&
        !item.sig.symbol.toLowerCase().includes(q) &&
        !item.name.toLowerCase().includes(q) &&
        !item.exchange.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const mult = sortDir === 'asc' ? 1 : -1;
      if (sortField === 'symbol') return a.sig.symbol.localeCompare(b.sig.symbol) * mult;
      if (sortField === 'changePercent') return (a.changePercent - b.changePercent) * mult;
      if (sortField === 'rsiValue') return ((a.sig.rsiValue ?? 50) - (b.sig.rsiValue ?? 50)) * mult;
      return (a.sig.score - b.sig.score) * mult;
    });
  }, [regionFiltered, signalFilter, query, sortField, sortDir]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 font-display">
            Technical Buy / Sell Signal Scanner
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Live 8-indicator consensus (Supertrend, SMA, EMA, RSI, MACD, VWAP, Bollinger Bands &amp; Volume) with ATR Entry, Target &amp; Stop-Loss levels.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Scanning...' : 'Re-Scan Live Signals'}
        </button>
      </div>

      {/* 4-Column Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
        <button
          type="button"
          onClick={() => setSignalFilter(signalFilter === 'buy' ? 'all' : 'buy')}
          className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Buy / Strong Buy</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {counts.buy}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              of {regionFiltered.length} tracked
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSignalFilter(signalFilter === 'sell' ? 'all' : 'sell')}
          className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Sell / Strong Sell</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
              {counts.sell}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              bearish setups
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSignalFilter(signalFilter === 'hold' ? 'all' : 'hold')}
          className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Hold / Neutral</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
              {counts.hold}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              awaiting breakout
            </span>
          </div>
        </button>

        <button
          type="button"
          disabled={!counts.topItem}
          onClick={() => counts.topItem && onOpenChart(counts.topItem.sig.symbol, activeScanTf)}
          className="p-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer disabled:cursor-default"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">Highest Conviction ({activeScanTf === '6M' ? 'Day' : activeScanTf})</div>
          {counts.topItem ? (
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-lg font-bold font-mono text-slate-900 dark:text-slate-50 truncate">
                {getDisplayTicker(counts.topItem.sig.symbol)}
              </span>
              <span
                className={`text-xs font-semibold font-mono tabular-nums whitespace-nowrap ${
                  isBuyAction(counts.topItem.sig.action)
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : isSellAction(counts.topItem.sig.action)
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {counts.topItem.sig.action} ({counts.topItem.sig.score > 0 ? '+' : ''}
                {counts.topItem.sig.score})
              </span>
            </div>
          ) : (
            <div className="mt-1 text-sm text-slate-400">—</div>
          )}
        </button>
      </div>

      {/* Controls Bar: Timeframe, Region, Action Filter, Search */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Candle Interval Selector */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400">Chart Interval:</span>
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
              {SCANNER_TIMEFRAMES.map((tf) => {
                const active = activeScanTf === tf.key;
                return (
                  <button
                    key={tf.key}
                    type="button"
                    onClick={() => onTimeframeChange(tf.key)}
                    className={`px-2.5 py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tf.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Market Region Filter */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
            {(
              [
                ['ALL', 'All Markets'],
                ['IN', 'India (NSE)'],
                ['US', 'US'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => onMarketRegionChange(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  marketRegion === val
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Signal Direction Filter */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
            {(
              [
                ['all', 'All Signals'],
                ['buy', 'Buy Signals'],
                ['sell', 'Sell Signals'],
                ['hold', 'Hold'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setSignalFilter(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  signalFilter === val
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter ticker or company..."
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Technical Signal Table */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleSort('symbol')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Instrument
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('changePercent')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Price / Day
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3">
                  <button
                    type="button"
                    onClick={() => handleSort('score')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Technical Signal
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 hidden md:table-cell">
                  <button
                    type="button"
                    onClick={() => handleSort('rsiValue')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Supertrend · RSI
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">Target 1 / 2</th>
                <th className="py-2.5 px-3 text-right">Stop-Loss</th>
                <th className="py-2.5 px-4 text-right">Chart</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {loading && rows.length === 0 ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx} className="h-14 animate-pulse">
                    <td colSpan={7} className="px-4 py-3">
                      <div className="h-4 w-full bg-slate-100 dark:bg-slate-800 rounded" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No instruments match the selected signal filter on the {activeScanTf === '6M' ? 'Day' : activeScanTf} timeframe.
                  </td>
                </tr>
              ) : (
                rows.map(({ sig, name, exchange, currency, price, changePercent }) => {
                  const isBuy = isBuyAction(sig.action);
                  const isSell = isSellAction(sig.action);
                  const pos = changePercent >= 0;

                  return (
                    <tr
                      key={sig.symbol}
                      onClick={() => onOpenChart(sig.symbol, activeScanTf)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {getDisplayTicker(sig.symbol)}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[160px]">
                            {name}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                          {exchange} · {sig.summaryReason}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {formatPrice(price, currency)}
                        </div>
                        <div
                          className={`text-[11px] ${
                            pos
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {formatSignedPercent(changePercent)}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div
                          className={`inline-flex items-center gap-1.5 font-semibold text-sm ${
                            isBuy
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isSell
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {isBuy ? (
                            <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : isSell ? (
                            <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{sig.action}</span>
                          <span className="font-mono text-xs font-normal tabular-nums text-slate-500 dark:text-slate-400">
                            ({sig.score > 0 ? '+' : ''}
                            {sig.score})
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {sig.buyCount}B · {sig.neutralCount}N · {sig.sellCount}S
                        </div>
                      </td>

                      <td className="py-3 px-3 hidden md:table-cell text-xs font-mono tabular-nums">
                        <div
                          className={
                            sig.supertrendState === 'Bullish'
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                              : sig.supertrendState === 'Bearish'
                                ? 'text-red-600 dark:text-red-400 font-medium'
                                : 'text-slate-500'
                          }
                        >
                          ST: {sig.supertrendState}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          RSI {sig.rsiValue !== null ? sig.rsiValue.toFixed(1) : '—'} · MACD {sig.macdState}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                        {sig.target1 !== null ? (
                          <div>
                            <div className="font-medium text-emerald-600 dark:text-emerald-400">
                              T1 {formatPrice(sig.target1, currency)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              T2 {sig.target2 !== null ? formatPrice(sig.target2, currency) : '—'}
                            </div>
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            <div>
                              Breakout {sig.resistanceLevel !== null ? formatPrice(sig.resistanceLevel, currency) : '—'}
                            </div>
                            <div>
                              Support {sig.supportLevel !== null ? formatPrice(sig.supportLevel, currency) : '—'}
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                        {sig.stopLoss !== null ? (
                          <div>
                            <div className="font-medium text-red-600 dark:text-red-400">
                              {formatPrice(sig.stopLoss, currency)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              R:R {sig.riskReward ?? '1 : 2.2'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">Wait</span>
                        )}
                      </td>

                      <td
                        className="py-3 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => onOpenChart(sig.symbol, activeScanTf)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 border border-slate-200 dark:border-slate-700 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 whitespace-nowrap cursor-pointer"
                        >
                          <LineChart className="h-3.5 w-3.5" />
                          Analyze
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-slate-400 dark:text-slate-500">
        Signals are automatically calculated from live OHLCV candles using Supertrend (10,3), SMA 20/50, EMA 12/26, Wilder RSI (14), MACD (12,26,9), VWAP (20), Bollinger Bands, Volume Flow, and ATR (14) risk levels. For educational and technical analysis purposes only; not financial advice.
      </p>
    </div>
  );
};
