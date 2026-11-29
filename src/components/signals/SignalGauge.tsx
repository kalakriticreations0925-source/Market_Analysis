import React from 'react';
import { Activity, TrendingDown, TrendingUp } from 'lucide-react';
import type { SignalAction } from '../../types/market.ts';

interface SignalGaugeProps {
  action: SignalAction;
  score: number; // -100 to +100
  buyCount: number;
  neutralCount: number;
  sellCount: number;
  compact?: boolean;
}

export const SignalGauge: React.FC<SignalGaugeProps> = ({
  action,
  score,
  buyCount,
  neutralCount,
  sellCount,
  compact = false,
}) => {
  const clamped = Math.max(-100, Math.min(100, score));
  // Map -100..+100 to -90deg..+90deg (0deg = straight up)
  const angleDeg = (clamped / 100) * 82;

  const isBuy = action === 'Strong Buy' || action === 'Buy';
  const isSell = action === 'Strong Sell' || action === 'Sell';

  const verdictColorClass = isBuy
    ? 'text-emerald-600 dark:text-emerald-400'
    : isSell
      ? 'text-red-600 dark:text-red-400'
      : 'text-amber-600 dark:text-amber-400';

  const needleColor = isBuy ? '#16A34A' : isSell ? '#DC2626' : '#D97706';

  return (
    <div className="flex flex-col items-center">
      {/* Semicircle Gauge SVG */}
      <div className={`relative w-full ${compact ? 'max-w-[180px]' : 'max-w-[210px]'}`}>
        <svg viewBox="0 0 200 112" className="w-full h-auto overflow-visible" aria-hidden="true">
          {/* 5 Segmented Arcs: Strong Sell, Sell, Neutral, Buy, Strong Buy */}
          <path
            d="M 20 98 A 80 80 0 0 1 40 44"
            fill="none"
            stroke="#DC2626"
            strokeWidth="10"
            strokeLinecap="round"
            opacity="0.9"
          />
          <path
            d="M 45 39 A 80 80 0 0 1 82 20"
            fill="none"
            stroke="#F87171"
            strokeWidth="10"
            strokeLinecap="round"
            opacity="0.85"
          />
          <path
            d="M 88 19 A 80 80 0 0 1 112 19"
            fill="none"
            stroke="#94A3B8"
            strokeWidth="10"
            strokeLinecap="round"
            opacity="0.7"
          />
          <path
            d="M 118 20 A 80 80 0 0 1 155 39"
            fill="none"
            stroke="#4ADE80"
            strokeWidth="10"
            strokeLinecap="round"
            opacity="0.85"
          />
          <path
            d="M 160 44 A 80 80 0 0 1 180 98"
            fill="none"
            stroke="#16A34A"
            strokeWidth="10"
            strokeLinecap="round"
            opacity="0.95"
          />

          {/* Subtle Scale Labels */}
          <text
            x="16"
            y="110"
            fontSize="9"
            fontFamily="IBM Plex Mono, monospace"
            fill="currentColor"
            className="text-red-600 dark:text-red-400"
            textAnchor="start"
          >
            Sell
          </text>
          <text
            x="100"
            y="10"
            fontSize="9"
            fontFamily="IBM Plex Mono, monospace"
            fill="currentColor"
            className="text-slate-400 dark:text-slate-500"
            textAnchor="middle"
          >
            Hold
          </text>
          <text
            x="184"
            y="110"
            fontSize="9"
            fontFamily="IBM Plex Mono, monospace"
            fill="currentColor"
            className="text-emerald-600 dark:text-emerald-400"
            textAnchor="end"
          >
            Buy
          </text>

          {/* Animated Needle */}
          <g
            style={{
              transform: `rotate(${angleDeg}deg)`,
              transformOrigin: '100px 98px',
              transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <line
              x1="100"
              y1="98"
              x2="100"
              y2="34"
              stroke={needleColor}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx="100" cy="98" r="5" fill={needleColor} />
            <circle cx="100" cy="98" r="2" fill="#FFFFFF" />
          </g>
        </svg>
      </div>

      {/* Verdict Label & Numeric Score */}
      <div className="mt-1 flex flex-col items-center">
        <div className={`inline-flex items-center gap-1.5 text-lg font-bold font-display ${verdictColorClass}`}>
          {isBuy ? (
            <TrendingUp className="h-4 w-4" aria-hidden="true" />
          ) : isSell ? (
            <TrendingDown className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Activity className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{action}</span>
        </div>
        <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          <span>
            Score {score > 0 ? '+' : ''}
            {score}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-emerald-600 dark:text-emerald-400">{buyCount} Buy</span>
          <span>{neutralCount} Neutral</span>
          <span className="text-red-600 dark:text-red-400">{sellCount} Sell</span>
        </div>
      </div>
    </div>
  );
};
