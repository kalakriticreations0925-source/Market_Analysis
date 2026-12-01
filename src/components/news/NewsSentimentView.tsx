import React, { useMemo, useState } from 'react';
import {
  Activity,
  ExternalLink,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  MarketRegion,
  NewsResponse,
  SentimentLabel,
  StockQuote,
} from '../../types/market.ts';
import {
  formatPrice,
  formatRelativeTime,
  formatSignedPercent,
  getDisplayTicker,
} from '../../lib/format.ts';

interface NewsSentimentViewProps {
  selectedSymbol: string;
  scopeMode: 'market' | 'symbol';
  onScopeModeChange: (mode: 'market' | 'symbol') => void;
  marketRegion: MarketRegion;
  onMarketRegionChange: (region: MarketRegion) => void;
  newsData: NewsResponse | null;
  loading: boolean;
  onRefresh: () => void;
  quotesBySymbol: Map<string, StockQuote>;
  onSelectSymbolForChart: (symbol: string) => void;
  onFilterBySymbol: (symbol: string) => void;
}

export const NewsSentimentView: React.FC<NewsSentimentViewProps> = ({
  selectedSymbol,
  scopeMode,
  onScopeModeChange,
  marketRegion,
  onMarketRegionChange,
  newsData,
  loading,
  onRefresh,
  quotesBySymbol,
  onSelectSymbolForChart,
  onFilterBySymbol,
}) => {
  const [sentimentFilter, setSentimentFilter] = useState<'All' | SentimentLabel>('All');
  const [sourceFilter, setSourceFilter] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const availableSources = useMemo(() => {
    if (!newsData) return [];
    return Array.from(new Set(newsData.articles.map((a) => a.source))).sort();
  }, [newsData]);

  const filteredArticles = useMemo(() => {
    if (!newsData) return [];
    const q = searchQuery.trim().toLowerCase();
    return newsData.articles.filter((article) => {
      if (sentimentFilter !== 'All' && article.sentimentLabel !== sentimentFilter) return false;
      if (sourceFilter !== 'All' && article.source !== sourceFilter) return false;
      if (
        q &&
        !article.title.toLowerCase().includes(q) &&
        !article.summary.toLowerCase().includes(q) &&
        !article.symbols.some((s) => s.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    });
  }, [newsData, sentimentFilter, sourceFilter, searchQuery]);

  const summary = newsData?.summary;

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Scope Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 font-display">
            Financial News & Sentiment Analysis
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Real-time headline aggregation scored across financial lexicon signals for market-wide and equity-specific sentiment.
          </p>
        </div>

        <div className="flex items-center gap-2 max-w-full w-full sm:w-auto">
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 overflow-x-auto no-scrollbar flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={() => {
                onScopeModeChange('market');
                onMarketRegionChange('ALL');
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scopeMode === 'market' && marketRegion === 'ALL'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              All Markets
            </button>
            <button
              type="button"
              onClick={() => {
                onScopeModeChange('market');
                onMarketRegionChange('IN');
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scopeMode === 'market' && marketRegion === 'IN'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              India
            </button>
            <button
              type="button"
              onClick={() => {
                onScopeModeChange('market');
                onMarketRegionChange('US');
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scopeMode === 'market' && marketRegion === 'US'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              US
            </button>
            <button
              type="button"
              onClick={() => onScopeModeChange('symbol')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scopeMode === 'symbol'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {getDisplayTicker(selectedSymbol)}
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh news feed"
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Aggregate Sentiment Overview Bar (Full Width) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        {/* Overall Classification & Index Score */}
        <div className="lg:col-span-4 p-4 sm:p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {summary?.scope ?? 'Overall Market'} Sentiment Score
          </div>
          <div className="mt-2 flex items-baseline gap-3">
            <span
              className={`text-3xl font-bold font-mono tabular-nums ${
                summary?.overallLabel === 'Bullish'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : summary?.overallLabel === 'Bearish'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {summary ? `${summary.score > 0 ? '+' : ''}${summary.score}` : '—'}
            </span>
            <span
              className={`inline-flex items-center gap-1 text-sm font-semibold ${
                summary?.overallLabel === 'Bullish'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : summary?.overallLabel === 'Bearish'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {summary?.overallLabel === 'Bullish' ? (
                <TrendingUp className="h-4 w-4" />
              ) : summary?.overallLabel === 'Bearish' ? (
                <TrendingDown className="h-4 w-4" />
              ) : (
                <Activity className="h-4 w-4" />
              )}
              {summary?.overallLabel ?? 'Analyzing'}
            </span>
          </div>
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Scale -100 (Bearish) to +100 (Bullish) · {summary?.totalArticles ?? 0} articles analyzed
          </div>
        </div>

        {/* Distribution Breakdown */}
        <div className="lg:col-span-4 p-5 flex flex-col justify-center">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              Sentiment Distribution
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              {newsData?.feedOrigin === 'live' ? 'Live Wire RSS' : 'Curated Market Feed'}
            </span>
          </div>

          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
            <div
              style={{ width: `${summary?.bullishPercent ?? 0}%` }}
              className="bg-emerald-600 transition-all duration-300"
            />
            <div
              style={{ width: `${summary?.neutralPercent ?? 0}%` }}
              className="bg-slate-400 dark:bg-slate-500 transition-all duration-300"
            />
            <div
              style={{ width: `${summary?.bearishPercent ?? 0}%` }}
              className="bg-red-600 transition-all duration-300"
            />
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
            <div>
              <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                {summary?.bullishPercent ?? 0}%
              </div>
              <div className="text-slate-500 dark:text-slate-400 font-sans">
                Bullish ({summary?.bullishCount ?? 0})
              </div>
            </div>
            <div>
              <div className="text-slate-700 dark:text-slate-300 font-semibold">
                {summary?.neutralPercent ?? 0}%
              </div>
              <div className="text-slate-500 dark:text-slate-400 font-sans">
                Neutral ({summary?.neutralCount ?? 0})
              </div>
            </div>
            <div>
              <div className="text-red-600 dark:text-red-400 font-semibold">
                {summary?.bearishPercent ?? 0}%
              </div>
              <div className="text-slate-500 dark:text-slate-400 font-sans">
                Bearish ({summary?.bearishCount ?? 0})
              </div>
            </div>
          </div>
        </div>

        {/* Detected Key Signal Drivers */}
        <div className="lg:col-span-4 p-5 flex flex-col justify-center gap-2.5">
          <div>
            <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              Top Bullish Signals
            </div>
            <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              {summary && summary.topBullishDrivers.length > 0
                ? summary.topBullishDrivers.join(' · ')
                : 'No dominant bullish signals detected'}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-red-700 dark:text-red-400">
              Top Bearish Signals
            </div>
            <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              {summary && summary.topBearishDrivers.length > 0
                ? summary.topBearishDrivers.join(' · ')
                : 'No dominant bearish signals detected'}
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: News Feed (8 cols) + Watchlist Sentiment Matrix (4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Aggregated News Stream */}
        <div className="lg:col-span-8 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
          {/* Filters Header */}
          <div className="p-3 sm:p-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5">
            <div className="relative w-full sm:flex-1 sm:min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter headlines by ticker or keyword..."
                className="w-full pl-8 pr-3 py-2 sm:py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full">
              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0">
                {(['All', 'Bullish', 'Neutral', 'Bearish'] as const).map((lbl) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => setSentimentFilter(lbl)}
                    className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      sentimentFilter === lbl
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                aria-label="Filter by news source"
                className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 shrink-0"
              >
                <option value="All">All Sources</option>
                {availableSources.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Articles List */}
          {loading && !newsData ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Aggregating financial news and computing sentiment scores...
            </div>
          ) : filteredArticles.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                No articles match the current sentiment or keyword filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSentimentFilter('All');
                  setSourceFilter('All');
                  setSearchQuery('');
                }}
                className="mt-3 px-3.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 rounded-md hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredArticles.map((article) => {
                const isBull = article.sentimentLabel === 'Bullish';
                const isBear = article.sentimentLabel === 'Bearish';
                return (
                  <article
                    key={article.id}
                    className="p-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          {article.source}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatRelativeTime(article.publishedAt)}
                        </span>
                        {article.symbols.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1.5">
                              {article.symbols.map((sym) => (
                                <button
                                  key={sym}
                                  type="button"
                                  onClick={() => onSelectSymbolForChart(sym)}
                                  className="font-mono font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  {getDisplayTicker(sym)}
                                </button>
                              ))}
                            </span>
                          </>
                        )}
                      </div>

                      <div
                        className={`inline-flex items-center gap-1 font-medium font-mono tabular-nums ${
                          isBull
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : isBear
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {isBull ? (
                          <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : isBear ? (
                          <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span className="font-sans">{article.sentimentLabel}</span>
                        <span>
                          ({article.sentimentScore > 0 ? '+' : ''}
                          {article.sentimentScore.toFixed(2)})
                        </span>
                      </div>
                    </div>

                    <h3 className="mt-1.5 text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                      <a
                        href={article.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors inline-flex items-baseline gap-1.5"
                      >
                        <span>{article.title}</span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-60" aria-hidden="true" />
                      </a>
                    </h3>

                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {article.summary}
                    </p>

                    {article.signals.length > 0 && (
                      <div className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                        Signals: <span className="text-slate-700 dark:text-slate-300">{article.signals.join(' · ')}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">
                          Confidence {Math.round(article.confidence * 100)}%
                        </span>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Stock-by-Stock Sentiment Matrix */}
        <div className="lg:col-span-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
          <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-display">
              Tracked Stock Sentiment
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Compare news sentiment against live price momentum.
            </p>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {(newsData?.symbolSentiments ?? []).map((item) => {
              const q = quotesBySymbol.get(item.symbol);
              const isBull = item.label === 'Bullish';
              const isBear = item.label === 'Bearish';
              const isSelected = scopeMode === 'symbol' && selectedSymbol === item.symbol;

              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => onFilterBySymbol(item.symbol)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer ${
                    isSelected ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold font-mono text-slate-900 dark:text-slate-100">
                        {getDisplayTicker(item.symbol)}
                      </span>
                      {q && (
                        <span
                          className={`text-xs font-mono tabular-nums ${
                            q.changePercent >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {formatSignedPercent(q.changePercent)}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {item.name}
                      {q ? ` · ${formatPrice(q.price, q.currency)}` : ''}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`text-xs font-semibold ${
                        isBull
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : isBear
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {item.label}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {item.score > 0 ? '+' : ''}
                      {item.score} · {item.articleCount} art.
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
