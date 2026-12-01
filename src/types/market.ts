export type AssetClass = 'equity' | 'index' | 'commodity' | 'crypto';
export type MarketRegion = 'ALL' | 'US' | 'IN';
export type InstrumentMarket = 'US' | 'IN' | 'GLOBAL';

export interface CatalogInstrument {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  assetClass: AssetClass;
  market: InstrumentMarket;
  basePrice: number;
  marketCap: number | null;
  peRatio: number | null;
  avgVolume: number;
  volatility: number;
  currency: string;
}

export interface StockQuote {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  assetClass: AssetClass;
  market: InstrumentMarket;
  currency: string;
  price: number;
  previousClose: number;
  open: number;
  dayHigh: number;
  dayLow: number;
  change: number;
  changePercent: number;
  volume: number;
  avgVolume: number;
  marketCap: number | null;
  peRatio: number | null;
  week52High: number;
  week52Low: number;
  bid: number;
  ask: number;
  sparkline: number[];
  updatedAt: number;
  dataSource: 'live' | 'simulated';
  marketOpen?: boolean;
}

export interface OHLCVBar {
  time: number; // Unix timestamp in seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type TimeframeKey =
  | '5m'
  | '10m'
  | '15m'
  | '1h'
  | '1D'
  | '5D'
  | '1M'
  | '3M'
  | '6M'
  | '1Y'
  | '5Y';

export type ChartType = 'candlestick' | 'bar' | 'line';

export interface IndicatorConfig {
  sma20: boolean;
  sma50: boolean;
  ema12: boolean;
  ema26: boolean;
  bollinger: boolean;
  supertrend: boolean;
  volume: boolean;
  rsi: boolean;
  macd: boolean;
  signals: boolean;
  sma20Period: number;
  sma50Period: number;
  rsiPeriod: number;
  bbPeriod: number;
  bbStdDev: number;
}

export type SignalAction = 'Strong Buy' | 'Buy' | 'Hold' | 'Sell' | 'Strong Sell';
export type SignalOutcome = 'active' | 'target1_hit' | 'target2_hit' | 'sl_hit';
export type SignalAnchorType = 'session_open' | 'signal_trigger' | 'latest_close';

export interface VerifiedSignalRecord {
  time: number; // Unix timestamp in seconds when signal triggered
  type: 'BUY' | 'SELL';
  reason: string;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  outcome: SignalOutcome;
  outcomeTime: number | null;
  pnlPercent: number;
}

export interface RecordedSignalEntry {
  id: string;
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  timeframe: TimeframeKey;
  action: SignalAction;
  score: number;
  entryPrice: number;
  stopLoss: number;
  target1: number;
  target2: number;
  signalTime: number; // Unix seconds of the candle that generated this signal
  recordedAt: number; // Unix ms when recorded into the journal
  sessionDate: string; // YYYY-MM-DD
  anchorType: SignalAnchorType;
  source: 'auto_open' | 'manual';
  summaryReason: string;
  // Frozen outcome if already resolved at or after recording
  outcome: SignalOutcome;
  outcomeTime: number | null;
  highestSeen: number;
  lowestSeen: number;
}

export interface BatchSignalItem {
  symbol: string;
  timeframe: TimeframeKey;
  action: SignalAction;
  score: number;
  buyCount: number;
  neutralCount: number;
  sellCount: number;
  entryPrice: number;
  currentPrice: number;
  stopLoss: number | null;
  target1: number | null;
  target2: number | null;
  riskReward: string | null;
  supportLevel: number | null;
  resistanceLevel: number | null;
  rsiValue: number | null;
  supertrendState: 'Bullish' | 'Bearish' | 'Neutral';
  macdState: 'Bullish' | 'Bearish' | 'Neutral';
  summaryReason: string;
  signalTime: number; // Unix seconds of the locked anchor candle
  signalAnchorType: SignalAnchorType;
  outcome: SignalOutcome;
  outcomeTime: number | null;
  pnlPercent: number;
  recentWinRate: number | null;
  recentTotalCalls: number;
  dataSource: 'live' | 'simulated';
}

export interface MultiTimeframeSignalItem {
  timeframe: TimeframeKey;
  label: string;
  action: SignalAction;
  score: number;
  buyCount: number;
  neutralCount: number;
  sellCount: number;
  rsiValue: number | null;
  supertrendState: 'Bullish' | 'Bearish' | 'Neutral';
}

export interface MultiTimeframeSignalResponse {
  symbol: string;
  consensusAction: SignalAction;
  consensusScore: number;
  timeframes: MultiTimeframeSignalItem[];
  updatedAt: number;
}

export type DrawingToolType =
  | 'cursor'
  | 'trendline'
  | 'hline'
  | 'fibonacci'
  | 'measure'
  | 'note';

export interface ChartPoint {
  time: number; // Unix timestamp in seconds
  price: number;
}

export interface ChartDrawing {
  id: string;
  symbol: string;
  type: Exclude<DrawingToolType, 'cursor'>;
  p1: ChartPoint;
  p2?: ChartPoint;
  color: string;
  label?: string;
  createdAt: number;
}

export type SentimentLabel = 'Bullish' | 'Neutral' | 'Bearish';

export interface NewsArticle {
  id: string;
  title: string;
  summary: string;
  source: string;
  url: string;
  publishedAt: string; // ISO string
  symbols: string[];
  sentimentScore: number; // -1.0 to +1.0
  sentimentLabel: SentimentLabel;
  confidence: number; // 0 to 1
  signals: string[];
  feedOrigin: 'live' | 'curated';
}

export interface SentimentSummary {
  scope: string; // 'Market' or specific symbol
  overallLabel: SentimentLabel;
  score: number; // -100 to +100
  bullishCount: number;
  neutralCount: number;
  bearishCount: number;
  totalArticles: number;
  bullishPercent: number;
  neutralPercent: number;
  bearishPercent: number;
  topBullishDrivers: string[];
  topBearishDrivers: string[];
  updatedAt: string;
}

export interface SymbolSentimentItem {
  symbol: string;
  name: string;
  score: number; // -100 to +100
  label: SentimentLabel;
  articleCount: number;
}

export interface NewsResponse {
  articles: NewsArticle[];
  summary: SentimentSummary;
  symbolSentiments: SymbolSentimentItem[];
  feedOrigin: 'live' | 'curated';
}

export interface OptionLeg {
  contractSymbol: string;
  ltp: number;
  change: number;
  changePercent: number;
  bid: number | null;
  ask: number | null;
  oi: number;
  oiChange: number;
  volume: number;
  iv: number | null; // Percentage, e.g. 14.5
  delta: number | null;
  inTheMoney: boolean;
}

export interface OptionChainRow {
  strike: number;
  isAtm: boolean;
  call: OptionLeg | null;
  put: OptionLeg | null;
}

export interface OptionChainSummary {
  totalCallOi: number;
  totalPutOi: number;
  totalCallVolume: number;
  totalPutVolume: number;
  pcr: number;
  pcrSignal: 'Bullish' | 'Neutral' | 'Bearish';
  maxPain: number | null;
  maxCallOiStrike: number | null;
  maxCallOi: number;
  maxPutOiStrike: number | null;
  maxPutOi: number;
  atmStrike: number;
  atmStraddle: number | null;
  expectedMovePct: number | null;
}

export interface OptionChainResponse {
  symbol: string;
  name: string;
  exchange: string;
  market: InstrumentMarket;
  currency: string;
  spotPrice: number;
  spotChange: number;
  spotChangePercent: number;
  lotSize: number;
  selectedExpiry: string;
  expiries: string[];
  rows: OptionChainRow[];
  summary: OptionChainSummary;
  dataSource: 'live';
  updatedAt: number;
}

export interface OptionDirectoryItem {
  symbol: string;
  label: string;
  name: string;
  category: 'index' | 'stock';
  market: 'IN' | 'US';
  exchange: string;
  sector: string;
}

export interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  sector: string;
  assetClass: AssetClass;
  market: InstrumentMarket;
}

export type ActiveTab = 'overview' | 'charts' | 'signals' | 'options' | 'news' | 'screener';
