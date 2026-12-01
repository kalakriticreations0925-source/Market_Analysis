import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  ChevronRight,
  LineChart,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  BatchSignalItem,
  ChartType,
  IndicatorConfig,
  MarketRegion,
  NewsResponse,
  OHLCVBar,
  StockQuote,
  TimeframeKey,
} from '../../types/market.ts';
import { computeAllIndicators, computeBuySellSignal } from '../../lib/indicators.ts';
import {
  formatCompactNumber,
  formatMarketCap,
  formatPlainNumber,
  formatPrice,
  formatRelativeTime,
  formatSignedDelta,
  formatSignedPercent,
  getDisplayTicker,
} from '../../lib/format.ts';
import { Sparkline } from '../common/Sparkline.tsx';
import { InteractiveChart } from '../chart/InteractiveChart.tsx';
import { ChartBottomBar } from '../chart/ChartBottomBar.tsx';

interface MarketOverviewProps {
  usIndices: StockQuote[];
  indianIndices: StockQuote[];
  marketRegion: MarketRegion;
  onMarketRegionChange: (region: MarketRegion) => void;
  watchlistQuotes: StockQuote[];
  signalsBySymbol: Map<string, BatchSignalItem>;
  selectedSymbol: string;
  selectedQuote: StockQuote | undefined;
  bars: OHLCVBar[];
  timeframe: TimeframeKey;
  onTimeframeChange: (tf: TimeframeKey) => void;
  chartType: ChartType;
  onChartTypeChange: (ct: ChartType) => void;
  indicatorConfig: IndicatorConfig;
  marketNews: NewsResponse | null;
  onSelectSymbol: (symbol: string) => void;
  onOpenChartStudio: (symbol: string) => void;
  onOpenOptions: (symbol: string) => void;
  onOpenSignalsTab: () => void;
  onOpenNewsTab: () => void;
  onOpenScreener: () => void;
  onRemoveFromWatchlist: (symbol: string) => void;
  isDark: boolean;
}

type SortKey = 'symbol' | 'price' | 'changePercent' | 'volume' | 'marketCap';

