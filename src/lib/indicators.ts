import type {
  IndicatorConfig,
  OHLCVBar,
  SignalAction,
  SignalAnchorType,
  SignalOutcome,
  VerifiedSignalRecord,
} from '../types/market.ts';

export interface BollingerResult {
  upper: Array<number | null>;
  middle: Array<number | null>;
  lower: Array<number | null>;
}

export interface MACDResult {
  macd: Array<number | null>;
  signal: Array<number | null>;
  histogram: Array<number | null>;
}

export interface SupertrendResult {
  line: Array<number | null>;
  direction: Array<1 | -1 | null>; // 1 = Bullish (Buy), -1 = Bearish (Sell)
}

export interface ComputedIndicators {
  sma20: Array<number | null>;
  sma50: Array<number | null>;
  ema12: Array<number | null>;
  ema26: Array<number | null>;
  bollinger: BollingerResult;
  supertrend: SupertrendResult;
  vwap: Array<number | null>;
  rsi: Array<number | null>;
  macd: MACDResult;
  atr: Array<number | null>;
}

export type { SignalAction };
export type FactorVote = 'Buy' | 'Neutral' | 'Sell';

export interface SignalFactor {
  name: string;
  value: string;
  vote: FactorVote;
  reason: string;
}

export interface ChartSignalMarker {
  index: number;
  time: number;
  price: number;
  type: 'BUY' | 'SELL';
  reason: string;
}

export interface TradeSignalAnalysis {
  action: SignalAction;
  score: number; // -100 to +100
  buyCount: number;
  neutralCount: number;
  sellCount: number;
  entryPrice: number; // Locked to signal origin / session-open candle
  currentPrice: number; // Live current close
  stopLoss: number | null;
  target1: number | null;
  target2: number | null;
  riskReward: string | null;
  atrValue: number | null;
  supportLevel: number | null;
  resistanceLevel: number | null;
  rsiValue: number | null;
  supertrendState: 'Bullish' | 'Bearish' | 'Neutral';
  macdState: 'Bullish' | 'Bearish' | 'Neutral';
  summaryReason: string;
  signalTime: number; // Unix seconds of locked anchor candle
  signalAnchorType: SignalAnchorType;
  outcome: SignalOutcome;
  outcomeTime: number | null;
  pnlPercent: number;
  recentWinRate: number | null;
  recentTotalCalls: number;
  signalHistory: VerifiedSignalRecord[];
  factors: SignalFactor[];
  markers: ChartSignalMarker[];
}

export interface TechnicalSummary {
  rsiValue: number | null;
  rsiState: 'Overbought' | 'Oversold' | 'Neutral';
  macdValue: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  macdState: 'Bullish' | 'Bearish' | 'Neutral';
  sma20Value: number | null;
  sma50Value: number | null;
  trendState: 'Uptrend' | 'Downtrend' | 'Consolidation';
  bbUpper: number | null;
  bbLower: number | null;
  bbPercentB: number | null;
}

export const DEFAULT_SIGNAL_CONFIG: IndicatorConfig = {
  sma20: true,
  sma50: true,
  ema12: false,
  ema26: false,
  bollinger: false,
  supertrend: true,
  volume: true,
  rsi: true,
  macd: false,
  signals: true,
  sma20Period: 20,
  sma50Period: 50,
  rsiPeriod: 14,
  bbPeriod: 20,
  bbStdDev: 2,
};

export function computeSMA(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;

  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) {
      sum -= values[i - period];
    }
    if (i >= period - 1) {
      result[i] = sum / period;
    }
  }
  return result;
}

export function computeEMA(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let ema = sum / period;
  result[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    result[i] = ema;
  }
  return result;
}

export function computeBollingerBands(
  values: number[],
  period = 20,
  stdDevMult = 2
): BollingerResult {
  const middle = computeSMA(values, period);
  const upper: Array<number | null> = new Array(values.length).fill(null);
  const lower: Array<number | null> = new Array(values.length).fill(null);

  for (let i = period - 1; i < values.length; i++) {
    const mean = middle[i];
    if (mean === null) continue;

    let sqDiffSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = values[j] - mean;
      sqDiffSum += diff * diff;
    }
    const stdDev = Math.sqrt(sqDiffSum / period);
    upper[i] = mean + stdDev * stdDevMult;
    lower[i] = mean - stdDev * stdDevMult;
  }

  return { upper, middle, lower };
}

export function computeRSI(values: number[], period = 14): Array<number | null> {
  const result: Array<number | null> = new Array(values.length).fill(null);
  if (values.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = values[i] - values[i - 1];
    if (delta >= 0) gainSum += delta;
    else lossSum += Math.abs(delta);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  // Wilder's smoothing
  for (let i = period + 1; i < values.length; i++) {
    const delta = values[i] - values[i - 1];
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    if (avgLoss === 0) {
      result[i] = 100;
    } else {
      const rs = avgGain / avgLoss;
      result[i] = 100 - 100 / (1 + rs);
    }
  }

  return result;
}

export function computeMACD(
  values: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): MACDResult {
  const emaFast = computeEMA(values, fastPeriod);
  const emaSlow = computeEMA(values, slowPeriod);
  const macd: Array<number | null> = new Array(values.length).fill(null);
  const signal: Array<number | null> = new Array(values.length).fill(null);
  const histogram: Array<number | null> = new Array(values.length).fill(null);

  const validMacdValues: number[] = [];
  const validIndices: number[] = [];

  for (let i = 0; i < values.length; i++) {
    const f = emaFast[i];
    const s = emaSlow[i];
    if (f !== null && s !== null) {
      const m = f - s;
      macd[i] = m;
      validMacdValues.push(m);
      validIndices.push(i);
    }
  }

  const signalValues = computeEMA(validMacdValues, signalPeriod);
  for (let j = 0; j < validIndices.length; j++) {
    const idx = validIndices[j];
    const sig = signalValues[j];
    if (sig !== null && macd[idx] !== null) {
      signal[idx] = sig;
      histogram[idx] = (macd[idx] as number) - sig;
    }
  }

  return { macd, signal, histogram };
}

export function computeATR(bars: OHLCVBar[], period = 14): Array<number | null> {
  const result: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length <= period) return result;

  const tr: number[] = new Array(bars.length).fill(0);
  tr[0] = bars[0].high - bars[0].low;
  for (let i = 1; i < bars.length; i++) {
    const highLow = bars[i].high - bars[i].low;
    const highPrevClose = Math.abs(bars[i].high - bars[i - 1].close);
    const lowPrevClose = Math.abs(bars[i].low - bars[i - 1].close);
    tr[i] = Math.max(highLow, highPrevClose, lowPrevClose);
  }

  let sum = 0;
  for (let i = 1; i <= period; i++) {
    sum += tr[i];
  }
  let atr = sum / period;
  result[period] = atr;

  for (let i = period + 1; i < bars.length; i++) {
    atr = (atr * (period - 1) + tr[i]) / period;
    result[i] = atr;
  }

  return result;
}

