import type {
  RecordedSignalEntry,
  SignalAction,
  SignalOutcome,
  StockQuote,
  TimeframeKey,
} from '../types/market.ts';

const LEDGER_STORAGE_KEY = 'meridian_recorded_signals_v1';
const MAX_LEDGER_ENTRIES = 120;

export function isDirectionalAction(action: SignalAction): boolean {
  return (
    action === 'Strong Buy' ||
    action === 'Buy' ||
    action === 'Sell' ||
    action === 'Strong Sell'
  );
}

export function isBuySignalAction(action: SignalAction): boolean {
  return action === 'Strong Buy' || action === 'Buy';
}

export function getLocalSessionDate(unixSeconds?: number): string {
  const d = unixSeconds ? new Date(unixSeconds * 1000) : new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatTimeframeShort(tf: TimeframeKey): string {
  if (tf === '6M' || tf === '3M' || tf === '1Y') return 'Day';
  return tf;
}

export function formatSignalTimestamp(unixSeconds: number, timeframe: TimeframeKey): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return '—';
  const date = new Date(unixSeconds * 1000);
  const isIntraday =
    timeframe === '5m' ||
    timeframe === '10m' ||
    timeframe === '15m' ||
    timeframe === '1h' ||
    timeframe === '1D' ||
    timeframe === '5D' ||
    timeframe === '1M';

  if (isIntraday) {
    return date.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

export function loadRecordedSignals(): RecordedSignalEntry[] {
  try {
    const raw = window.localStorage.getItem(LEDGER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as RecordedSignalEntry[];
  } catch {
    return [];
  }
}

export function saveRecordedSignals(entries: RecordedSignalEntry[]): void {
  try {
    window.localStorage.setItem(
      LEDGER_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_LEDGER_ENTRIES))
    );
  } catch {
    // ignore storage quota failures
  }
}

export function buildRecordKey(
  symbol: string,
  timeframe: TimeframeKey,
  signalTime: number
): string {
  return `${symbol}::${formatTimeframeShort(timeframe)}::${signalTime}`;
}

// Re-evaluate a frozen recorded call against the latest live quote without EVER mutating its entry/target/SL
export function evaluateRecordedEntryLive(
  entry: RecordedSignalEntry,
  quote: StockQuote | undefined
): {
  livePrice: number;
  outcome: SignalOutcome;
  pnlPercent: number;
  highestSeen: number;
  lowestSeen: number;
} {
  const livePrice = quote?.price ?? entry.entryPrice;
  const isBuy = isBuySignalAction(entry.action);

  // Track intraday extremes only if quote is from the same or newer session
  const highestSeen = Math.max(entry.highestSeen || entry.entryPrice, livePrice);
  const lowestSeen = Math.min(entry.lowestSeen || entry.entryPrice, livePrice);

  let outcome: SignalOutcome = entry.outcome;

  if (outcome !== 'sl_hit' && outcome !== 'target2_hit') {
    if (isBuy) {
      if (lowestSeen <= entry.stopLoss && outcome === 'active') {
        outcome = 'sl_hit';
      } else if (highestSeen >= entry.target2) {
        outcome = 'target2_hit';
      } else if (highestSeen >= entry.target1) {
        outcome = 'target1_hit';
      }
    } else {
      if (highestSeen >= entry.stopLoss && outcome === 'active') {
        outcome = 'sl_hit';
      } else if (lowestSeen <= entry.target2) {
        outcome = 'target2_hit';
      } else if (lowestSeen <= entry.target1) {
        outcome = 'target1_hit';
      }
    }
  }

  const refExit =
    outcome === 'target2_hit'
      ? entry.target2
      : outcome === 'sl_hit'
        ? entry.stopLoss
        : outcome === 'target1_hit'
          ? isBuy
            ? Math.max(entry.target1, livePrice)
            : Math.min(entry.target1, livePrice)
          : livePrice;

  const rawPct =
    entry.entryPrice > 0
      ? isBuy
        ? ((refExit - entry.entryPrice) / entry.entryPrice) * 100
        : ((entry.entryPrice - refExit) / entry.entryPrice) * 100
      : 0;

  return {
    livePrice,
    outcome,
    pnlPercent: Math.round(rawPct * 100) / 100,
    highestSeen,
    lowestSeen,
  };
}
