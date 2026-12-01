import type { TimeframeKey } from '../types/market.ts';

export function formatPrice(value: number, currency = 'USD'): string {
  if (!Number.isFinite(value)) return '—';
  const decimals = Math.abs(value) >= 1000 ? 2 : Math.abs(value) >= 1 ? 2 : 4;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const formatted = value.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  if (currency === 'USD') return `$${formatted}`;
  if (currency === 'GBP') return `£${formatted}`;
  if (currency === 'INR') return `₹${formatted}`;
  if (currency === 'JPY') return `¥${formatted}`;
  return formatted;
}

export function formatPlainNumber(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSignedDelta(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0.00';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatSignedPercent(value: number): string {
  if (!Number.isFinite(value)) return '0.00%';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatCompactNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value === 0) return '—';
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
  return value.toLocaleString('en-US');
}

export function formatMarketCap(value: number | null, currency = 'USD'): string {
  if (value === null || !Number.isFinite(value) || value === 0) return '—';
  if (currency === 'INR') {
    // 1 Crore = 1e7, 1 Lakh Crore = 1e12
    const crores = value / 1e7;
    if (crores >= 100000) {
      return `₹${(crores / 100000).toFixed(2)}L Cr`;
    }
    return `₹${Math.round(crores).toLocaleString('en-IN')} Cr`;
  }
  const prefix = currency === 'GBP' ? '£' : currency === 'JPY' ? '¥' : '$';
  return `${prefix}${formatCompactNumber(value)}`;
}

export function formatRelativeTime(isoString: string): string {
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatChartAxisTime(unixSeconds: number, timeframe: TimeframeKey): string {
  const date = new Date(unixSeconds * 1000);
  if (timeframe === '1D' || timeframe === '5m' || timeframe === '10m') {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  if (timeframe === '15m' || timeframe === '5D' || timeframe === '1h' || timeframe === '1M') {
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  if (timeframe === '5Y') {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      year: '2-digit',
    });
  }
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

export function formatFullTimestamp(unixSeconds: number, timeframe: TimeframeKey): string {
  const date = new Date(unixSeconds * 1000);
  if (
    timeframe === '5m' ||
    timeframe === '10m' ||
    timeframe === '15m' ||
    timeframe === '1h' ||
    timeframe === '1D' ||
    timeframe === '5D' ||
    timeframe === '1M'
  ) {
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function getDisplayTicker(symbol: string): string {
  if (symbol === '^GSPC') return 'S&P 500';
  if (symbol === '^IXIC') return 'NASDAQ';
  if (symbol === '^DJI') return 'DOW 30';
  if (symbol === '^VIX') return 'VIX';
  if (symbol === '^RUT') return 'RUSSELL 2000';
  if (symbol === '^FTSE') return 'FTSE 100';
  if (symbol === '^NSEI') return 'NIFTY 50';
  if (symbol === '^BSESN') return 'SENSEX';
  if (symbol === '^NSEBANK') return 'NIFTY BANK';
  if (symbol === '^CNXFIN' || symbol === 'FINNIFTY') return 'FINNIFTY';
  if (symbol === '^NSEMDCP50' || symbol === 'MIDCPNIFTY') return 'MIDCPNIFTY';
  if (symbol === 'BANKEX') return 'BANKEX';
  if (symbol === '^CNXIT') return 'NIFTY IT';
  if (symbol === '^INDIAVIX') return 'INDIA VIX';
  if (symbol === '^N225') return 'NIKKEI 225';
  if (symbol === 'GC=F') return 'GOLD';
  if (symbol === 'CL=F') return 'WTI CRUDE';
  if (symbol.endsWith('.NS') || symbol.endsWith('.BO')) {
    return symbol.slice(0, -3);
  }
  return symbol;
}