export function computeSupertrend(
  bars: OHLCVBar[],
  period = 10,
  multiplier = 3
): SupertrendResult {
  const line: Array<number | null> = new Array(bars.length).fill(null);
  const direction: Array<1 | -1 | null> = new Array(bars.length).fill(null);
  if (bars.length <= period + 1) return { line, direction };

  const atr = computeATR(bars, period);
  const finalUpper: Array<number | null> = new Array(bars.length).fill(null);
  const finalLower: Array<number | null> = new Array(bars.length).fill(null);

  for (let i = period; i < bars.length; i++) {
    const a = atr[i];
    if (a === null) continue;
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const basicUpper = hl2 + multiplier * a;
    const basicLower = hl2 - multiplier * a;

    const prevUpper = finalUpper[i - 1];
    const prevLower = finalLower[i - 1];
    const prevClose = bars[i - 1].close;

    if (prevUpper === null || prevLower === null) {
      finalUpper[i] = basicUpper;
      finalLower[i] = basicLower;
      const dir: 1 | -1 = bars[i].close >= hl2 ? 1 : -1;
      direction[i] = dir;
      line[i] = dir === 1 ? basicLower : basicUpper;
      continue;
    }

    finalUpper[i] =
      basicUpper < prevUpper || prevClose > prevUpper ? basicUpper : prevUpper;
    finalLower[i] =
      basicLower > prevLower || prevClose < prevLower ? basicLower : prevLower;

    const prevDir = direction[i - 1] ?? 1;
    let curDir: 1 | -1 = prevDir;

    if (prevDir === -1 && bars[i].close > (finalUpper[i] as number)) {
      curDir = 1;
    } else if (prevDir === 1 && bars[i].close < (finalLower[i] as number)) {
      curDir = -1;
    }

    direction[i] = curDir;
    line[i] = curDir === 1 ? finalLower[i] : finalUpper[i];
  }

  return { line, direction };
}

export function computeRollingVWAP(bars: OHLCVBar[], window = 20): Array<number | null> {
  const result: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length < 2) return result;

  for (let i = 0; i < bars.length; i++) {
    const start = Math.max(0, i - window + 1);
    let pvSum = 0;
    let volSum = 0;
    for (let j = start; j <= i; j++) {
      const typical = (bars[j].high + bars[j].low + bars[j].close) / 3;
      const vol = bars[j].volume > 0 ? bars[j].volume : 1;
      pvSum += typical * vol;
      volSum += vol;
    }
    if (volSum > 0) {
      result[i] = pvSum / volSum;
    }
  }
  return result;
}

export function computeAllIndicators(
  bars: OHLCVBar[],
  config: IndicatorConfig
): ComputedIndicators {
  const closes = bars.map((b) => b.close);
  return {
    sma20: computeSMA(closes, config.sma20Period),
    sma50: computeSMA(closes, config.sma50Period),
    ema12: computeEMA(closes, 12),
    ema26: computeEMA(closes, 26),
    bollinger: computeBollingerBands(closes, config.bbPeriod, config.bbStdDev),
    supertrend: computeSupertrend(bars, 10, 3),
    vwap: computeRollingVWAP(bars, 20),
    rsi: computeRSI(closes, config.rsiPeriod),
    macd: computeMACD(closes, 12, 26, 9),
    atr: computeATR(bars, 14),
  };
}