export const MarketOverview: React.FC<MarketOverviewProps> = ({
  usIndices,
  indianIndices,
  marketRegion,
  onMarketRegionChange,
  watchlistQuotes,
  signalsBySymbol,
  selectedSymbol,
  selectedQuote,
  bars,
  timeframe,
  onTimeframeChange,
  chartType,
  onChartTypeChange,
  indicatorConfig,
  marketNews,
  onSelectSymbol,
  onOpenChartStudio,
  onOpenOptions,
  onOpenSignalsTab,
  onOpenNewsTab,
  onOpenScreener,
  onRemoveFromWatchlist,
  isDark,
}) => {
  const [indexView, setIndexView] = useState<'IN' | 'US'>('IN');
  const [tableQuery, setTableQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('changePercent');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const activeIndexRegion: 'IN' | 'US' =
    marketRegion === 'IN' ? 'IN' : marketRegion === 'US' ? 'US' : indexView;
  const visibleIndices = activeIndexRegion === 'IN' ? indianIndices : usIndices;

  const compactIndicators = useMemo(
    () => computeAllIndicators(bars, indicatorConfig),
    [bars, indicatorConfig]
  );

  const tradeSignal = useMemo(
    () => computeBuySellSignal(bars, compactIndicators, indicatorConfig),
    [bars, compactIndicators, indicatorConfig]
  );

  const sentimentBySymbol = useMemo(() => {
    const map = new Map<string, { label: string; score: number }>();
    for (const s of marketNews?.symbolSentiments ?? []) {
      map.set(s.symbol, { label: s.label, score: s.score });
    }
    return map;
  }, [marketNews]);

  const sortedWatchlist = useMemo(() => {
    const q = tableQuery.trim().toLowerCase();
    const filtered = watchlistQuotes.filter(
      (item) =>
        !q ||
        item.symbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.sector.toLowerCase().includes(q)
    );

    return [...filtered].sort((a, b) => {
      const mult = sortDir === 'asc' ? 1 : -1;
      if (sortKey === 'symbol') return a.symbol.localeCompare(b.symbol) * mult;
      const valA = a[sortKey] ?? -1;
      const valB = b[sortKey] ?? -1;
      return (valA - valB) * mult;
    });
  }, [watchlistQuotes, tableQuery, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const summary = marketNews?.summary;

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Full-Width 4-Column Major Indices Strip (India NSE/BSE & US) */}
      <section aria-label="Major Market Indices" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {activeIndexRegion === 'IN'
              ? 'Indian Benchmark Indices · NSE & BSE'
              : 'US Benchmark Indices · NYSE, NASDAQ & CBOE'}
            {visibleIndices[0]?.marketOpen !== undefined && (
              <>
                {' · '}
                <span
                  className={
                    visibleIndices[0].marketOpen
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }
                >
                  {visibleIndices[0].marketOpen ? 'Market Open' : 'Market Closed (Official Close)'}
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setIndexView('IN');
                if (marketRegion === 'US') onMarketRegionChange('IN');
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                activeIndexRegion === 'IN'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              India (NSE/BSE)
            </button>
            <button
              type="button"
              onClick={() => {
                setIndexView('US');
                if (marketRegion === 'IN') onMarketRegionChange('US');
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                activeIndexRegion === 'US'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              US Benchmarks
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 xl:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {visibleIndices.length === 0
            ? Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="p-3 sm:p-4 bg-white dark:bg-slate-900 animate-pulse">
                  <div className="h-3 w-20 bg-slate-200 dark:bg-slate-800 rounded" />
                  <div className="mt-2 h-6 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
                </div>
              ))
            : visibleIndices.map((idxQuote) => {
                const pos = idxQuote.change >= 0;
                const isSelected = selectedSymbol === idxQuote.symbol;
                return (
                  <button
                    key={idxQuote.symbol}
                    type="button"
                    onClick={() => onSelectSymbol(idxQuote.symbol)}
                    className={`p-3 sm:p-4 text-left flex items-center justify-between gap-2 sm:gap-3 transition-colors cursor-pointer bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                      isSelected ? 'bg-blue-50/60 dark:bg-blue-950/35' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                        {getDisplayTicker(idxQuote.symbol)}
                      </div>
                      <div className="mt-0.5 sm:mt-1 text-base sm:text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50 truncate">
                        {formatPlainNumber(idxQuote.price, 2)}
                      </div>
                      <div
                        className={`mt-0.5 inline-flex items-center gap-1 text-[11px] sm:text-xs font-mono font-medium tabular-nums ${
                          pos
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {pos ? (
                          <TrendingUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <TrendingDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                        )}
                        <span className="sm:hidden">{formatSignedPercent(idxQuote.changePercent)}</span>
                        <span className="hidden sm:inline">
                          {formatSignedDelta(idxQuote.change)} ({formatSignedPercent(idxQuote.changePercent)})
                        </span>
                      </div>
                    </div>

                    <Sparkline
                      data={idxQuote.sparkline}
                      positive={pos}
                      width={76}
                      height={30}
                      className="hidden sm:block shrink-0"
                    />
                  </button>
                );
              })}
        </div>
      </section>

      {/* 2. Focal 2-Column Workspace Split: Active Chart Preview (8 cols) + Market Sentiment Pulse (4 cols) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Featured Live Instrument Chart */}
        <div className="lg:col-span-8 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg flex flex-col overflow-hidden">
          <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 min-w-0">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-50 font-display shrink-0">
                  {getDisplayTicker(selectedSymbol)}
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {selectedQuote?.name ?? selectedSymbol}
                </span>
              </div>
              {selectedQuote && (
                <div className="mt-0.5 flex items-baseline gap-2.5">
                  <span className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatPrice(selectedQuote.price, selectedQuote.currency)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-mono font-medium tabular-nums ${
                      selectedQuote.change >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {selectedQuote.change >= 0 ? (
                      <TrendingUp className="h-3 w-3" />
                    ) : (
                      <TrendingDown className="h-3 w-3" />
                    )}
                    {formatSignedDelta(selectedQuote.change)} (
                    {formatSignedPercent(selectedQuote.changePercent)})
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full">
              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0">
                {(
                  [
                    ['5m', '5m'],
                    ['10m', '10m'],
                    ['15m', '15m'],
                    ['6M', 'Day'],
                  ] as Array<[TimeframeKey, string]>
                ).map(([tf, label]) => {
                  const active =
                    tf === '6M'
                      ? timeframe === '3M' || timeframe === '6M' || timeframe === '1Y'
                      : timeframe === tf;
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => onTimeframeChange(tf)}
                      className={`px-2 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0">
                {(
                  [
                    ['candlestick', 'Candles'],
                    ['bar', 'Bar'],
                    ['line', 'Line'],
                  ] as Array<[ChartType, string]>
                ).map(([ct, label]) => (
                  <button
                    key={ct}
                    type="button"
                    onClick={() => onChartTypeChange(ct)}
                    className={`px-2 py-1 text-xs rounded transition-colors whitespace-nowrap cursor-pointer ${
                      chartType === ct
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
                onClick={() => onOpenChartStudio(selectedSymbol)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LineChart className="h-3.5 w-3.5" />
                <span className="sm:hidden">Studio</span>
                <span className="hidden sm:inline">Open Chart Studio</span>
              </button>
            </div>
          </div>

          {/* Live Technical Buy / Sell Signal Strip */}
          {tradeSignal.factors.length > 0 && (
            <div className="px-3.5 sm:px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-slate-500 dark:text-slate-400">
                  Technical Signal ({timeframe === '6M' ? 'Day' : timeframe}):
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-bold ${
                    tradeSignal.action === 'Strong Buy' || tradeSignal.action === 'Buy'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : tradeSignal.action === 'Strong Sell' || tradeSignal.action === 'Sell'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {tradeSignal.action === 'Strong Buy' || tradeSignal.action === 'Buy' ? (
                    <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : tradeSignal.action === 'Strong Sell' || tradeSignal.action === 'Sell' ? (
                    <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {tradeSignal.action}
                </span>
                <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {tradeSignal.buyCount} Buy / {tradeSignal.neutralCount} Neutral / {tradeSignal.sellCount} Sell
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
                {tradeSignal.target1 !== null && tradeSignal.stopLoss !== null ? (
                  <>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      T1 {formatPrice(tradeSignal.target1, selectedQuote?.currency)}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span className="text-red-600 dark:text-red-400">
                      SL {formatPrice(tradeSignal.stopLoss, selectedQuote?.currency)}
                    </span>
                  </>
                ) : (
                  tradeSignal.resistanceLevel !== null &&
                  tradeSignal.supportLevel !== null && (
                    <>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        Buy &gt; {formatPrice(tradeSignal.resistanceLevel, selectedQuote?.currency)}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                      <span className="text-red-600 dark:text-red-400">
                        Sell &lt; {formatPrice(tradeSignal.supportLevel, selectedQuote?.currency)}
                      </span>
                    </>
                  )
                )}
                <button
                  type="button"
                  onClick={onOpenSignalsTab}
                  className="font-sans text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  All Signals →
                </button>
              </div>
            </div>
          )}

          {/* Embedded Interactive Chart */}
          <div className="flex-1 min-h-[290px]">
            <InteractiveChart
              symbol={selectedSymbol}
              bars={bars}
              indicators={compactIndicators}
              chartType={chartType}
              timeframe={timeframe}
              indicatorConfig={{
                ...indicatorConfig,
                rsi: false,
                macd: false,
              }}
              signalMarkers={tradeSignal.markers}
              activeTool="cursor"
              drawings={[]}
              onAddDrawing={() => {}}
              isDark={isDark}
              height={300}
              compact
            />
          </div>

          {/* TradingView-style Bottom Timeframe Bar */}
          <ChartBottomBar
            timeframe={timeframe}
            onTimeframeChange={onTimeframeChange}
            market={selectedQuote?.market}
          />

          {/* Key Market Fundamentals Strip */}
          {selectedQuote && (
            <div className="px-3.5 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 md:grid-cols-6 gap-3 sm:gap-4 text-xs">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Open</div>
                <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPlainNumber(selectedQuote.open)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Day High</div>
                <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPlainNumber(selectedQuote.dayHigh)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Day Low</div>
                <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPlainNumber(selectedQuote.dayLow)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Volume</div>
                <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatCompactNumber(selectedQuote.volume)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">52W Range</div>
                <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatPlainNumber(selectedQuote.week52Low, 0)}–{formatPlainNumber(selectedQuote.week52High, 0)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Market Cap</div>
                <div className="mt-0.5 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMarketCap(selectedQuote.marketCap, selectedQuote.currency)}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Panel: Market Sentiment Pulse & Top Headlines */}
        <div className="lg:col-span-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg flex flex-col overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50 font-display">
              Market Sentiment Pulse
            </h2>
            <button
              type="button"
              onClick={onOpenNewsTab}
              className="inline-flex items-center gap-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              All News
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Aggregate Sentiment Summary */}
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-baseline justify-between">
              <div
                className={`inline-flex items-center gap-1.5 text-base font-bold ${
                  summary?.overallLabel === 'Bullish'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : summary?.overallLabel === 'Bearish'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {summary?.overallLabel === 'Bullish' ? (
                  <TrendingUp className="h-4 w-4" />
                ) : summary?.overallLabel === 'Bearish' ? (
                  <TrendingDown className="h-4 w-4" />
                ) : (
                  <Activity className="h-4 w-4" />
                )}
                {summary?.overallLabel ?? 'Analyzing...'}
              </div>
              <span className="text-base font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {summary ? `${summary.score > 0 ? '+' : ''}${summary.score}` : '—'}{' '}
                <span className="text-xs font-normal text-slate-400">/ 100</span>
              </span>
            </div>

            <div className="mt-2.5 h-2 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
              <div
                style={{ width: `${summary?.bullishPercent ?? 0}%` }}
                className="bg-emerald-600"
              />
              <div
                style={{ width: `${summary?.neutralPercent ?? 0}%` }}
                className="bg-slate-400 dark:bg-slate-500"
              />
              <div
                style={{ width: `${summary?.bearishPercent ?? 0}%` }}
                className="bg-red-600"
              />
            </div>

            <div className="mt-2 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>{summary?.bullishPercent ?? 0}% Bullish</span>
              <span>{summary?.neutralPercent ?? 0}% Neutral</span>
              <span>{summary?.bearishPercent ?? 0}% Bearish</span>
            </div>
          </div>

          {/* Latest High-Signal Headlines */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800 flex-1 overflow-y-auto">
            {(marketNews?.articles ?? []).slice(0, 4).map((article) => {
              const isBull = article.sentimentLabel === 'Bullish';
              const isBear = article.sentimentLabel === 'Bearish';
              return (
                <div key={article.id} className="px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      {article.source} · {formatRelativeTime(article.publishedAt)}
                    </span>
                    <span
                      className={`font-medium ${
                        isBull
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : isBear
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {article.sentimentLabel}
                    </span>
                  </div>
                  <a
                    href={article.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 block text-xs font-medium leading-snug text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 line-clamp-2"
                  >
                    {article.title}
                  </a>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. High-Density Tracked Watchlist Table (Desktop) + Card List (Mobile) */}
      <section className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50 font-display">
              Real-Time Tracked Securities ({watchlistQuotes.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Live prices, intraday ranges, trading volume, and headline sentiment across your watchlist.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-initial">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tableQuery}
                onChange={(e) => setTableQuery(e.target.value)}
                placeholder="Filter watchlist..."
                className="w-full sm:w-44 pl-8 pr-3 py-2 sm:py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <button
              type="button"
              onClick={onOpenScreener}
              className="px-3 py-2 sm:py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="sm:hidden">Screener</span>
              <span className="hidden sm:inline">Browse All Markets</span>
            </button>
          </div>
        </div>

        {/* Mobile Watchlist Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
          {sortedWatchlist.length === 0 ? (
            <div className="py-8 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
              {watchlistQuotes.length === 0
                ? 'Your watchlist is empty. Browse the Screener or search above to track stocks and indices.'
                : 'No tracked symbols match your filter.'}
            </div>
          ) : (
            sortedWatchlist.map((q) => {
              const pos = q.change >= 0;
              const isSelected = q.symbol === selectedSymbol;
              const sig = signalsBySymbol.get(q.symbol);
              const isBuy = sig && (sig.action === 'Strong Buy' || sig.action === 'Buy');
              const isSell = sig && (sig.action === 'Strong Sell' || sig.action === 'Sell');

              return (
                <div
                  key={q.symbol}
                  onClick={() => onSelectSymbol(q.symbol)}
                  className={`p-3.5 transition-colors cursor-pointer ${
                    isSelected ? 'bg-blue-50/50 dark:bg-blue-950/25' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {getDisplayTicker(q.symbol)}
                        </span>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          {q.exchange}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {q.name}
                      </div>
                    </div>

                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatPrice(q.price, q.currency)}
                      </div>
                      <div
                        className={`inline-flex items-center justify-end gap-0.5 text-xs font-medium ${
                          pos
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {pos ? (
                          <TrendingUp className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <TrendingDown className="h-3 w-3" aria-hidden="true" />
                        )}
                        {formatSignedPercent(q.changePercent)}
                      </div>
                    </div>
                  </div>

                  <div
                    className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="min-w-0">
                      {sig ? (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              isBuy
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : isSell
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {sig.action}
                          </span>
                          {sig.target1 !== null && sig.stopLoss !== null && (
                            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              {sig.outcome === 'target2_hit'
                                ? 'T2 Hit'
                                : sig.outcome === 'target1_hit'
                                  ? 'T1 Hit'
                                  : sig.outcome === 'sl_hit'
                                    ? 'SL Hit'
                                    : `T ${formatPlainNumber(sig.target1, sig.target1 >= 1000 ? 0 : 1)} · SL ${formatPlainNumber(sig.stopLoss, sig.stopLoss >= 1000 ? 0 : 1)}`}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] font-mono text-slate-400">
                          Vol {formatCompactNumber(q.volume)}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {(q.assetClass === 'equity' || q.assetClass === 'index') && (
                        <button
                          type="button"
                          onClick={() => onOpenOptions(q.symbol)}
                          className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Options
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenChartStudio(q.symbol)}
                        className="px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                      >
                        Chart
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveFromWatchlist(q.symbol)}
                        aria-label={`Remove ${q.symbol} from watchlist`}
                        className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-md cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Watchlist Table (md+) */}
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
                    onClick={() => handleSort('price')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Last Price
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('changePercent')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Change
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('volume')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Volume
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right hidden md:table-cell">
                  <button
                    type="button"
                    onClick={() => handleSort('marketCap')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                  >
                    Market Cap
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3 text-center hidden lg:table-cell">Intraday</th>
                <th className="py-2.5 px-3 text-right">Tech Signal</th>
                <th className="py-2.5 px-3 text-right hidden xl:table-cell">Sentiment</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {sortedWatchlist.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    {watchlistQuotes.length === 0
                      ? 'Your watchlist is empty. Browse the Screener or search above to track stocks and indices.'
                      : 'No tracked symbols match your filter.'}
                  </td>
                </tr>
              ) : (
                sortedWatchlist.map((q) => {
                  const pos = q.change >= 0;
                  const sent = sentimentBySymbol.get(q.symbol);
                  const isSelected = q.symbol === selectedSymbol;

                  return (
                    <tr
                      key={q.symbol}
                      onClick={() => onSelectSymbol(q.symbol)}
                      className={`h-11 transition-colors cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                        isSelected ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      <td className="py-2 px-4">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {getDisplayTicker(q.symbol)}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[190px]">
                            {q.name} · {q.exchange}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {formatPrice(q.price, q.currency)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        <span
                          className={`inline-flex items-center justify-end gap-1 text-xs font-medium ${
                            pos
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {pos ? (
                            <TrendingUp className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <TrendingDown className="h-3 w-3" aria-hidden="true" />
                          )}
                          {formatSignedDelta(q.change)} ({formatSignedPercent(q.changePercent)})
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {formatCompactNumber(q.volume)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 hidden md:table-cell">
                        {formatMarketCap(q.marketCap, q.currency)}
                      </td>
                      <td className="py-2 px-3 hidden lg:table-cell">
                        <div className="flex justify-center">
                          <Sparkline data={q.sparkline} positive={pos} width={72} height={22} />
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right text-xs">
                        {(() => {
                          const sig = signalsBySymbol.get(q.symbol);
                          if (!sig) {
                            return <span className="text-slate-400 font-mono">Scanning…</span>;
                          }
                          const isBuy = sig.action === 'Strong Buy' || sig.action === 'Buy';
                          const isSell = sig.action === 'Strong Sell' || sig.action === 'Sell';
                          return (
                            <div className="flex flex-col items-end">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap ${
                                  isBuy
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : isSell
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {isBuy ? (
                                  <TrendingUp className="h-3 w-3" aria-hidden="true" />
                                ) : isSell ? (
                                  <TrendingDown className="h-3 w-3" aria-hidden="true" />
                                ) : (
                                  <Activity className="h-3 w-3" aria-hidden="true" />
                                )}
                                {sig.action}
                              </span>
                              {sig.target1 !== null && sig.stopLoss !== null && (
                                <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                                  {sig.outcome === 'target2_hit' || sig.outcome === 'target1_hit' ? (
                                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                      {sig.outcome === 'target2_hit' ? 'T2 Hit' : 'T1 Hit'} (
                                      {formatSignedPercent(sig.pnlPercent)})
                                    </span>
                                  ) : sig.outcome === 'sl_hit' ? (
                                    <span className="text-red-600 dark:text-red-400 font-semibold">
                                      SL Hit ({formatSignedPercent(sig.pnlPercent)})
                                    </span>
                                  ) : (
                                    <>
                                      T {formatPlainNumber(sig.target1, sig.target1 >= 1000 ? 0 : 1)} · SL{' '}
                                      {formatPlainNumber(sig.stopLoss, sig.stopLoss >= 1000 ? 0 : 1)}
                                    </>
                                  )}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-2 px-3 text-right text-xs hidden xl:table-cell">
                        {sent ? (
                          <span
                            className={`font-medium ${
                              sent.label === 'Bullish'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : sent.label === 'Bearish'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {sent.label}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td
                        className="py-2 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-2.5">
                          {(q.assetClass === 'equity' || q.assetClass === 'index') && (
                            <button
                              type="button"
                              onClick={() => onOpenOptions(q.symbol)}
                              className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:underline cursor-pointer"
                            >
                              Options
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenChartStudio(q.symbol)}
                            className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            Chart
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveFromWatchlist(q.symbol)}
                            title={`Remove ${q.symbol}`}
                            aria-label={`Remove ${q.symbol} from watchlist`}
                            className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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
      </section>
    </div>
  );
};
