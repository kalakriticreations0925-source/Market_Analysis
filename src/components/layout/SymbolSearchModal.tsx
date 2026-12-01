import React, { useEffect, useRef, useState } from 'react';
import { Check, Layers, LineChart, Plus, Search, X } from 'lucide-react';
import type { SearchResult } from '../../types/market.ts';
import { getDisplayTicker } from '../../lib/format.ts';

interface SymbolSearchModalProps {
  open: boolean;
  onClose: () => void;
  trackedSymbols: string[];
  onToggleTrack: (symbol: string) => void;
  onSelectForChart: (symbol: string) => void;
  onSelectForOptions: (symbol: string) => void;
}

export const SymbolSearchModal: React.FC<SymbolSearchModalProps> = ({
  open,
  onClose,
  trackedSymbols,
  onToggleTrack,
  onSelectForChart,
  onSelectForOptions,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const trackedSet = new Set(trackedSymbols);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 40);
    return () => clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `/api/market/search?q=${encodeURIComponent(query.trim())}`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as { results?: SearchResult[] };
          setResults(data.results ?? []);
        }
      } catch {
        // ignore abort
      } finally {
        setLoading(false);
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 backdrop-blur-[2px] p-2 pt-3 sm:p-4 sm:pt-20"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Search stocks and indices"
    >
      <div
        className="w-full max-w-xl max-h-[85dvh] flex flex-col rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 sm:gap-3 px-3.5 sm:px-4 py-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search US or Indian tickers (e.g. RELIANCE.NS, NIFTY, NVDA)..."
            className="flex-1 bg-transparent text-base sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none min-w-0"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-2 -mr-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results */}
        <div className="flex-1 min-h-0 max-h-[65dvh] sm:max-h-96 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {loading && results.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Searching global exchanges...
            </div>
          ) : results.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No matching stocks or indices found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            results.map((item) => {
              const tracked = trackedSet.has(item.symbol);
              return (
                <div
                  key={item.symbol}
                  className="px-3.5 sm:px-4 py-3 sm:py-2.5 flex items-center justify-between gap-2.5 sm:gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectForChart(item.symbol);
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                        {getDisplayTicker(item.symbol)}
                      </span>
                      <span className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        {item.name}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {item.exchange} · {item.sector}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    {(item.assetClass === 'equity' || item.assetClass === 'index') && (
                      <button
                        type="button"
                        onClick={() => {
                          onSelectForOptions(item.symbol);
                          onClose();
                        }}
                        title={`Open ${item.symbol} Option Chain`}
                        className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Options</span>
                        <span className="sm:hidden">OC</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectForChart(item.symbol);
                        onClose();
                      }}
                      className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <LineChart className="h-3.5 w-3.5" />
                      Chart
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTrack(item.symbol)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                        tracked
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700'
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
                </div>
              );
            })
          )}
        </div>

        <div className="px-3.5 sm:px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          <span>Tap any instrument to open its chart or track in your watchlist.</span>
          <span className="hidden sm:inline font-mono">ESC to close</span>
        </div>
      </div>
    </div>
  );
};