export function deriveTechnicalSummary(
  bars: OHLCVBar[],
  indicators: ComputedIndicators
): TechnicalSummary {
  const lastIdx = bars.length - 1;
  if (lastIdx < 0) {
    return {
      rsiValue: null,
      rsiState: 'Neutral',
      macdValue: null,
      macdSignal: null,
      macdHistogram: null,
      macdState: 'Neutral',
      sma20Value: null,
      sma50Value: null,
      trendState: 'Consolidation',
      bbUpper: null,
      bbLower: null,
      bbPercentB: null,
    };
  }

  const lastClose = bars[lastIdx].close;
  const rsiValue = indicators.rsi[lastIdx] ?? null;
  const rsiState =
    rsiValue !== null && rsiValue >= 70
      ? 'Overbought'
      : rsiValue !== null && rsiValue <= 30
        ? 'Oversold'
        : 'Neutral';

  const macdValue = indicators.macd.macd[lastIdx] ?? null;
  const macdSignal = indicators.macd.signal[lastIdx] ?? null;
  const macdHistogram = indicators.macd.histogram[lastIdx] ?? null;
  const macdState =
    macdHistogram !== null && macdHistogram > 0.02
      ? 'Bullish'
      : macdHistogram !== null && macdHistogram < -0.02
        ? 'Bearish'
        : 'Neutral';

  const sma20Value = indicators.sma20[lastIdx] ?? null;
  const sma50Value = indicators.sma50[lastIdx] ?? null;

  let trendState: 'Uptrend' | 'Downtrend' | 'Consolidation' = 'Consolidation';
  if (sma20Value !== null && sma50Value !== null) {
    if (lastClose > sma20Value && sma20Value > sma50Value) {
      trendState = 'Uptrend';
    } else if (lastClose < sma20Value && sma20Value < sma50Value) {
      trendState = 'Downtrend';
    }
  } else if (sma20Value !== null) {
    trendState = lastClose > sma20Value ? 'Uptrend' : 'Downtrend';
  }

  const bbUpper = indicators.bollinger.upper[lastIdx] ?? null;
  const bbLower = indicators.bollinger.lower[lastIdx] ?? null;
  const bbPercentB =
    bbUpper !== null && bbLower !== null && bbUpper > bbLower
      ? Math.round(((lastClose - bbLower) / (bbUpper - bbLower)) * 100)
      : null;

  return {
    rsiValue,
    rsiState,
    macdValue,
    macdSignal,
    macdHistogram,
    macdState,
    sma20Value,
    sma50Value,
    trendState,
    bbUpper,
    bbLower,
    bbPercentB,
  };
}

function roundLevel(value: number): number {
  if (value >= 1000) return Math.round(value * 10) / 10;
  if (value >= 1) return Math.round(value * 100) / 100;
  return Math.round(value * 10000) / 10000;
}

export function classifyScoreAction(score: number): SignalAction {
  if (score >= 48) return 'Strong Buy';
  if (score >= 16) return 'Buy';
  if (score <= -48) return 'Strong Sell';
  if (score <= -16) return 'Sell';
  return 'Hold';
}

function computeBarScore(
  idx: number,
  bars: OHLCVBar[],
  indicators: ComputedIndicators
): number {
  if (idx < 1 || idx >= bars.length) return 0;
  const close = bars[idx].close;
  let weightedPoints = 0;
  let maxWeight = 0;

  const stDir = indicators.supertrend.direction[idx];
  maxWeight += 2.2;
  if (stDir === 1) weightedPoints += 1.9;
  else if (stDir === -1) weightedPoints -= 1.9;

  const smaFast = indicators.sma20[idx];
  const smaSlow = indicators.sma50[idx];
  maxWeight += 1.8;
  if (smaFast !== null && smaSlow !== null) {
    if (close > smaFast && smaFast > smaSlow) weightedPoints += 1.8;
    else if (close < smaFast && smaFast < smaSlow) weightedPoints -= 1.8;
    else if (close > smaFast) weightedPoints += 0.8;
    else if (close < smaFast) weightedPoints -= 0.8;
  } else if (smaFast !== null) {
    weightedPoints += close > smaFast ? 1.1 : -1.1;
  }

  const ema12 = indicators.ema12[idx];
  const ema26 = indicators.ema26[idx];
  maxWeight += 1.6;
  if (ema12 !== null && ema26 !== null) {
    if (ema12 > ema26) weightedPoints += 1.3;
    else if (ema12 < ema26) weightedPoints -= 1.3;
  }

  const rsi = indicators.rsi[idx];
  maxWeight += 1.5;
  if (rsi !== null) {
    if (rsi <= 32) weightedPoints += 1.5;
    else if (rsi >= 70) weightedPoints -= 1.5;
    else if (rsi >= 53) weightedPoints += 0.9;
    else if (rsi <= 45) weightedPoints -= 0.9;
  }

  const macdHist = indicators.macd.histogram[idx];
  maxWeight += 1.6;
  if (macdHist !== null) {
    if (macdHist > 0) weightedPoints += 1.3;
    else if (macdHist < 0) weightedPoints -= 1.3;
  }

  const vwap = indicators.vwap[idx];
  maxWeight += 1.2;
  if (vwap !== null && vwap > 0) {
    const diffPct = ((close - vwap) / vwap) * 100;
    if (diffPct >= 0.25) weightedPoints += 1.2;
    else if (diffPct <= -0.25) weightedPoints -= 1.2;
  }

  const bbUp = indicators.bollinger.upper[idx];
  const bbMid = indicators.bollinger.middle[idx];
  const bbLo = indicators.bollinger.lower[idx];
  maxWeight += 1.0;
  if (bbUp !== null && bbLo !== null && bbMid !== null && bbUp > bbLo) {
    const pctB = ((close - bbLo) / (bbUp - bbLo)) * 100;
    if (pctB <= 18) weightedPoints += 1.0;
    else if (pctB >= 88) weightedPoints -= 1.0;
    else weightedPoints += close > bbMid ? 0.35 : -0.35;
  }

  return Math.max(-100, Math.min(100, Math.round((weightedPoints / Math.max(1, maxWeight)) * 100)));
}

function findSessionStartIdx(bars: OHLCVBar[], refIdx: number): number | null {
  if (bars.length < 4 || refIdx <= 0) return null;
  // Detect intraday cadence (< 12h median gap between recent bars)
  const sampleStart = Math.max(1, refIdx - 6);
  let totalGap = 0;
  let gapCount = 0;
  for (let i = sampleStart; i <= refIdx; i++) {
    const gap = bars[i].time - bars[i - 1].time;
    if (gap > 0 && gap < 12 * 3600) {
      totalGap += gap;
      gapCount += 1;
    }
  }
  if (gapCount === 0) return null; // Daily / weekly bars — not intraday

  const avgStep = totalGap / gapCount;
  const sessionBreakThreshold = Math.max(4 * 3600, avgStep * 8);

  for (let i = refIdx; i >= 1; i--) {
    const gap = bars[i].time - bars[i - 1].time;
    if (gap >= sessionBreakThreshold) {
      return i;
    }
  }
  return 0;
}

