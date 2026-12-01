import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart2,
  Bookmark,
  BookmarkCheck,
  CandlestickChart,
  ChevronRight,
  Crosshair,
  Layers,
  LineChart,
  Lock,
  Minus,
  Plus,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  ZoomIn,
  ZoomOut,
  Check,
  GitFork,
} from 'lucide-react';
import type {
  ChartDrawing,
  ChartType,
  DrawingToolType,
  IndicatorConfig,
  MultiTimeframeSignalResponse,
  NewsResponse,
  OHLCVBar,
  RecordedSignalEntry,
  StockQuote,
  TimeframeKey,
} from '../../types/market.ts';
import { computeAllIndicators, computeBuySellSignal } from '../../lib/indicators.ts';
import {
  buildRecordKey,
  formatSignalTimestamp,
  formatTimeframeShort,
  isDirectionalAction,
} from '../../lib/signalLedger.ts';
import {
  formatCompactNumber,
  formatMarketCap,
  formatPlainNumber,
  formatPrice,
  formatSignedDelta,
  formatSignedPercent,
  getDisplayTicker,
} from '../../lib/format.ts';
import { InteractiveChart } from './InteractiveChart.tsx';
import { ChartBottomBar } from './ChartBottomBar.tsx';
import { SignalGauge } from '../signals/SignalGauge.tsx';

interface ChartStudioProps {
  symbol: string;
  quote: StockQuote | undefined;
  bars: OHLCVBar[];
  loadingBars: boolean;
  timeframe: TimeframeKey;
  onTimeframeChange: (tf: TimeframeKey) => void;
  chartType: ChartType;
  onChartTypeChange: (ct: ChartType) => void;
  indicatorConfig: IndicatorConfig;
  onIndicatorConfigChange: (next: IndicatorConfig) => void;
  drawings: ChartDrawing[];
  onAddDrawing: (drawing: Omit<ChartDrawing, 'id' | 'createdAt'>) => void;
  onRemoveDrawing: (id: string) => void;
  onUndoDrawing: () => void;
  onClearDrawings: () => void;
  isTracked: boolean;
  onToggleTrack: (symbol: string) => void;
  symbolNews: NewsResponse | null;
  onOpenNewsTab: () => void;
  onOpenOptions?: (symbol: string) => void;
  recordedSignals: RecordedSignalEntry[];
  onRecordSignal: (
    payload: Omit<
      RecordedSignalEntry,
      'id' | 'recordedAt' | 'sessionDate' | 'highestSeen' | 'lowestSeen'
    >
  ) => void;
  isDark: boolean;
}

const TOP_INTERVALS: Array<{ key: TimeframeKey; label: string; match?: TimeframeKey[] }> = [
  { key: '5m', label: '5m' },
  { key: '10m', label: '10m' },
  { key: '15m', label: '15m' },
  { key: '1h', label: '1h' },
  { key: '6M', label: 'Day', match: ['3M', '6M', '1Y'] },
  { key: '5Y', label: 'Week' },
];

const DRAWING_TOOLS: Array<{
  id: DrawingToolType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'cursor', label: 'Crosshair & Pan', icon: Crosshair },
  { id: 'trendline', label: 'Trendline', icon: TrendingUp },
  { id: 'hline', label: 'Horizontal Level', icon: Minus },
  { id: 'fibonacci', label: 'Fibonacci Retracement', icon: GitFork },
  { id: 'measure', label: 'Price Measure Box', icon: Ruler },
  { id: 'note', label: 'Text Annotation', icon: StickyNote },
];

