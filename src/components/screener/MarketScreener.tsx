import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Layers,
  LineChart,
  Plus,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type {
  AssetClass,
  CatalogInstrument,
  InstrumentMarket,
  MarketRegion,
  SearchResult,
  StockQuote,
} from '../../types/market.ts';
import {
  formatCompactNumber,
  formatMarketCap,
  formatPrice,
  formatSignedPercent,
  getDisplayTicker,
} from '../../lib/format.ts';

interface MarketScreenerProps {
  catalog: CatalogInstrument[];
  quotesBySymbol: Map<string, StockQuote>;
  trackedSymbols: string[];
  marketRegion: MarketRegion;
  onToggleTrack: (symbol: string) => void;
  onOpenChart: (symbol: string) => void;
  onOpenOptions: (symbol: string) => void;
}

export const MarketScreener: React.FC<MarketScreenerProps> = ({
  catalog,
  quotesBySymbol,
  trackedSymbols,
  marketRegion,
  onToggleTrack,
  onOpenChart,
  onOpenOptions,
}) => {
  const [marketFilter, setMarketFilter] = useState<'ALL' | InstrumentMarket>(marketRegion);
  const [assetFilter, setAssetFilter] = useState<'all' | AssetClass>('all');
  const [sectorFilter, setSectorFilter] = useState<string>('All');
  const [perfFilter, setPerfFilter] = useState<'all' | 'gainers' | 'losers'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<SearchResult[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);

  useEffect(() => {
    setMarketFilter(marketRegion);
  }, [marketRegion]);

  const trackedSet = useMemo(() => new Set(trackedSymbols), [trackedSymbols]);

  const sectors = useMemo(() => {
    return Array.from(new Set(catalog.map((c) => c.sector))).sort();
  }, [catalog]);

  // Debounced live remote search via /api/market/search so users can add any ticker globally
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setRemoteResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchingRemote(true);
      try {
        const res = await fetch(`/api/market/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as { results?: SearchResult[] };
          setRemoteResults(data.results ?? []);
        }
      } catch {
        // ignore abort/network
      } finally {
        setSearchingRemote(false);
      }
    }, 260);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const baseList = catalog.map((inst) => {
      const live = quotesBySymbol.get(inst.symbol);
      return {
        symbol: inst.symbol,
        name: inst.name,
        exchange: inst.exchange,
        sector: inst.sector,
        assetClass: inst.assetClass,
        market: inst.market,
        price: live?.price ?? inst.basePrice,
        currency: live?.currency ?? inst.currency,
        changePercent: live?.changePercent ?? 0,
        volume: live?.volume ?? inst.avgVolume,
        marketCap: live?.marketCap ?? inst.marketCap,
        peRatio: live?.peRatio ?? inst.peRatio,
        hasLiveQuote: Boolean(live),
      };
    });

    const filtered = baseList.filter((row) => {
      if (marketFilter !== 'ALL' && row.market !== marketFilter) return false;
      if (assetFilter !== 'all' && row.assetClass !== assetFilter) return false;
      if (sectorFilter !== 'All' && row.sector !== sectorFilter) return false;
      if (perfFilter === 'gainers' && row.changePercent <= 0) return false;
      if (perfFilter === 'losers' && row.changePercent >= 0) return false;
      if (
        q &&
        !row.symbol.toLowerCase().includes(q) &&
        !row.name.toLowerCase().includes(q) &&
        !row.sector.toLowerCase().includes(q) &&
        !row.exchange.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return filtered;
  }, [catalog, quotesBySymbol, marketFilter, assetFilter, sectorFilter, perfFilter, searchQuery]);

  const extraRemoteMatches = useMemo(() => {
    const existing = new Set(catalog.map((c) => c.symbol));
    return remoteResults.filter((r) => !existing.has(r.symbol));
  }, [remoteResults, catalog]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 font-display">
            Market Screener & Index Directory
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Select equities, global market indices, commodities, or search any live ticker to track in real time.
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          Tracking {trackedSymbols.length} instruments
        </div>
      </div>

      {/* Filter Bar */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg p-3 sm:p-3.5 flex flex-col lg:flex-row lg:flex-wrap lg:items-center lg:justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full lg:flex-wrap">
          {/* Market Region Filter */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0">
            {(
              [
                ['ALL', 'All Markets'],
                ['IN', 'India (NSE/BSE)'],
                ['US', 'US'],
                ['GLOBAL', 'Global'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setMarketFilter(val)}
                className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  marketFilter === val
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Asset Class Tabs */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0">
            {(
              [
                ['all', 'All Assets'],
                ['equity', 'Equities'],
                ['index', 'Indices'],
                ['commodity', 'Commodities'],
                ['crypto', 'Crypto'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setAssetFilter(val)}
                className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  assetFilter === val
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            aria-label="Filter by sector"
            className="px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 shrink-0"
          >
            <option value="All">All Sectors</option>
            {sectors.map((sec) => (
              <option key={sec} value={sec}>
                {sec}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 shrink-0">
            {(
              [
                ['all', 'All'],
                ['gainers', 'Gainers'],
                ['losers', 'Losers'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setPerfFilter(val)}
                className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  perfFilter === val
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:min-w-[240px] lg:flex-1 lg:max-w-xs">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search NSE/BSE or US ticker (e.g. RELIANCE.NS, NVDA)..."
            className="w-full pl-8 pr-3 py-2 sm:py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Live Remote Search Matches (Outside Local Catalog) */}
      {extraRemoteMatches.length > 0 && (
        <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Global Exchange Matches for &ldquo;{searchQuery.trim()}&rdquo;
            </span>
            {searchingRemote && (
              <span className="text-slate-500 dark:text-slate-400">Searching exchanges...</span>
            )}
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {extraRemoteMatches.map((item) => {
              const tracked = trackedSet.has(item.symbol);
              return (
                <div
                  key={item.symbol}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {item.symbol}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 truncate">
                        {item.name}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {item.exchange} · {item.sector}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(item.assetClass === 'equity' || item.assetClass === 'index') && (
                      <button
                        type="button"
                        onClick={() => onOpenOptions(item.symbol)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Options
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenChart(item.symbol)}
                      className="px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Analyze
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTrack(item.symbol)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        tracked
                          ? 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                      }`}
                    >
                      {tracked ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {tracked ? 'Tracking' : 'Track'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Directory (Mobile Cards + Desktop Table) */}
      <div className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-lg overflow-hidden">
        {/* Mobile Screener Cards */}
        <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
          {rows.length === 0 ? (
            <div className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
              No instruments in the directory match these filters.
            </div>
          ) : (
            rows.map((row) => {
              const tracked = trackedSet.has(row.symbol);
              const pos = row.changePercent >= 0;
              return (
                <div key={row.symbol} className="p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {getDisplayTicker(row.symbol)}
                        </span>
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">
                          {row.exchange}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {row.name}
                      </div>
                    </div>

                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatPrice(row.price, row.currency)}
                      </div>
                      {row.hasLiveQuote ? (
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
                          {formatSignedPercent(row.changePercent)}
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-400">Baseline</div>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {row.sector} · Cap {formatMarketCap(row.marketCap, row.currency)}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(row.assetClass === 'equity' || row.assetClass === 'index') && (
                        <button
                          type="button"
                          onClick={() => onOpenOptions(row.symbol)}
                          className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          OC
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenChart(row.symbol)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md cursor-pointer"
                      >
                        <LineChart className="h-3.5 w-3.5" />
                        Chart
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleTrack(row.symbol)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                          tracked
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700'
                            : 'bg-blue-600 text-white hover:bg-blue-700'
                        }`}
                      >
                        {tracked ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                        {tracked ? 'Tracking' : 'Track'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Screener Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Symbol & Name</th>
                <th className="py-2.5 px-3 hidden sm:table-cell">Exchange · Sector</th>
                <th className="py-2.5 px-3 text-right">Price</th>
                <th className="py-2.5 px-3 text-right">Day %</th>
                <th className="py-2.5 px-3 text-right hidden md:table-cell">Volume</th>
                <th className="py-2.5 px-3 text-right hidden lg:table-cell">Market Cap</th>
                <th className="py-2.5 px-3 text-right hidden xl:table-cell">P/E</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No instruments in the directory match these filters.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const tracked = trackedSet.has(row.symbol);
                  const pos = row.changePercent >= 0;
                  return (
                    <tr
                      key={row.symbol}
                      className="h-11 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                    >
                      <td className="py-2 px-4">
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {getDisplayTicker(row.symbol)}
                          </span>
                          <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                            {row.name}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-3 text-xs text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                        {row.exchange} · {row.sector}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                        {formatPrice(row.price, row.currency)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-xs tabular-nums">
                        {row.hasLiveQuote ? (
                          <span
                            className={`inline-flex items-center justify-end gap-1 font-medium ${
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
                            {formatSignedPercent(row.changePercent)}
                          </span>
                        ) : (
                          <span className="text-slate-400">Baseline</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 hidden md:table-cell">
                        {formatCompactNumber(row.volume)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 hidden lg:table-cell">
                        {formatMarketCap(row.marketCap, row.currency)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 hidden xl:table-cell">
                        {row.peRatio ? row.peRatio.toFixed(1) : '—'}
                      </td>
                      <td className="py-2 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {(row.assetClass === 'equity' || row.assetClass === 'index') && (
                            <button
                              type="button"
                              onClick={() => onOpenOptions(row.symbol)}
                              title={`Open ${row.symbol} Option Chain`}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                            >
                              <Layers className="h-3.5 w-3.5" />
                              Options
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenChart(row.symbol)}
                            title={`Open ${row.symbol} in Chart Studio`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                          >
                            <LineChart className="h-3.5 w-3.5" />
                            Chart
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleTrack(row.symbol)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                              tracked
                                ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300'
                                : 'bg-blue-600 text-white hover:bg-blue-700'
                            }`}
                          >
                            {tracked ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                Tracking
                              </>
                            ) : (
                              <>
                                <Plus className="h-3.5 w-3.5" />
                                Track
                              </>
                            )}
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
    </div>
  );
};
