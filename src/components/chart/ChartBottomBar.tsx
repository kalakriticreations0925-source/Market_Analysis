import React, { useEffect, useState } from 'react';
import type { InstrumentMarket, TimeframeKey } from '../../types/market.ts';

interface ChartBottomBarProps {
  timeframe: TimeframeKey;
  onTimeframeChange: (tf: TimeframeKey) => void;
  market?: InstrumentMarket;
  onResetZoom?: () => void;
}

const INTRADAY_INTERVALS: Array<{ key: TimeframeKey; label: string }> = [
  { key: '5m', label: '5m' },
  { key: '10m', label: '10m' },
  { key: '15m', label: '15m' },
  { key: '1h', label: '1h' },
];

const RANGE_PRESETS: Array<{ key: TimeframeKey; label: string; title: string }> = [
  { key: '1D', label: '1D', title: '1 Day (Intraday 5m)' },
  { key: '5D', label: '5D', title: '5 Days (15m)' },
  { key: '1M', label: '1M', title: '1 Month (1h)' },
  { key: '3M', label: '3M', title: '3 Months (Daily)' },
  { key: '6M', label: '6M', title: '6 Months (Daily)' },
  { key: '1Y', label: '1Y', title: '1 Year (Daily)' },
  { key: '5Y', label: '5Y', title: '5 Years (Weekly)' },
];

function getResolutionLabel(tf: TimeframeKey): string {
  switch (tf) {
    case '5m':
    case '1D':
      return '5m bar';
    case '10m':
      return '10m bar';
    case '15m':
    case '5D':
      return '15m bar';
    case '1h':
    case '1M':
      return '1h bar';
    case '3M':
    case '6M':
    case '1Y':
      return 'Day bar';
    case '5Y':
      return 'Week bar';
  }
}

export const ChartBottomBar: React.FC<ChartBottomBarProps> = ({
  timeframe,
  onTimeframeChange,
  market = 'US',
  onResetZoom,
}) => {
  const [clockText, setClockText] = useState('');

  useEffect(() => {
    const timeZone = market === 'IN' ? 'Asia/Kolkata' : 'America/New_York';
    const tzLabel = market === 'IN' ? 'IST' : 'EST';

    const updateClock = () => {
      try {
        const formatted = new Intl.DateTimeFormat('en-GB', {
          timeZone,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(new Date());
        setClockText(`${formatted} ${tzLabel}`);
      } catch {
        setClockText('');
      }
    };

    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, [market]);

  return (
    <div className="px-2.5 sm:px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90 flex items-center justify-between gap-2 text-xs select-none">
      {/* Left: Intraday Candle Intervals + TradingView Range Bar (horizontally scrollable on mobile) */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
        <div className="flex items-center gap-0.5 shrink-0" role="group" aria-label="Intraday intervals">
          {INTRADAY_INTERVALS.map((item) => {
            const active = timeframe === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onTimeframeChange(item.key)}
                className={`px-2 py-1.5 sm:py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <span
          className="mx-1 h-4 w-px bg-slate-200 dark:bg-slate-700 shrink-0"
          aria-hidden="true"
        />

        <div className="flex items-center gap-0.5 shrink-0" role="group" aria-label="Chart time ranges">
          {RANGE_PRESETS.map((item) => {
            const active = timeframe === item.key;
            return (
              <button
                key={item.key}
                type="button"
                title={item.title}
                onClick={() => onTimeframeChange(item.key)}
                className={`px-2 py-1.5 sm:py-1 text-xs font-mono font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Bar Resolution, Exchange Clock, Auto Scale */}
      <div className="flex items-center gap-2 sm:gap-3 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0 pl-1">
        <span className="hidden md:inline">{getResolutionLabel(timeframe)}</span>
        {clockText && (
          <>
            <span className="hidden md:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
              |
            </span>
            <span className="hidden sm:inline">{clockText}</span>
          </>
        )}
        {onResetZoom && (
          <>
            <span className="hidden sm:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
              |
            </span>
            <button
              type="button"
              onClick={onResetZoom}
              className="font-sans font-medium text-xs px-1.5 py-1 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
            >
              Auto
            </button>
          </>
        )}
      </div>
    </div>
  );
};