export const ChartStudio: React.FC<ChartStudioProps> = ({
  symbol,
  quote,
  bars,
  loadingBars,
  timeframe,
  onTimeframeChange,
  chartType,
  onChartTypeChange,
  indicatorConfig,
  onIndicatorConfigChange,
  drawings,
  onAddDrawing,
  onRemoveDrawing,
  onUndoDrawing,
  onClearDrawings,
  isTracked,
  onToggleTrack,
  symbolNews,
  onOpenNewsTab,
  onOpenOptions,
  recordedSignals,
  onRecordSignal,
  isDark,
}) => {
  const [activeTool, setActiveTool] = useState<DrawingToolType>('cursor');
  const [showIndicatorsMenu, setShowIndicatorsMenu] = useState(false);
  const [mtfData, setMtfData] = useState<MultiTimeframeSignalResponse | null>(null);
  const [zoomTrigger, setZoomTrigger] = useState<{ dir: 'in' | 'out' | 'reset'; seq: number }>({
    dir: 'reset',
    seq: 0,
  });
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobileViewport(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Fetch Multi-Timeframe (5m, 10m, 15m, 1h, Day) Buy/Sell Confluence for active symbol
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/market/signals/${encodeURIComponent(symbol)}/mtf`, {
      signal: controller.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: MultiTimeframeSignalResponse | null) => {
        if (data?.timeframes) {
          setMtfData(data);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [symbol]);

  const indicators = useMemo(
    () => computeAllIndicators(bars, indicatorConfig),
    [bars, indicatorConfig]
  );

  const tradeSignal = useMemo(
    () => computeBuySellSignal(bars, indicators, indicatorConfig),
    [bars, indicators, indicatorConfig]
  );

  const symbolDrawings = useMemo(
    () => drawings.filter((d) => d.symbol === symbol),
    [drawings, symbol]
  );

  const activeIndicatorCount = [
    indicatorConfig.sma20,
    indicatorConfig.sma50,
    indicatorConfig.ema12,
    indicatorConfig.ema26,
    indicatorConfig.bollinger,
    indicatorConfig.supertrend,
    indicatorConfig.volume,
    indicatorConfig.rsi,
    indicatorConfig.macd,
    indicatorConfig.signals,
  ].filter(Boolean).length;

  const toggleIndicator = (key: keyof IndicatorConfig) => {
    onIndicatorConfigChange({
      ...indicatorConfig,
      [key]: !indicatorConfig[key],
    });
  };

  const isPositive = (quote?.change ?? 0) >= 0;

  return (
    <div className="flex flex-col gap-3 sm:gap-4">
      {/* Instrument Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg px-3.5 py-3 sm:px-5 sm:py-4">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1.5 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 font-display shrink-0">
                {getDisplayTicker(symbol)}
              </h1>
              <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                {quote?.name ?? symbol}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
              <span>{quote?.exchange ?? 'MARKET'}</span>
              {quote?.marketOpen !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      quote.marketOpen
                        ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                        : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {quote.marketOpen ? 'Market Open' : 'Market Closed'}
                  </span>
                </>
              )}
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline">{quote?.sector ?? 'Equities'}</span>
              {quote?.marketCap && (
                <>
                  <span className="hidden sm:inline" aria-hidden="true">·</span>
                  <span className="hidden sm:inline font-mono tabular-nums">
                    Mkt Cap {formatMarketCap(quote.marketCap, quote.currency)}
                  </span>
                </>
              )}
              {quote?.peRatio && (
                <>
                  <span className="hidden md:inline" aria-hidden="true">·</span>
                  <span className="hidden md:inline font-mono tabular-nums">P/E {quote.peRatio.toFixed(1)}</span>
                </>
              )}
            </div>
          </div>

          {quote && (
            <div className="flex items-baseline gap-2.5 sm:gap-3">
              <span className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {formatPrice(quote.price, quote.currency)}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs sm:text-sm font-mono font-medium tabular-nums ${
                  isPositive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {isPositive ? (
                  <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {formatSignedDelta(quote.change)} ({formatSignedPercent(quote.changePercent)})
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-4 sm:gap-5 w-full sm:w-auto">
          {quote && (
            <div className="hidden xl:flex items-center gap-5 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
              <div>
                <div className="text-slate-400 dark:text-slate-500 font-sans">Day Range</div>
                <div>
                  {formatPlainNumber(quote.dayLow)} – {formatPlainNumber(quote.dayHigh)}
                </div>
              </div>
              <div>
                <div className="text-slate-400 dark:text-slate-500 font-sans">Volume</div>
                <div>{formatCompactNumber(quote.volume)}</div>
              </div>
              <div>
                <div className="text-slate-400 dark:text-slate-500 font-sans">Bid / Ask</div>
                <div>
                  {formatPlainNumber(quote.bid)} / {formatPlainNumber(quote.ask)}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 w-full sm:w-auto">
            {onOpenOptions && (
              <button
                type="button"
                onClick={() => onOpenOptions(symbol)}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3 min-h-[38px] sm:min-h-0 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" />
                Option Chain
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleTrack(symbol)}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[38px] sm:min-h-0 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isTracked
                  ? 'border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                  : 'bg-blue-600 text-white hover:bg-blue-700'
              }`}
            >
              {isTracked ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Tracking
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  Track Symbol
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Chart Workstation Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left & Center: Chart Toolbar + Drawing Rail + Canvas (9 cols on xl) */}
        <div className="xl:col-span-9 flex flex-col border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
          {/* Top Chart Toolbar */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 px-2.5 sm:px-3.5 py-2 sm:py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80">
            {/* Top Candle Interval Switcher (TradingView Style: 5m, 10m, 15m, 1h, Day, Week) */}
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 overflow-x-auto no-scrollbar max-w-full">
              {TOP_INTERVALS.map((item) => {
                const active = item.match
                  ? item.match.includes(timeframe)
                  : timeframe === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onTimeframeChange(item.key)}
                    className={`px-2.5 py-1.5 sm:py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {/* Chart Type + Indicators + Zoom */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full sm:overflow-visible">
              {/* Chart Type Switcher */}
              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => onChartTypeChange('candlestick')}
                  title="Candlestick Chart"
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    chartType === 'candlestick'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <CandlestickChart className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Candles</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChartTypeChange('bar')}
                  title="OHLC Bar Chart"
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    chartType === 'bar'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <BarChart2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">OHLC Bar</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChartTypeChange('line')}
                  title="Line Chart"
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    chartType === 'line'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <LineChart className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Line</span>
                </button>
              </div>

              {/* Quick Buy/Sell Chart Signals Toggle */}
              <button
                type="button"
                onClick={() => toggleIndicator('signals')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  indicatorConfig.signals
                    ? 'border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                <span className="sm:hidden">Signals</span>
                <span className="hidden sm:inline">Buy/Sell Signals</span>
              </button>

              {/* Technical Indicators Popover Trigger */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setShowIndicatorsMenu((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                    showIndicatorsMenu
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span className="sm:hidden">Ind ({activeIndicatorCount})</span>
                  <span className="hidden sm:inline">Indicators ({activeIndicatorCount})</span>
                </button>

                {showIndicatorsMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-30 bg-slate-950/35 sm:hidden"
                      onClick={() => setShowIndicatorsMenu(false)}
                    />
                    <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-auto sm:right-0 sm:mt-1.5 z-40 sm:w-72 max-h-[75dvh] overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-3.5">
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Technical Indicators
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowIndicatorsMenu(false)}
                        className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Done
                      </button>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500 pt-1">
                        Price Overlays
                      </div>
                      {(
                        [
                          ['signals', 'Buy / Sell Markers & Targets', 'bg-emerald-600'],
                          ['supertrend', 'Supertrend (10, 3)', 'bg-emerald-500'],
                          ['sma20', `SMA (${indicatorConfig.sma20Period})`, 'bg-blue-600'],
                          ['sma50', `SMA (${indicatorConfig.sma50Period})`, 'bg-amber-600'],
                          ['ema12', 'EMA (12)', 'bg-teal-600'],
                          ['ema26', 'EMA (26)', 'bg-violet-600'],
                          ['bollinger', `Bollinger Bands (${indicatorConfig.bbPeriod}, ${indicatorConfig.bbStdDev}σ)`, 'bg-sky-500'],
                          ['volume', 'Volume Histogram', 'bg-slate-500'],
                        ] as const
                      ).map(([key, label, swatch]) => (
                        <label
                          key={key}
                          className="flex items-center justify-between py-1 px-1.5 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                            <span className={`w-2.5 h-0.5 rounded ${swatch}`} />
                            {label}
                          </span>
                          <input
                            type="checkbox"
                            checked={Boolean(indicatorConfig[key])}
                            onChange={() => toggleIndicator(key)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                        </label>
                      ))}

                      <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                        Momentum Oscillators
                      </div>
                      {(
                        [
                          ['rsi', `RSI (${indicatorConfig.rsiPeriod})`, 'bg-indigo-500'],
                          ['macd', 'MACD (12, 26, 9)', 'bg-blue-600'],
                        ] as const
                      ).map(([key, label, swatch]) => (
                        <label
                          key={key}
                          className="flex items-center justify-between py-1 px-1.5 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                            <span className={`w-2.5 h-0.5 rounded ${swatch}`} />
                            {label}
                          </span>
                          <input
                            type="checkbox"
                            checked={Boolean(indicatorConfig[key])}
                            onChange={() => toggleIndicator(key)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                        </label>
                      ))}

                      {/* Customizable Parameters */}
                      <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">
                            Fast SMA
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={100}
                            value={indicatorConfig.sma20Period}
                            onChange={(e) =>
                              onIndicatorConfigChange({
                                ...indicatorConfig,
                                sma20Period: Math.max(5, Math.min(100, Number(e.target.value) || 20)),
                              })
                            }
                            className="w-full px-1.5 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">
                            Slow SMA
                          </label>
                          <input
                            type="number"
                            min={10}
                            max={200}
                            value={indicatorConfig.sma50Period}
                            onChange={(e) =>
                              onIndicatorConfigChange({
                                ...indicatorConfig,
                                sma50Period: Math.max(10, Math.min(200, Number(e.target.value) || 50)),
                              })
                            }
                            className="w-full px-1.5 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">
                            RSI Len
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={30}
                            value={indicatorConfig.rsiPeriod}
                            onChange={(e) =>
                              onIndicatorConfigChange({
                                ...indicatorConfig,
                                rsiPeriod: Math.max(5, Math.min(30, Number(e.target.value) || 14)),
                              })
                            }
                            className="w-full px-1.5 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                  </>
                )}
              </div>

              {/* Zoom Controls */}
              <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setZoomTrigger((z) => ({ dir: 'in', seq: z.seq + 1 }))}
                  title="Zoom In"
                  aria-label="Zoom In"
                  className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomTrigger((z) => ({ dir: 'out', seq: z.seq + 1 }))}
                  title="Zoom Out"
                  aria-label="Zoom Out"
                  className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border-l border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomTrigger((z) => ({ dir: 'reset', seq: z.seq + 1 }))}
                  title="Reset View"
                  aria-label="Reset View"
                  className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 border-l border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Chart Body: Responsive Drawing Tool Rail (horizontal on mobile, vertical rail on md+) + Interactive Canvas */}
          <div className="flex flex-col md:flex-row flex-1 min-h-[380px] md:min-h-[540px]">
            {/* Drawing Tools Rail */}
            <div className="w-full md:w-11 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900 flex flex-row md:flex-col items-center px-2 py-1.5 md:px-0 md:py-2 gap-1 overflow-x-auto no-scrollbar">
              {DRAWING_TOOLS.map((tool) => {
                const Icon = tool.icon;
                const active = activeTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    title={tool.label}
                    aria-label={tool.label}
                    onClick={() => setActiveTool(tool.id)}
                    className={`w-9 h-9 md:w-8 md:h-8 shrink-0 flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}

              <div className="mx-1 h-5 w-px md:mx-0 md:my-1.5 md:h-px md:w-6 bg-slate-200 dark:bg-slate-800 shrink-0" />

              <button
                type="button"
                title="Undo Last Annotation"
                aria-label="Undo Last Annotation"
                disabled={symbolDrawings.length === 0}
                onClick={onUndoDrawing}
                className="w-9 h-9 md:w-8 md:h-8 shrink-0 flex items-center justify-center rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <Undo2 className="h-4 w-4" />
              </button>

              <button
                type="button"
                title="Clear All Annotations"
                aria-label="Clear All Annotations"
                disabled={symbolDrawings.length === 0}
                onClick={onClearDrawings}
                className="w-9 h-9 md:w-8 md:h-8 shrink-0 flex items-center justify-center rounded-md text-slate-600 dark:text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>

            {/* Canvas Viewport */}
            <div className="flex-1 min-w-0 relative">
              {loadingBars && bars.length === 0 ? (
                <div className="h-[380px] md:h-[540px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 px-4 text-center">
                  Loading historical OHLCV bars for {symbol}...
                </div>
              ) : (
                <InteractiveChart
                  symbol={symbol}
                  bars={bars}
                  indicators={indicators}
                  chartType={chartType}
                  timeframe={timeframe}
                  indicatorConfig={indicatorConfig}
                  signalMarkers={tradeSignal.markers}
                  tradePlan={{
                    action: tradeSignal.action,
                    entryPrice: tradeSignal.entryPrice,
                    target1: tradeSignal.target1,
                    target2: tradeSignal.target2,
                    stopLoss: tradeSignal.stopLoss,
                  }}
                  activeTool={activeTool}
                  drawings={symbolDrawings}
                  onAddDrawing={onAddDrawing}
                  onToolComplete={() => setActiveTool('cursor')}
                  isDark={isDark}
                  height={isMobileViewport ? 380 : 540}
                  zoomTrigger={zoomTrigger}
                />
              )}
            </div>
          </div>

          {/* TradingView-style Bottom Timeframe & Range Bar */}
          <ChartBottomBar
            timeframe={timeframe}
            onTimeframeChange={onTimeframeChange}
            market={quote?.market}
            onResetZoom={() => setZoomTrigger((z) => ({ dir: 'reset', seq: z.seq + 1 }))}
          />
        </div>

        {/* Right Side Panel: Technical Signals, Annotations & Symbol Sentiment (3 cols on xl) */}
        <div className="xl:col-span-3 flex flex-col border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
          {/* 1. Live Technical Buy / Sell Signal Engine */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
                Technical Signal
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {timeframe === '6M' ? 'Day' : timeframe} · {tradeSignal.factors.length} indicators
              </span>
            </div>

            {/* TradingView-Style Semicircle Technical Gauge */}
            <SignalGauge
              action={tradeSignal.action}
              score={tradeSignal.score}
              buyCount={tradeSignal.buyCount}
              neutralCount={tradeSignal.neutralCount}
              sellCount={tradeSignal.sellCount}
              compact
            />

            {/* Multi-Timeframe Confluence Bar (5m · 10m · 15m · 1h · Day) */}
            {mtfData && mtfData.symbol === symbol && mtfData.timeframes.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-[11px] mb-1.5">
                  <span className="text-slate-500 dark:text-slate-400 font-medium">
                    Multi-Timeframe View
                  </span>
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    All: {mtfData.consensusAction}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {mtfData.timeframes.map((tf) => {
                    const isBuy = tf.action === 'Strong Buy' || tf.action === 'Buy';
                    const isSell = tf.action === 'Strong Sell' || tf.action === 'Sell';
                    const isCurrent =
                      tf.timeframe === '6M'
                        ? timeframe === '3M' || timeframe === '6M' || timeframe === '1Y'
                        : timeframe === tf.timeframe;
                    return (
                      <button
                        key={tf.timeframe}
                        type="button"
                        onClick={() => onTimeframeChange(tf.timeframe)}
                        title={`${tf.label}: ${tf.action} (Score ${tf.score > 0 ? '+' : ''}${tf.score})`}
                        className={`py-1 px-1 rounded text-center border transition-colors cursor-pointer ${
                          isCurrent
                            ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {tf.label}
                        </div>
                        <div
                          className={`text-[10px] font-semibold truncate ${
                            isBuy
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isSell
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {isBuy ? 'Buy' : isSell ? 'Sell' : 'Hold'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Locked Signal Anchor + Live Target/SL Verification + Record Call */}
            {tradeSignal.stopLoss !== null && tradeSignal.target1 !== null ? (
              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                      <Lock className="h-3 w-3 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="truncate">
                        {tradeSignal.signalAnchorType === 'session_open'
                          ? 'Session Open Lock'
                          : 'Signal Trigger Lock'}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {formatSignalTimestamp(tradeSignal.signalTime, timeframe)} ·{' '}
                      {formatTimeframeShort(timeframe)}
                    </div>
                  </div>

                  {(() => {
                    const recKey = buildRecordKey(symbol, timeframe, tradeSignal.signalTime);
                    const isSaved = recordedSignals.some(
                      (r) => buildRecordKey(r.symbol, r.timeframe, r.signalTime) === recKey
                    );
                    const isIndia =
                      quote?.market === 'IN' ||
                      symbol.endsWith('.NS') ||
                      symbol.endsWith('.BO') ||
                      symbol.startsWith('^NSE') ||
                      symbol.startsWith('^BSE');
                    return (
                      <button
                        type="button"
                        disabled={isSaved || !isDirectionalAction(tradeSignal.action)}
                        onClick={() => {
                          if (
                            tradeSignal.stopLoss === null ||
                            tradeSignal.target1 === null ||
                            tradeSignal.target2 === null
                          ) {
                            return;
                          }
                          onRecordSignal({
                            symbol,
                            name: quote?.name ?? symbol,
                            exchange: quote?.exchange ?? (isIndia ? 'NSE' : 'NASDAQ'),
                            currency: quote?.currency ?? (isIndia ? 'INR' : 'USD'),
                            timeframe,
                            action: tradeSignal.action,
                            score: tradeSignal.score,
                            entryPrice: tradeSignal.entryPrice,
                            stopLoss: tradeSignal.stopLoss,
                            target1: tradeSignal.target1,
                            target2: tradeSignal.target2,
                            signalTime: tradeSignal.signalTime,
                            anchorType: tradeSignal.signalAnchorType,
                            source: 'manual',
                            summaryReason: tradeSignal.summaryReason,
                            outcome: tradeSignal.outcome,
                            outcomeTime: tradeSignal.outcomeTime,
                          });
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors shrink-0 cursor-pointer disabled:cursor-default ${
                          isSaved
                            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400'
                        }`}
                      >
                        {isSaved ? (
                          <>
                            <BookmarkCheck className="h-3 w-3" />
                            Recorded
                          </>
                        ) : (
                          <>
                            <Bookmark className="h-3 w-3" />
                            Record Call
                          </>
                        )}
                      </button>
                    );
                  })()}
                </div>

                {/* Live Outcome Verification Strip */}
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70">
                  <span
                    className={`font-semibold text-[11px] ${
                      tradeSignal.outcome === 'target2_hit' || tradeSignal.outcome === 'target1_hit'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : tradeSignal.outcome === 'sl_hit'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-blue-600 dark:text-blue-400'
                    }`}
                  >
                    {tradeSignal.outcome === 'target2_hit'
                      ? 'Target 2 Hit'
                      : tradeSignal.outcome === 'target1_hit'
                        ? 'Target 1 Hit'
                        : tradeSignal.outcome === 'sl_hit'
                          ? 'Stop-Loss Hit'
                          : 'Active Setup'}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      tradeSignal.pnlPercent >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatSignedPercent(tradeSignal.pnlPercent)}
                  </span>
                </div>

                {/* Fixed Entry / Stop-Loss / Target 1 / Target 2 */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Locked Entry
                    </div>
                    <div className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                      {formatPrice(tradeSignal.entryPrice, quote?.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-red-600 dark:text-red-400">
                      Fixed Stop-Loss
                    </div>
                    <div className="font-mono font-medium tabular-nums text-red-600 dark:text-red-400">
                      {formatPrice(tradeSignal.stopLoss, quote?.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Fixed Target 1
                    </div>
                    <div className="font-mono font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatPrice(tradeSignal.target1, quote?.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Fixed Target 2 · {tradeSignal.riskReward}
                    </div>
                    <div className="font-mono font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                      {tradeSignal.target2 !== null
                        ? formatPrice(tradeSignal.target2, quote?.currency)
                        : '—'}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              tradeSignal.resistanceLevel !== null &&
              tradeSignal.supportLevel !== null && (
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      Buy Above (Breakout)
                    </div>
                    <div className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                      {formatPrice(tradeSignal.resistanceLevel, quote?.currency)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-red-600 dark:text-red-400">
                      Sell Below (Support)
                    </div>
                    <div className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                      {formatPrice(tradeSignal.supportLevel, quote?.currency)}
                    </div>
                  </div>
                </div>
              )
            )}

            {/* 8-Factor Indicator Breakdown */}
            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
              {tradeSignal.factors.map((factor) => (
                <div key={factor.name} className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-slate-700 dark:text-slate-200 font-medium truncate">
                      {factor.name}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {factor.reason}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-semibold text-[11px] ${
                        factor.vote === 'Buy'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : factor.vote === 'Sell'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {factor.vote}
                    </div>
                    <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                      {factor.value}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Verified Signal Track Record on this Timeframe */}
            {tradeSignal.signalHistory.length > 0 && (
              <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-[11px] mb-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Signal Accuracy ({formatTimeframeShort(timeframe)})
                  </span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {tradeSignal.recentWinRate !== null
                      ? `${tradeSignal.recentWinRate}% Hit (${tradeSignal.recentTotalCalls} calls)`
                      : 'Tracking'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {tradeSignal.signalHistory.slice(0, 5).map((rec, idx) => {
                    const won = rec.outcome === 'target1_hit' || rec.outcome === 'target2_hit';
                    const lost = rec.outcome === 'sl_hit';
                    return (
                      <div
                        key={`${rec.time}-${idx}`}
                        className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-100 dark:border-slate-800/70 last:border-0"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-semibold ${
                                rec.type === 'BUY'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {rec.type}
                            </span>
                            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {formatSignalTimestamp(rec.time, timeframe)}
                            </span>
                          </div>
                          <div className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400 truncate">
                            E {formatPrice(rec.entryPrice, quote?.currency)} · T1{' '}
                            {formatPrice(rec.target1, quote?.currency)}
                          </div>
                        </div>

                        <div className="text-right shrink-0 font-mono tabular-nums">
                          <div
                            className={`text-[10px] font-semibold ${
                              won
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : lost
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {rec.outcome === 'target2_hit'
                              ? 'T2 Hit'
                              : rec.outcome === 'target1_hit'
                                ? 'T1 Hit'
                                : rec.outcome === 'sl_hit'
                                  ? 'SL Hit'
                                  : 'Active'}
                          </div>
                          <div
                            className={`text-[10px] ${
                              rec.pnlPercent >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }`}
                          >
                            {formatSignedPercent(rec.pnlPercent)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <p className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] leading-snug text-slate-400 dark:text-slate-500">
              Entry, Target &amp; Stop-Loss are locked to the signal origin / session-open candle and graded automatically against subsequent price action. Technical analysis only; not investment advice.
            </p>
          </div>

          {/* 2. Active Symbol News Sentiment */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
                News Sentiment
              </h2>
              <button
                type="button"
                onClick={onOpenNewsTab}
                className="inline-flex items-center gap-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Full Feed
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {symbolNews ? (
              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between">
                  <span
                    className={`inline-flex items-center gap-1.5 text-sm font-semibold ${
                      symbolNews.summary.overallLabel === 'Bullish'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : symbolNews.summary.overallLabel === 'Bearish'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {symbolNews.summary.overallLabel === 'Bullish' ? (
                      <TrendingUp className="h-4 w-4" />
                    ) : symbolNews.summary.overallLabel === 'Bearish' ? (
                      <TrendingDown className="h-4 w-4" />
                    ) : (
                      <Activity className="h-4 w-4" />
                    )}
                    {symbolNews.summary.overallLabel}
                  </span>
                  <span className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {symbolNews.summary.score > 0 ? '+' : ''}
                    {symbolNews.summary.score} / 100
                  </span>
                </div>

                {/* Stacked Bar */}
                <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
                  <div
                    style={{ width: `${symbolNews.summary.bullishPercent}%` }}
                    className="bg-emerald-600"
                  />
                  <div
                    style={{ width: `${symbolNews.summary.neutralPercent}%` }}
                    className="bg-slate-400 dark:bg-slate-500"
                  />
                  <div
                    style={{ width: `${symbolNews.summary.bearishPercent}%` }}
                    className="bg-red-600"
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>{symbolNews.summary.bullishCount} Bullish</span>
                  <span>{symbolNews.summary.neutralCount} Neutral</span>
                  <span>{symbolNews.summary.bearishCount} Bearish</span>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Aggregating sentiment for {symbol}...
              </div>
            )}
          </div>

          {/* 3. Saved Chart Annotations */}
          <div className="p-4 flex-1 flex flex-col min-h-[160px]">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
                Annotations ({symbolDrawings.length})
              </h2>
              {symbolDrawings.length > 0 && (
                <button
                  type="button"
                  onClick={onClearDrawings}
                  className="text-xs text-slate-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            {symbolDrawings.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Select a tool on the left rail to draw trendlines, support levels, Fibonacci
                retracements, price measurements, or pinned analyst notes.
              </div>
            ) : (
              <ul className="space-y-1.5 overflow-y-auto max-h-52 pr-1">
                {symbolDrawings.map((d) => (
                  <li
                    key={d.id}
                    className="flex items-center justify-between gap-2 py-1.5 px-2 rounded bg-slate-50 dark:bg-slate-800/70 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 dark:text-slate-200 capitalize truncate">
                        {d.type === 'hline'
                          ? 'Horizontal Level'
                          : d.type === 'note'
                            ? d.label || 'Note'
                            : d.type}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatPlainNumber(d.p1.price)}
                        {d.p2 ? ` → ${formatPlainNumber(d.p2.price)}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveDrawing(d.id)}
                      aria-label="Delete annotation"
                      className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
