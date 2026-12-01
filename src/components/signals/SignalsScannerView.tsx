import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Clock,
  LineChart,
  Lock,
  RefreshCw,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import type {
  BatchSignalItem,
  MarketRegion,
  RecordedSignalEntry,
  SignalAction,
  SignalOutcome,
  StockQuote,
  TimeframeKey,
} from '../../types/market.ts';
import {
  formatPrice,
  formatSignedPercent,
  getDisplayTicker,
} from '../../lib/format.ts';
import {
  buildRecordKey,
  evaluateRecordedEntryLive,
  formatSignalTimestamp,
  formatTimeframeShort,
  isDirectionalAction,
} from '../../lib/signalLedger.ts';

interface SignalsScannerViewProps {
  signals: BatchSignalItem[];
  loading: boolean;
  timeframe: TimeframeKey;
  onTimeframeChange: (tf: TimeframeKey) => void;
  marketRegion: MarketRegion;
  onMarketRegionChange: (region: MarketRegion) => void;
  quotesBySymbol: Map<string, StockQuote>;
  recordedSignals: RecordedSignalEntry[];
  onRecordSignal: (
    payload: Omit<
      RecordedSignalEntry,
      'id' | 'recordedAt' | 'sessionDate' | 'highestSeen' | 'lowestSeen'
    >
  ) => void;
  onDeleteRecordedSignal: (id: string) => void;
  onClearRecordedSignals: () => void;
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

type ScannerTab = 'live' | 'recorded';
type SignalFilter = 'all' | 'buy' | 'sell' | 'hold';
type OutcomeFilter = 'all' | 'active' | 'won' | 'lost';
type SortField = 'score' | 'rsiValue' | 'symbol' | 'changePercent';

function isBuyAction(action: SignalAction): boolean {
  return action === 'Strong Buy' || action === 'Buy';
}

function isSellAction(action: SignalAction): boolean {
  return action === 'Strong Sell' || action === 'Sell';
}

function outcomeLabel(outcome: SignalOutcome): string {
  if (outcome === 'target2_hit') return 'Target 2 Hit';
  if (outcome === 'target1_hit') return 'Target 1 Hit';
  if (outcome === 'sl_hit') return 'SL Hit';
  return 'Active';
}

function outcomeColorClass(outcome: SignalOutcome): string {
  if (outcome === 'target2_hit' || outcome === 'target1_hit') {
    return 'text-emerald-600 dark:text-emerald-400';
  }
  if (outcome === 'sl_hit') {
    return 'text-red-600 dark:text-red-400';
  }
  return 'text-blue-600 dark:text-blue-400';
}

export const SignalsScannerView: React.FC<SignalsScannerViewProps> = ({
  signals,
  loading,
  timeframe,
  onTimeframeChange,
  marketRegion,
  onMarketRegionChange,
  quotesBySymbol,
  recordedSignals,
  onRecordSignal,
  onDeleteRecordedSignal,
  onClearRecordedSignals,
  onRefresh,
  onOpenChart,
}) => {
  const [scannerTab, setScannerTab] = useState<ScannerTab>('live');
  const [signalFilter, setSignalFilter] = useState<SignalFilter>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
  const [query, setQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('score');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const activeScanTf: TimeframeKey =
    timeframe === '5m' || timeframe === '10m' || timeframe === '15m' || timeframe === '1h'
      ? timeframe
      : '6M';

  const recordedKeySet = useMemo(() => {
    return new Set(
      recordedSignals.map((r) => buildRecordKey(r.symbol, r.timeframe, r.signalTime))
    );
  }, [recordedSignals]);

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
        price: quote?.price ?? sig.currentPrice ?? sig.entryPrice,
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
    let winRateSum = 0;
    let winRateCount = 0;
    let topItem = regionFiltered[0] ?? null;

    for (const item of regionFiltered) {
      if (isBuyAction(item.sig.action)) buy += 1;
      else if (isSellAction(item.sig.action)) sell += 1;
      else hold += 1;

      if (item.sig.recentWinRate !== null) {
        winRateSum += item.sig.recentWinRate;
        winRateCount += 1;
      }

      if (topItem && Math.abs(item.sig.score) > Math.abs(topItem.sig.score)) {
        topItem = item;
      }
    }

    const avgWinRate = winRateCount > 0 ? Math.round(winRateSum / winRateCount) : null;
    return { buy, hold, sell, topItem, avgWinRate };
  }, [regionFiltered]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = regionFiltered.filter((item) => {
      if (signalFilter === 'buy' && !isBuyAction(item.sig.action)) return false;
      if (signalFilter === 'sell' && !isSellAction(item.sig.action)) return false;
      if (
        signalFilter === 'hold' &&
        (isBuyAction(item.sig.action) || isSellAction(item.sig.action))
      ) {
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

  // Graded Recorded Calls for Accuracy Verification Tab
  const gradedRecorded = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recordedSignals
      .map((entry) => {
        const liveQuote = quotesBySymbol.get(entry.symbol);
        const evalData = evaluateRecordedEntryLive(entry, liveQuote);
        const isIndia =
          entry.currency === 'INR' ||
          entry.symbol.endsWith('.NS') ||
          entry.symbol.endsWith('.BO') ||
          entry.symbol.startsWith('^NSE') ||
          entry.symbol.startsWith('^BSE');
        return {
          entry,
          isIndia,
          livePrice: evalData.livePrice,
          outcome: evalData.outcome,
          pnlPercent: evalData.pnlPercent,
        };
      })
      .filter((item) => {
        if (marketRegion === 'IN' && !item.isIndia) return false;
        if (marketRegion === 'US' && item.isIndia) return false;
        if (outcomeFilter === 'active' && item.outcome !== 'active') return false;
        if (
          outcomeFilter === 'won' &&
          item.outcome !== 'target1_hit' &&
          item.outcome !== 'target2_hit'
        ) {
          return false;
        }
        if (outcomeFilter === 'lost' && item.outcome !== 'sl_hit') return false;
        if (
          q &&
          !item.entry.symbol.toLowerCase().includes(q) &&
          !item.entry.name.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [recordedSignals, quotesBySymbol, marketRegion, outcomeFilter, query]);

  const accuracyStats = useMemo(() => {
    let won = 0;
    let lost = 0;
    let active = 0;
    let pnlSum = 0;
    for (const item of gradedRecorded) {
      if (item.outcome === 'target1_hit' || item.outcome === 'target2_hit') won += 1;
      else if (item.outcome === 'sl_hit') lost += 1;
      else active += 1;
      pnlSum += item.pnlPercent;
    }
    const resolved = won + lost;
    const winRate = resolved > 0 ? Math.round((won / resolved) * 100) : null;
    const avgPnl =
      gradedRecorded.length > 0 ? Math.round((pnlSum / gradedRecorded.length) * 100) / 100 : 0;
    return { won, lost, active, resolved, winRate, avgPnl };
  }, [gradedRecorded]);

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
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 font-display">
            Technical Buy / Sell Signals &amp; Accuracy Log
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Targets &amp; Stop-Loss are locked to the signal trigger / market-open candle per timeframe and graded automatically against live price action.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Primary View Switcher: Live Locked Signals vs Recorded Calls Journal */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setScannerTab('live')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                scannerTab === 'live'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Locked Signals
            </button>
            <button
              type="button"
              onClick={() => setScannerTab('recorded')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                scannerTab === 'recorded'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <BookmarkCheck className="h-3.5 w-3.5" />
              Recorded Log ({recordedSignals.length})
            </button>
          </div>

          {scannerTab === 'live' && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{loading ? 'Scanning...' : 'Refresh'}</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip: Adapts cleanly to Live Signals vs Recorded Accuracy Log */}
      {scannerTab === 'live' ? (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <button
            type="button"
            onClick={() => setSignalFilter(signalFilter === 'buy' ? 'all' : 'buy')}
            className="p-3 sm:p-4 text-left bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Buy / Strong Buy
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2">
              <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {counts.buy}
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                of {regionFiltered.length}
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSignalFilter(signalFilter === 'sell' ? 'all' : 'sell')}
            className="p-3 sm:p-4 text-left bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Sell / Strong Sell
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2">
              <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                {counts.sell}
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                bearish
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setScannerTab('recorded')}
            className="p-3 sm:p-4 text-left bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Verified Avg Accuracy ({formatTimeframeShort(activeScanTf)})
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 sm:gap-2">
              <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {counts.avgWinRate !== null ? `${counts.avgWinRate}%` : '—'}
              </span>
              <span className="text-[11px] sm:text-xs text-blue-600 dark:text-blue-400 truncate">
                {recordedSignals.length} logged →
              </span>
            </div>
          </button>

          <button
            type="button"
            disabled={!counts.topItem}
            onClick={() => counts.topItem && onOpenChart(counts.topItem.sig.symbol, activeScanTf)}
            className="p-3 sm:p-4 text-left bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer disabled:cursor-default"
          >
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
              Top Locked Setup ({formatTimeframeShort(activeScanTf)})
            </div>
            {counts.topItem ? (
              <div className="mt-1 flex flex-wrap items-baseline justify-between gap-1">
                <span className="text-base sm:text-lg font-bold font-mono text-slate-900 dark:text-slate-50 truncate">
                  {getDisplayTicker(counts.topItem.sig.symbol)}
                </span>
                <span
                  className={`text-[11px] sm:text-xs font-semibold font-mono tabular-nums whitespace-nowrap ${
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
      ) : (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          <div className="p-3 sm:p-4 bg-white dark:bg-slate-900">
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Recorded Win Rate
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {accuracyStats.winRate !== null ? `${accuracyStats.winRate}%` : '—'}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {accuracyStats.resolved} resolved
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOutcomeFilter(outcomeFilter === 'won' ? 'all' : 'won')}
            className="p-3 sm:p-4 text-left bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Targets Hit (T1 / T2)
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {accuracyStats.won}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">accurate calls</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setOutcomeFilter(outcomeFilter === 'lost' ? 'all' : 'lost')}
            className="p-3 sm:p-4 text-left bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Stop-Loss Hit
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                {accuracyStats.lost}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">stopped out</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setOutcomeFilter(outcomeFilter === 'active' ? 'all' : 'active')}
            className="p-3 sm:p-4 text-left bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              Active Calls · Avg Move
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400">
                {accuracyStats.active}
              </span>
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  accuracyStats.avgPnl >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatSignedPercent(accuracyStats.avgPnl)}
              </span>
            </div>
          </button>
        </div>
      )}

      {/* Controls Bar */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-3 sm:p-3.5 flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full lg:flex-wrap">
          {scannerTab === 'live' && (
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400">
                Interval:
              </span>
              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
                {SCANNER_TIMEFRAMES.map((tf) => {
                  const active = activeScanTf === tf.key;
                  return (
                    <button
                      key={tf.key}
                      type="button"
                      onClick={() => onTimeframeChange(tf.key)}
                      className={`px-2.5 py-1.5 sm:py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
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
          )}

          {/* Market Region Filter */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0">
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
                className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  marketRegion === val
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {scannerTab === 'live' ? (
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0">
              {(
                [
                  ['all', 'All'],
                  ['buy', 'Buy'],
                  ['sell', 'Sell'],
                  ['hold', 'Hold'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setSignalFilter(val)}
                  className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    signalFilter === val
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0">
              {(
                [
                  ['all', 'All Calls'],
                  ['active', 'Active'],
                  ['won', 'Target Hit'],
                  ['lost', 'SL Hit'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setOutcomeFilter(val)}
                  className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    outcomeFilter === val
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 w-full lg:w-auto">
          <div className="relative flex-1 lg:w-64">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter ticker or company..."
              className="w-full pl-8 pr-3 py-2 sm:py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {scannerTab === 'recorded' && recordedSignals.length > 0 && (
            <button
              type="button"
              onClick={onClearRecordedSignals}
              className="inline-flex items-center gap-1 px-2.5 py-2 sm:py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:border-red-300 dark:hover:border-red-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Log
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: LOCKED LIVE SIGNALS */}
      {scannerTab === 'live' ? (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
          {/* Mobile Signal Cards */}
          <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
            {loading && rows.length === 0 ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="p-4 animate-pulse space-y-2">
                  <div className="h-4 w-32 bg-slate-100 dark:bg-slate-800 rounded" />
                  <div className="h-3 w-full bg-slate-100 dark:bg-slate-800 rounded" />
                </div>
              ))
            ) : rows.length === 0 ? (
              <div className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                No instruments match the selected signal filter on the{' '}
                {formatTimeframeShort(activeScanTf)} timeframe.
              </div>
            ) : (
              rows.map(({ sig, name, exchange, currency, price, changePercent }) => {
                const isBuy = isBuyAction(sig.action);
                const isSell = isSellAction(sig.action);
                const pos = changePercent >= 0;
                const recKey = buildRecordKey(sig.symbol, sig.timeframe, sig.signalTime);
                const isRecorded = recordedKeySet.has(recKey);

                return (
                  <div
                    key={sig.symbol}
                    onClick={() => onOpenChart(sig.symbol, activeScanTf)}
                    className="p-3.5 active:bg-slate-50 dark:active:bg-slate-800/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {getDisplayTicker(sig.symbol)}
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            {exchange}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {name}
                        </div>
                      </div>

                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {formatPrice(price, currency)}
                        </div>
                        <div
                          className={`text-xs ${
                            pos
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {formatSignedPercent(changePercent)}
                        </div>
                      </div>
                    </div>

                    {/* Signal Verdict + Locked Timestamp + Outcome */}
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                      <div
                        className={`inline-flex items-center gap-1 font-semibold ${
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
                        <span className="font-mono font-normal text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          ({sig.score > 0 ? '+' : ''}
                          {sig.score})
                        </span>
                      </div>

                      {isDirectionalAction(sig.action) && (
                        <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                          <span className={`font-semibold ${outcomeColorClass(sig.outcome)}`}>
                            {outcomeLabel(sig.outcome)}
                          </span>
                          <span
                            className={
                              sig.pnlPercent >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {formatSignedPercent(sig.pnlPercent)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Locked Timestamp & Anchor */}
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      <span className="inline-flex items-center gap-1 truncate">
                        <Lock className="h-2.5 w-2.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        {formatSignalTimestamp(sig.signalTime, sig.timeframe)} (
                        {sig.signalAnchorType === 'session_open' ? 'Open' : 'Trigger'})
                      </span>
                      {sig.recentWinRate !== null && (
                        <span className="shrink-0">
                          Acc {sig.recentWinRate}% ({sig.recentTotalCalls})
                        </span>
                      )}
                    </div>

                    {/* Fixed Trade Levels Footer */}
                    <div
                      className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {sig.target1 !== null && sig.stopLoss !== null ? (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-slate-700 dark:text-slate-300">
                            E {formatPrice(sig.entryPrice, currency)}
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                            T1 {formatPrice(sig.target1, currency)}
                          </span>
                          <span className="text-red-600 dark:text-red-400 font-medium">
                            SL {formatPrice(sig.stopLoss, currency)}
                          </span>
                        </div>
                      ) : (
                        <div className="text-slate-500 dark:text-slate-400 truncate">
                          {sig.summaryReason}
                        </div>
                      )}

                      {sig.target1 !== null && sig.target2 !== null && sig.stopLoss !== null && (
                        <button
                          type="button"
                          disabled={isRecorded}
                          onClick={() =>
                            onRecordSignal({
                              symbol: sig.symbol,
                              name,
                              exchange,
                              currency,
                              timeframe: sig.timeframe,
                              action: sig.action,
                              score: sig.score,
                              entryPrice: sig.entryPrice,
                              stopLoss: sig.stopLoss!,
                              target1: sig.target1!,
                              target2: sig.target2!,
                              signalTime: sig.signalTime,
                              anchorType: sig.signalAnchorType,
                              source: 'manual',
                              summaryReason: sig.summaryReason,
                              outcome: sig.outcome,
                              outcomeTime: sig.outcomeTime,
                            })
                          }
                          className={`inline-flex items-center gap-1 px-2 py-1 font-sans text-[11px] font-medium rounded border shrink-0 cursor-pointer disabled:cursor-default ${
                            isRecorded
                              ? 'border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {isRecorded ? (
                            <BookmarkCheck className="h-3 w-3" />
                          ) : (
                            <Bookmark className="h-3 w-3" />
                          )}
                          {isRecorded ? 'Saved' : 'Record'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Signal Table */}
          <div className="hidden md:block overflow-x-auto">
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
                      Live / Locked Entry
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => handleSort('score')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                    >
                      Locked Signal &amp; Time
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="py-2.5 px-3">Status &amp; Accuracy</th>
                  <th className="py-2.5 px-3 text-right">Fixed Target 1 / 2</th>
                  <th className="py-2.5 px-3 text-right">Fixed Stop-Loss</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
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
                    <td
                      colSpan={7}
                      className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                    >
                      No instruments match the selected signal filter on the{' '}
                      {formatTimeframeShort(activeScanTf)} timeframe.
                    </td>
                  </tr>
                ) : (
                  rows.map(({ sig, name, exchange, currency, price, changePercent }) => {
                    const isBuy = isBuyAction(sig.action);
                    const isSell = isSellAction(sig.action);
                    const pos = changePercent >= 0;
                    const recKey = buildRecordKey(sig.symbol, sig.timeframe, sig.signalTime);
                    const isRecorded = recordedKeySet.has(recKey);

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
                            <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[150px]">
                              {name}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                            {exchange} · {sig.summaryReason}
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {formatPrice(price, currency)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Entry {formatPrice(sig.entryPrice, currency)}{' '}
                            <span
                              className={
                                pos
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }
                            >
                              ({formatSignedPercent(changePercent)})
                            </span>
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
                          <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <Lock className="h-2.5 w-2.5 text-blue-600 dark:text-blue-400" />
                            {formatSignalTimestamp(sig.signalTime, sig.timeframe)} ·{' '}
                            {sig.signalAnchorType === 'session_open' ? 'Open' : 'Trigger'}
                          </div>
                        </td>

                        <td className="py-3 px-3 text-xs font-mono tabular-nums">
                          {isDirectionalAction(sig.action) ? (
                            <div>
                              <div className={`font-semibold ${outcomeColorClass(sig.outcome)}`}>
                                {outcomeLabel(sig.outcome)}{' '}
                                <span
                                  className={
                                    sig.pnlPercent >= 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
                                  }
                                >
                                  ({formatSignedPercent(sig.pnlPercent)})
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {sig.recentWinRate !== null
                                  ? `History: ${sig.recentWinRate}% Hit (${sig.recentTotalCalls})`
                                  : `RSI ${sig.rsiValue !== null ? sig.rsiValue.toFixed(0) : '—'}`}
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              <div>No directional call</div>
                              <div>
                                {sig.recentWinRate !== null
                                  ? `History: ${sig.recentWinRate}% Hit`
                                  : `ST: ${sig.supertrendState}`}
                              </div>
                            </div>
                          )}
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
                                Breakout{' '}
                                {sig.resistanceLevel !== null
                                  ? formatPrice(sig.resistanceLevel, currency)
                                  : '—'}
                              </div>
                              <div>
                                Support{' '}
                                {sig.supportLevel !== null
                                  ? formatPrice(sig.supportLevel, currency)
                                  : '—'}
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
                          <div className="inline-flex items-center gap-1.5">
                            {sig.target1 !== null &&
                              sig.target2 !== null &&
                              sig.stopLoss !== null && (
                                <button
                                  type="button"
                                  disabled={isRecorded}
                                  onClick={() =>
                                    onRecordSignal({
                                      symbol: sig.symbol,
                                      name,
                                      exchange,
                                      currency,
                                      timeframe: sig.timeframe,
                                      action: sig.action,
                                      score: sig.score,
                                      entryPrice: sig.entryPrice,
                                      stopLoss: sig.stopLoss!,
                                      target1: sig.target1!,
                                      target2: sig.target2!,
                                      signalTime: sig.signalTime,
                                      anchorType: sig.signalAnchorType,
                                      source: 'manual',
                                      summaryReason: sig.summaryReason,
                                      outcome: sig.outcome,
                                      outcomeTime: sig.outcomeTime,
                                    })
                                  }
                                  title={
                                    isRecorded
                                      ? 'Recorded in Accuracy Log'
                                      : 'Lock & Record this call in Accuracy Log'
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap cursor-pointer disabled:cursor-default ${
                                    isRecorded
                                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                  }`}
                                >
                                  {isRecorded ? (
                                    <BookmarkCheck className="h-3.5 w-3.5" />
                                  ) : (
                                    <Bookmark className="h-3.5 w-3.5" />
                                  )}
                                  {isRecorded ? 'Saved' : 'Record'}
                                </button>
                              )}

                            <button
                              type="button"
                              onClick={() => onOpenChart(sig.symbol, activeScanTf)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 border border-slate-200 dark:border-slate-700 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 whitespace-nowrap cursor-pointer"
                            >
                              <LineChart className="h-3.5 w-3.5" />
                              Chart
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* TAB 2: RECORDED CALLS & ACCURACY VERIFICATION LOG */
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
          {gradedRecorded.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2">
              <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
                No recorded signal calls match this filter yet.
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Session-open directional signals are recorded automatically when you scan, or tap Record on any signal in Locked Signals or Chart Studio to freeze its Entry, Target &amp; Stop-Loss for accuracy tracking.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Recorded Log Cards */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                {gradedRecorded.map(({ entry, livePrice, outcome, pnlPercent }) => {
                  const isBuy = isBuyAction(entry.action);
                  const won = outcome === 'target1_hit' || outcome === 'target2_hit';
                  const lost = outcome === 'sl_hit';

                  return (
                    <div key={entry.id} className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {getDisplayTicker(entry.symbol)}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {formatTimeframeShort(entry.timeframe)} ·{' '}
                              {entry.source === 'auto_open' ? 'Session Open' : 'Manual'}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                            Locked {formatSignalTimestamp(entry.signalTime, entry.timeframe)}
                          </div>
                        </div>

                        <div className="text-right shrink-0 font-mono tabular-nums">
                          <div
                            className={`text-xs font-semibold ${
                              won
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : lost
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {outcomeLabel(outcome)}
                          </div>
                          <div
                            className={`text-xs font-semibold ${
                              pnlPercent >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {formatSignedPercent(pnlPercent)}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums bg-slate-50 dark:bg-slate-800/60 rounded p-2">
                        <div>
                          <span className="text-slate-500">Call: </span>
                          <span
                            className={
                              isBuy
                                ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                : 'font-semibold text-red-600 dark:text-red-400'
                            }
                          >
                            {entry.action}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-500">Live: </span>
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {formatPrice(livePrice, entry.currency)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500">Entry: </span>
                          <span className="text-slate-900 dark:text-slate-100">
                            {formatPrice(entry.entryPrice, entry.currency)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-red-600 dark:text-red-400">
                            SL {formatPrice(entry.stopLoss, entry.currency)}
                          </span>
                        </div>
                        <div className="col-span-2 text-emerald-600 dark:text-emerald-400">
                          T1 {formatPrice(entry.target1, entry.currency)} · T2{' '}
                          {formatPrice(entry.target2, entry.currency)}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-1">
                        <button
                          type="button"
                          onClick={() => onOpenChart(entry.symbol, entry.timeframe)}
                          className="text-blue-600 dark:text-blue-400 font-medium cursor-pointer"
                        >
                          Open {formatTimeframeShort(entry.timeframe)} Chart →
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRecordedSignal(entry.id)}
                          aria-label="Delete recorded call"
                          className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Recorded Calls Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4">Instrument · Timeframe</th>
                      <th className="py-2.5 px-3">Recorded At</th>
                      <th className="py-2.5 px-3">Call</th>
                      <th className="py-2.5 px-3 text-right">Locked Entry → Live</th>
                      <th className="py-2.5 px-3 text-right">Locked Target 1 / 2</th>
                      <th className="py-2.5 px-3 text-right">Locked SL</th>
                      <th className="py-2.5 px-3 text-right">Result &amp; P&amp;L</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {gradedRecorded.map(({ entry, livePrice, outcome, pnlPercent }) => {
                      const isBuy = isBuyAction(entry.action);
                      const won = outcome === 'target1_hit' || outcome === 'target2_hit';
                      const lost = outcome === 'sl_hit';

                      return (
                        <tr
                          key={entry.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-baseline gap-2">
                              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                {getDisplayTicker(entry.symbol)}
                              </span>
                              <span className="font-mono text-xs text-blue-600 dark:text-blue-400">
                                {formatTimeframeShort(entry.timeframe)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                              {entry.name}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            <div>{formatSignalTimestamp(entry.signalTime, entry.timeframe)}</div>
                            <div className="text-[11px] font-sans text-slate-400 dark:text-slate-500">
                              {entry.source === 'auto_open' ? 'Auto Session Open' : 'Manual Record'}
                            </div>
                          </td>

                          <td className="py-3 px-3">
                            <div
                              className={`inline-flex items-center gap-1 font-semibold text-xs ${
                                isBuy
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {isBuy ? (
                                <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {entry.action}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[170px]">
                              {entry.summaryReason}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {formatPrice(entry.entryPrice, entry.currency)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              Live {formatPrice(livePrice, entry.currency)}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                            <div className="font-medium text-emerald-600 dark:text-emerald-400">
                              T1 {formatPrice(entry.target1, entry.currency)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              T2 {formatPrice(entry.target2, entry.currency)}
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs font-medium text-red-600 dark:text-red-400">
                            {formatPrice(entry.stopLoss, entry.currency)}
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                            <div
                              className={`inline-flex items-center justify-end gap-1 font-semibold ${outcomeColorClass(
                                outcome
                              )}`}
                            >
                              {won ? (
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : lost ? (
                                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              {outcomeLabel(outcome)}
                            </div>
                            <div
                              className={`text-[11px] font-semibold ${
                                pnlPercent >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {formatSignedPercent(pnlPercent)}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onOpenChart(entry.symbol, entry.timeframe)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 border border-slate-200 dark:border-slate-700 rounded hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                              >
                                <LineChart className="h-3.5 w-3.5" />
                                Chart
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteRecordedSignal(entry.id)}
                                title="Delete recorded call"
                                aria-label="Delete recorded call"
                                className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      <p className="text-xs text-slate-400 dark:text-slate-500">
        Entry, Target 1, Target 2, and Stop-Loss are locked to the signal trigger or market-open candle for each timeframe so levels never shift on live ticks, allowing objective verification of Target vs Stop-Loss hits. Educational technical analysis only; not financial advice.
      </p>
    </div>
  );
};