function evaluateTradeOutcome(
  direction: 'BUY' | 'SELL',
  entryPrice: number,
  stopLoss: number,
  target1: number,
  target2: number,
  bars: OHLCVBar[],
  startIdx: number,
  endIdx: number
): { outcome: SignalOutcome; outcomeTime: number | null; pnlPercent: number } {
  let outcome: SignalOutcome = 'active';
  let outcomeTime: number | null = null;

  for (let k = startIdx + 1; k <= endIdx; k++) {
    const bar = bars[k];
    if (direction === 'BUY') {
      if (bar.low <= stopLoss && outcome === 'active') {
        outcome = 'sl_hit';
        outcomeTime = bar.time;
        break;
      }
      if (bar.high >= target2) {
        outcome = 'target2_hit';
        outcomeTime = bar.time;
        break;
      }
      if (bar.high >= target1 && outcome === 'active') {
        outcome = 'target1_hit';
        outcomeTime = bar.time;
      }
    } else {
      if (bar.high >= stopLoss && outcome === 'active') {
        outcome = 'sl_hit';
        outcomeTime = bar.time;
        break;
      }
      if (bar.low <= target2) {
        outcome = 'target2_hit';
        outcomeTime = bar.time;
        break;
      }
      if (bar.low <= target1 && outcome === 'active') {
        outcome = 'target1_hit';
        outcomeTime = bar.time;
      }
    }
  }

  const liveClose = bars[endIdx]?.close ?? entryPrice;
  const refExit =
    outcome === 'target2_hit'
      ? target2
      : outcome === 'sl_hit'
        ? stopLoss
        : outcome === 'target1_hit'
          ? direction === 'BUY'
            ? Math.max(target1, liveClose)
            : Math.min(target1, liveClose)
          : liveClose;

  const rawPct =
    entryPrice > 0
      ? direction === 'BUY'
        ? ((refExit - entryPrice) / entryPrice) * 100
        : ((entryPrice - refExit) / entryPrice) * 100
      : 0;

  return {
    outcome,
    outcomeTime,
    pnlPercent: Math.round(rawPct * 100) / 100,
  };
}

export function computeBuySellSignal(
  bars: OHLCVBar[],
  indicators: ComputedIndicators,
  config: IndicatorConfig
): TradeSignalAnalysis {
  const lastIdx = bars.length - 1;
  if (lastIdx < 2) {
    const px = bars[lastIdx]?.close ?? 0;
    return {
      action: 'Hold',
      score: 0,
      buyCount: 0,
      neutralCount: 0,
      sellCount: 0,
      entryPrice: px,
      currentPrice: px,
      stopLoss: null,
      target1: null,
      target2: null,
      riskReward: null,
      atrValue: null,
      supportLevel: null,
      resistanceLevel: null,
      rsiValue: null,
      supertrendState: 'Neutral',
      macdState: 'Neutral',
      summaryReason: 'Awaiting sufficient candle bars for technical consensus.',
      signalTime: bars[lastIdx]?.time ?? Math.floor(Date.now() / 1000),
      signalAnchorType: 'latest_close',
      outcome: 'active',
      outcomeTime: null,
      pnlPercent: 0,
      recentWinRate: null,
      recentTotalCalls: 0,
      signalHistory: [],
      factors: [],
      markers: [],
    };
  }

  const lastBar = bars[lastIdx];
  const prevBar = bars[lastIdx - 1];
  const close = lastBar.close;

  const factors: SignalFactor[] = [];
  let weightedPoints = 0;
  let maxWeight = 0;

  // 1. Supertrend (10, 3) Trend Regime (Weight 2.2)
  const stLine = indicators.supertrend.line[lastIdx];
  const stDir = indicators.supertrend.direction[lastIdx];
  const prevStDir = indicators.supertrend.direction[lastIdx - 1];
  const supertrendState: 'Bullish' | 'Bearish' | 'Neutral' =
    stDir === 1 ? 'Bullish' : stDir === -1 ? 'Bearish' : 'Neutral';
  maxWeight += 2.2;
  if (stLine !== null && stDir !== null) {
    const freshFlip = prevStDir !== null && prevStDir !== stDir;
    if (stDir === 1) {
      weightedPoints += freshFlip ? 2.2 : 1.9;
      factors.push({
        name: 'Supertrend (10, 3)',
        value: `${roundLevel(stLine)}`,
        vote: 'Buy',
        reason: freshFlip
          ? 'Fresh bullish Supertrend breakout signal'
          : 'Price holding above bullish Supertrend support',
      });
    } else {
      weightedPoints -= freshFlip ? 2.2 : 1.9;
      factors.push({
        name: 'Supertrend (10, 3)',
        value: `${roundLevel(stLine)}`,
        vote: 'Sell',
        reason: freshFlip
          ? 'Fresh bearish Supertrend breakdown signal'
          : 'Price capped beneath bearish Supertrend resistance',
      });
    }
  } else {
    factors.push({
      name: 'Supertrend (10, 3)',
      value: '—',
      vote: 'Neutral',
      reason: 'Calculating ATR volatility bands',
    });
  }

  // 2. SMA Trend Alignment (Weight 1.8)
  const smaFast = indicators.sma20[lastIdx];
  const smaSlow = indicators.sma50[lastIdx];
  maxWeight += 1.8;
  if (smaFast !== null && smaSlow !== null) {
    if (close > smaFast && smaFast > smaSlow) {
      weightedPoints += 1.8;
      factors.push({
        name: `SMA ${config.sma20Period}/${config.sma50Period}`,
        value: `${roundLevel(smaFast)} > ${roundLevel(smaSlow)}`,
        vote: 'Buy',
        reason: 'Price above rising fast & slow moving averages',
      });
    } else if (close < smaFast && smaFast < smaSlow) {
      weightedPoints -= 1.8;
      factors.push({
        name: `SMA ${config.sma20Period}/${config.sma50Period}`,
        value: `${roundLevel(smaFast)} < ${roundLevel(smaSlow)}`,
        vote: 'Sell',
        reason: 'Price trading below bearish moving average stack',
      });
    } else if (close > smaFast) {
      weightedPoints += 0.8;
      factors.push({
        name: `SMA ${config.sma20Period}/${config.sma50Period}`,
        value: `Above SMA${config.sma20Period}`,
        vote: 'Buy',
        reason: 'Price reclaimed fast moving average',
      });
    } else if (close < smaFast) {
      weightedPoints -= 0.8;
      factors.push({
        name: `SMA ${config.sma20Period}/${config.sma50Period}`,
        value: `Below SMA${config.sma20Period}`,
        vote: 'Sell',
        reason: 'Price slipped under fast moving average',
      });
    } else {
      factors.push({
        name: `SMA ${config.sma20Period}/${config.sma50Period}`,
        value: 'Flat',
        vote: 'Neutral',
        reason: 'Consolidating near moving average equilibrium',
      });
    }
  } else if (smaFast !== null) {
    if (close > smaFast) {
      weightedPoints += 1.1;
      factors.push({
        name: `SMA ${config.sma20Period}`,
        value: `${roundLevel(smaFast)}`,
        vote: 'Buy',
        reason: 'Price trading above SMA baseline',
      });
    } else {
      weightedPoints -= 1.1;
      factors.push({
        name: `SMA ${config.sma20Period}`,
        value: `${roundLevel(smaFast)}`,
        vote: 'Sell',
        reason: 'Price trading below SMA baseline',
      });
    }
  } else {
    factors.push({
      name: `SMA ${config.sma20Period}/${config.sma50Period}`,
      value: '—',
      vote: 'Neutral',
      reason: 'Insufficient bars for moving average alignment',
    });
  }

  // 3. EMA 12 / 26 Crossover Momentum (Weight 1.6)
  const ema12 = indicators.ema12[lastIdx];
  const ema26 = indicators.ema26[lastIdx];
  const prevEma12 = indicators.ema12[lastIdx - 1];
  const prevEma26 = indicators.ema26[lastIdx - 1];
  maxWeight += 1.6;
  if (ema12 !== null && ema26 !== null) {
    const spreadPct = ((ema12 - ema26) / Math.max(ema26, 0.01)) * 100;
    const freshBullCross =
      prevEma12 !== null && prevEma26 !== null && prevEma12 <= prevEma26 && ema12 > ema26;
    const freshBearCross =
      prevEma12 !== null && prevEma26 !== null && prevEma12 >= prevEma26 && ema12 < ema26;

    if (ema12 > ema26) {
      weightedPoints += freshBullCross ? 1.6 : 1.3;
      factors.push({
        name: 'EMA 12 / 26',
        value: `+${spreadPct.toFixed(2)}%`,
        vote: 'Buy',
        reason: freshBullCross ? 'Fresh bullish EMA 12/26 crossover' : 'Bullish EMA momentum spread',
      });
    } else if (ema12 < ema26) {
      weightedPoints -= freshBearCross ? 1.6 : 1.3;
      factors.push({
        name: 'EMA 12 / 26',
        value: `${spreadPct.toFixed(2)}%`,
        vote: 'Sell',
        reason: freshBearCross ? 'Fresh bearish EMA 12/26 crossover' : 'Bearish EMA momentum spread',
      });
    } else {
      factors.push({
        name: 'EMA 12 / 26',
        value: '0.00%',
        vote: 'Neutral',
        reason: 'EMA lines converged',
      });
    }
  } else {
    factors.push({
      name: 'EMA 12 / 26',
      value: '—',
      vote: 'Neutral',
      reason: 'Calculating exponential crossover',
    });
  }

  // 4. RSI (14) Momentum & Extremes (Weight 1.5)
  const rsi = indicators.rsi[lastIdx] ?? null;
  maxWeight += 1.5;
  if (rsi !== null) {
    if (rsi <= 32) {
      weightedPoints += 1.5;
      factors.push({
        name: `RSI (${config.rsiPeriod})`,
        value: rsi.toFixed(1),
        vote: 'Buy',
        reason: 'Oversold zone — mean-reversion buy setup',
      });
    } else if (rsi >= 70) {
      weightedPoints -= 1.5;
      factors.push({
        name: `RSI (${config.rsiPeriod})`,
        value: rsi.toFixed(1),
        vote: 'Sell',
        reason: 'Overbought zone — pullback / profit-booking risk',
      });
    } else if (rsi >= 53 && rsi < 70) {
      weightedPoints += 0.9;
      factors.push({
        name: `RSI (${config.rsiPeriod})`,
        value: rsi.toFixed(1),
        vote: 'Buy',
        reason: 'Constructive bullish momentum regime',
      });
    } else if (rsi > 32 && rsi <= 45) {
      weightedPoints -= 0.9;
      factors.push({
        name: `RSI (${config.rsiPeriod})`,
        value: rsi.toFixed(1),
        vote: 'Sell',
        reason: 'Bearish momentum below midpoint',
      });
    } else {
      factors.push({
        name: `RSI (${config.rsiPeriod})`,
        value: rsi.toFixed(1),
        vote: 'Neutral',
        reason: 'Balanced momentum near 50 midline',
      });
    }
  } else {
    factors.push({
      name: `RSI (${config.rsiPeriod})`,
      value: '—',
      vote: 'Neutral',
      reason: 'Insufficient data for RSI',
    });
  }

  // 5. MACD (12, 26, 9) Histogram & Signal Line (Weight 1.6)
  const macdVal = indicators.macd.macd[lastIdx];
  const macdSig = indicators.macd.signal[lastIdx];
  const macdHist = indicators.macd.histogram[lastIdx];
  const prevHist = indicators.macd.histogram[lastIdx - 1];
  let macdState: 'Bullish' | 'Bearish' | 'Neutral' = 'Neutral';
  maxWeight += 1.6;
  if (macdVal !== null && macdSig !== null && macdHist !== null) {
    const expanding = prevHist !== null && Math.abs(macdHist) > Math.abs(prevHist);
    if (macdHist > 0) {
      macdState = 'Bullish';
      weightedPoints += expanding ? 1.6 : 1.0;
      factors.push({
        name: 'MACD (12,26,9)',
        value: `+${macdHist.toFixed(2)}`,
        vote: 'Buy',
        reason: expanding ? 'MACD above signal with rising histogram' : 'MACD holding above signal line',
      });
    } else if (macdHist < 0) {
      macdState = 'Bearish';
      weightedPoints -= expanding ? 1.6 : 1.0;
      factors.push({
        name: 'MACD (12,26,9)',
        value: macdHist.toFixed(2),
        vote: 'Sell',
        reason: expanding ? 'MACD below signal with widening bearish bar' : 'MACD trailing signal line',
      });
    } else {
      factors.push({
        name: 'MACD (12,26,9)',
        value: '0.00',
        vote: 'Neutral',
        reason: 'MACD flat at signal equilibrium',
      });
    }
  } else {
    factors.push({
      name: 'MACD (12,26,9)',
      value: '—',
      vote: 'Neutral',
      reason: 'Calculating MACD convergence',
    });
  }

  // 6. VWAP Institutional Price Flow (Weight 1.2)
  const vwap = indicators.vwap[lastIdx];
  maxWeight += 1.2;
  if (vwap !== null && vwap > 0) {
    const diffPct = ((close - vwap) / vwap) * 100;
    if (diffPct >= 0.25) {
      weightedPoints += 1.2;
      factors.push({
        name: 'VWAP (20)',
        value: `+${diffPct.toFixed(2)}%`,
        vote: 'Buy',
        reason: 'Price trading above volume-weighted average',
      });
    } else if (diffPct <= -0.25) {
      weightedPoints -= 1.2;
      factors.push({
        name: 'VWAP (20)',
        value: `${diffPct.toFixed(2)}%`,
        vote: 'Sell',
        reason: 'Price trading below volume-weighted average',
      });
    } else {
      factors.push({
        name: 'VWAP (20)',
        value: `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(2)}%`,
        vote: 'Neutral',
        reason: 'Price hovering near VWAP fair value',
      });
    }
  } else {
    factors.push({
      name: 'VWAP (20)',
      value: '—',
      vote: 'Neutral',
      reason: 'Computing volume-weighted average',
    });
  }

  // 7. Bollinger Bands (20, 2σ) Position (Weight 1.0)
  const bbUp = indicators.bollinger.upper[lastIdx];
  const bbMid = indicators.bollinger.middle[lastIdx];
  const bbLo = indicators.bollinger.lower[lastIdx];
  maxWeight += 1.0;
  if (bbUp !== null && bbLo !== null && bbMid !== null && bbUp > bbLo) {
    const pctB = Math.round(((close - bbLo) / (bbUp - bbLo)) * 100);
    if (pctB <= 18) {
      weightedPoints += 1.0;
      factors.push({
        name: 'Bollinger %B',
        value: `${pctB}%`,
        vote: 'Buy',
        reason: 'Testing lower volatility band support',
      });
    } else if (pctB >= 88) {
      weightedPoints -= 1.0;
      factors.push({
        name: 'Bollinger %B',
        value: `${pctB}%`,
        vote: 'Sell',
        reason: 'Extended near upper volatility band resistance',
      });
    } else if (close > bbMid) {
      weightedPoints += 0.35;
      factors.push({
        name: 'Bollinger %B',
        value: `${pctB}%`,
        vote: 'Neutral',
        reason: 'Trading smoothly inside upper half of channel',
      });
    } else {
      weightedPoints -= 0.35;
      factors.push({
        name: 'Bollinger %B',
        value: `${pctB}%`,
        vote: 'Neutral',
        reason: 'Trading inside lower half of channel',
      });
    }
  } else {
    factors.push({
      name: 'Bollinger %B',
      value: '—',
      vote: 'Neutral',
      reason: 'Insufficient bars for band width',
    });
  }

  // 8. Volume & Price Action Confirmation (Weight 1.0)
  maxWeight += 1.0;
  const volWindow = bars.slice(Math.max(0, lastIdx - 20), lastIdx);
  const avgVol =
    volWindow.length > 0
      ? volWindow.reduce((acc, b) => acc + b.volume, 0) / volWindow.length
      : 0;
  const volRatio = avgVol > 0 ? lastBar.volume / avgVol : 1;
  const barUp = close >= prevBar.close;

  if (avgVol > 0 && volRatio >= 1.15) {
    if (barUp) {
      weightedPoints += 1.0;
      factors.push({
        name: 'Volume Flow',
        value: `${volRatio.toFixed(1)}x Avg`,
        vote: 'Buy',
        reason: 'Accumulation backed by above-average volume',
      });
    } else {
      weightedPoints -= 1.0;
      factors.push({
        name: 'Volume Flow',
        value: `${volRatio.toFixed(1)}x Avg`,
        vote: 'Sell',
        reason: 'Distribution pressure on elevated volume',
      });
    }
  } else {
    factors.push({
      name: 'Volume Flow',
      value: avgVol > 0 ? `${volRatio.toFixed(1)}x Avg` : 'Index',
      vote: 'Neutral',
      reason: 'Normal participation; awaiting volume breakout',
    });
  }

  // Aggregate Score (-100 to +100) & Action
  const normalizedScore = Math.max(
    -100,
    Math.min(100, Math.round((weightedPoints / Math.max(1, maxWeight)) * 100))
  );
  const action = classifyScoreAction(normalizedScore);

  const buyCount = factors.filter((f) => f.vote === 'Buy').length;
  const sellCount = factors.filter((f) => f.vote === 'Sell').length;
  const neutralCount = factors.filter((f) => f.vote === 'Neutral').length;

  // Recent 20-bar Support & Resistance Pivot Levels
  const pivotWindow = bars.slice(Math.max(0, lastIdx - 20), lastIdx + 1);
  let swingLow = Number.POSITIVE_INFINITY;
  let swingHigh = Number.NEGATIVE_INFINITY;
  for (const b of pivotWindow) {
    if (b.low < swingLow) swingLow = b.low;
    if (b.high > swingHigh) swingHigh = b.high;
  }
  const supportLevel = Number.isFinite(swingLow) ? roundLevel(swingLow) : null;
  const resistanceLevel = Number.isFinite(swingHigh) ? roundLevel(swingHigh) : null;

  // Lock Entry, Stop-Loss & Targets to the Signal Trigger Candle or Session-Open Candle
  // so levels stay fixed instead of drifting on every live price tick.
  const isBuy = action === 'Strong Buy' || action === 'Buy';
  const isSell = action === 'Strong Sell' || action === 'Sell';
  const completedIdx = lastIdx >= 2 ? lastIdx - 1 : lastIdx;
  const sessionStartIdx = findSessionStartIdx(bars, completedIdx);

  let anchorIdx = completedIdx;
  let signalAnchorType: SignalAnchorType = 'latest_close';

  if (isBuy || isSell) {
    const targetDir: 'BUY' | 'SELL' = isBuy ? 'BUY' : 'SELL';
    const minSearchIdx =
      sessionStartIdx !== null ? sessionStartIdx : Math.max(1, completedIdx - 20);

    // Walk backward from the latest completed bar to find when this directional signal originated
    let originIdx = completedIdx;
    for (let j = completedIdx; j >= minSearchIdx; j--) {
      const barScore = computeBarScore(j, bars, indicators);
      const barAction = classifyScoreAction(barScore);
      const matchesDir =
        targetDir === 'BUY'
          ? barAction === 'Strong Buy' || barAction === 'Buy'
          : barAction === 'Strong Sell' || barAction === 'Sell';
      if (matchesDir) {
        originIdx = j;
      } else {
        break;
      }
    }

    anchorIdx = originIdx;
    signalAnchorType =
      sessionStartIdx !== null && originIdx === sessionStartIdx
        ? 'session_open'
        : 'signal_trigger';
  } else if (sessionStartIdx !== null) {
    anchorIdx = sessionStartIdx;
    signalAnchorType = 'session_open';
  }

  const anchorBar = bars[anchorIdx] ?? lastBar;
  const lockedEntry = roundLevel(anchorBar.close);
  const atrRaw = indicators.atr[anchorIdx] ?? indicators.atr[completedIdx] ?? lockedEntry * 0.015;
  const atr = Math.max(lockedEntry * 0.003, atrRaw);

  let stopLoss: number | null = null;
  let target1: number | null = null;
  let target2: number | null = null;
  let riskReward: string | null = null;
  let outcome: SignalOutcome = 'active';
  let outcomeTime: number | null = null;
  let pnlPercent = 0;

  if (isBuy) {
    const risk = atr * 1.5;
    stopLoss = roundLevel(Math.max(0.01, lockedEntry - risk));
    target1 = roundLevel(lockedEntry + atr * 2.1);
    target2 = roundLevel(lockedEntry + atr * 3.3);
    riskReward = '1 : 2.2';

    const evalRes = evaluateTradeOutcome(
      'BUY',
      lockedEntry,
      stopLoss,
      target1,
      target2,
      bars,
      anchorIdx,
      lastIdx
    );
    outcome = evalRes.outcome;
    outcomeTime = evalRes.outcomeTime;
    pnlPercent = evalRes.pnlPercent;
  } else if (isSell) {
    const risk = atr * 1.5;
    stopLoss = roundLevel(lockedEntry + risk);
    target1 = roundLevel(Math.max(0.01, lockedEntry - atr * 2.1));
    target2 = roundLevel(Math.max(0.01, lockedEntry - atr * 3.3));
    riskReward = '1 : 2.2';

    const evalRes = evaluateTradeOutcome(
      'SELL',
      lockedEntry,
      stopLoss,
      target1,
      target2,
      bars,
      anchorIdx,
      lastIdx
    );
    outcome = evalRes.outcome;
    outcomeTime = evalRes.outcomeTime;
    pnlPercent = evalRes.pnlPercent;
  }

  // Primary human-readable summary reason
  const matchingFactors = factors.filter((f) =>
    isBuy ? f.vote === 'Buy' : isSell ? f.vote === 'Sell' : true
  );
  const summaryReason =
    matchingFactors[0]?.reason ??
    'Mixed trend and momentum signals; wait for breakout confirmation.';

  // Historical Chart Buy/Sell Signal Markers (Supertrend Flip + EMA Cross + MACD/RSI Extremes)
  const markers: ChartSignalMarker[] = [];
  let lastMarkerIdx = -10;
  let lastMarkerType: 'BUY' | 'SELL' | null = null;

  for (let i = 2; i < bars.length; i++) {
    if (i - lastMarkerIdx < 5) continue;

    const dir = indicators.supertrend.direction[i];
    const pDir = indicators.supertrend.direction[i - 1];
    const stBullFlip = pDir === -1 && dir === 1;
    const stBearFlip = pDir === 1 && dir === -1;

    const e12 = indicators.ema12[i];
    const e26 = indicators.ema26[i];
    const pe12 = indicators.ema12[i - 1];
    const pe26 = indicators.ema26[i - 1];
    const r = indicators.rsi[i];
    const pr = indicators.rsi[i - 1];
    const h = indicators.macd.histogram[i];
    const ph = indicators.macd.histogram[i - 1];

    const emaBullCross =
      pe12 !== null && pe26 !== null && e12 !== null && e26 !== null && pe12 <= pe26 && e12 > e26;
    const emaBearCross =
      pe12 !== null && pe26 !== null && e12 !== null && e26 !== null && pe12 >= pe26 && e12 < e26;
    const macdBullTurn = ph !== null && h !== null && ph <= 0 && h > 0 && r !== null && r < 66;
    const macdBearTurn = ph !== null && h !== null && ph >= 0 && h < 0 && r !== null && r > 34;
    const rsiOversoldBounce = pr !== null && r !== null && pr < 31 && r >= 31;
    const rsiOverboughtReject = pr !== null && r !== null && pr > 71 && r <= 71;

    if (
      (stBullFlip || emaBullCross || rsiOversoldBounce || (macdBullTurn && lastMarkerType !== 'BUY')) &&
      lastMarkerType !== 'BUY'
    ) {
      markers.push({
        index: i,
        time: bars[i].time,
        price: bars[i].low,
        type: 'BUY',
        reason: stBullFlip
          ? 'Supertrend Bullish Breakout'
          : emaBullCross
            ? 'EMA 12/26 Bullish Cross'
            : rsiOversoldBounce
              ? 'RSI Oversold Reversal'
              : 'MACD Bullish Turn',
      });
      lastMarkerIdx = i;
      lastMarkerType = 'BUY';
    } else if (
      (stBearFlip || emaBearCross || rsiOverboughtReject || (macdBearTurn && lastMarkerType !== 'SELL')) &&
      lastMarkerType !== 'SELL'
    ) {
      markers.push({
        index: i,
        time: bars[i].time,
        price: bars[i].high,
        type: 'SELL',
        reason: stBearFlip
          ? 'Supertrend Bearish Breakdown'
          : emaBearCross
            ? 'EMA 12/26 Bearish Cross'
            : rsiOverboughtReject
              ? 'RSI Overbought Reversal'
              : 'MACD Bearish Turn',
      });
      lastMarkerIdx = i;
      lastMarkerType = 'SELL';
    }
  }

  // Grade recent historical signals on this timeframe so users can verify accuracy objectively
  const signalHistory: VerifiedSignalRecord[] = [];
  const recentMarkers = markers.slice(-10);
  for (let m = 0; m < recentMarkers.length; m++) {
    const mk = recentMarkers[m];
    const nextMk = recentMarkers[m + 1];
    const endEvalIdx = nextMk ? Math.min(lastIdx, nextMk.index) : lastIdx;
    const mkClose = roundLevel(bars[mk.index].close);
    const mkAtrRaw = indicators.atr[mk.index] ?? mkClose * 0.015;
    const mkAtr = Math.max(mkClose * 0.003, mkAtrRaw);

    const mkSl =
      mk.type === 'BUY'
        ? roundLevel(Math.max(0.01, mkClose - mkAtr * 1.5))
        : roundLevel(mkClose + mkAtr * 1.5);
    const mkT1 =
      mk.type === 'BUY'
        ? roundLevel(mkClose + mkAtr * 2.1)
        : roundLevel(Math.max(0.01, mkClose - mkAtr * 2.1));
    const mkT2 =
      mk.type === 'BUY'
        ? roundLevel(mkClose + mkAtr * 3.3)
        : roundLevel(Math.max(0.01, mkClose - mkAtr * 3.3));

    const graded = evaluateTradeOutcome(
      mk.type,
      mkClose,
      mkSl,
      mkT1,
      mkT2,
      bars,
      mk.index,
      endEvalIdx
    );

    signalHistory.push({
      time: mk.time,
      type: mk.type,
      reason: mk.reason,
      entryPrice: mkClose,
      stopLoss: mkSl,
      target1: mkT1,
      target2: mkT2,
      outcome: graded.outcome,
      outcomeTime: graded.outcomeTime,
      pnlPercent: graded.pnlPercent,
    });
  }

  const resolvedHistory = signalHistory.filter((h) => h.outcome !== 'active');
  const wonHistory = resolvedHistory.filter(
    (h) => h.outcome === 'target1_hit' || h.outcome === 'target2_hit'
  );
  const recentWinRate =
    resolvedHistory.length > 0
      ? Math.round((wonHistory.length / resolvedHistory.length) * 100)
      : null;

  return {
    action,
    score: normalizedScore,
    buyCount,
    neutralCount,
    sellCount,
    entryPrice: lockedEntry,
    currentPrice: roundLevel(close),
    stopLoss,
    target1,
    target2,
    riskReward,
    atrValue: roundLevel(atr),
    supportLevel,
    resistanceLevel,
    rsiValue: rsi !== null ? Math.round(rsi * 10) / 10 : null,
    supertrendState,
    macdState,
    summaryReason,
    signalTime: anchorBar.time,
    signalAnchorType,
    outcome,
    outcomeTime,
    pnlPercent,
    recentWinRate,
    recentTotalCalls: resolvedHistory.length,
    signalHistory: signalHistory.reverse(),
    factors,
    markers,
  };
}
