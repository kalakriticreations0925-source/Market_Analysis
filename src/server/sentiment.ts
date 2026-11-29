import type { NewsArticle, SentimentLabel, SentimentSummary } from '../types/market.ts';

interface LexiconRule {
  phrase: string;
  weight: number;
}

// Financial domain multi-word phrases (weighted higher than single tokens)
const BULLISH_PHRASES: LexiconRule[] = [
  { phrase: 'beats expectations', weight: 2.2 },
  { phrase: 'beat expectations', weight: 2.2 },
  { phrase: 'beats estimates', weight: 2.2 },
  { phrase: 'tops estimates', weight: 2.0 },
  { phrase: 'exceeds expectations', weight: 2.1 },
  { phrase: 'raises guidance', weight: 2.4 },
  { phrase: 'raised guidance', weight: 2.4 },
  { phrase: 'raises outlook', weight: 2.2 },
  { phrase: 'strong demand', weight: 1.8 },
  { phrase: 'record revenue', weight: 2.3 },
  { phrase: 'record profit', weight: 2.3 },
  { phrase: 'record high', weight: 1.9 },
  { phrase: 'all-time high', weight: 1.9 },
  { phrase: 'margin expansion', weight: 1.9 },
  { phrase: 'price target raised', weight: 2.0 },
  { phrase: 'upgraded to buy', weight: 2.2 },
  { phrase: 'outperform rating', weight: 1.8 },
  { phrase: 'share buyback', weight: 1.5 },
  { phrase: 'dividend hike', weight: 1.6 },
  { phrase: 'rate cut', weight: 1.4 },
  { phrase: 'soft landing', weight: 1.5 },
  { phrase: 'accelerating growth', weight: 1.9 },
  { phrase: 'blowout earnings', weight: 2.5 },
  { phrase: 'robust growth', weight: 1.8 },
  { phrase: 'institutional buying', weight: 1.7 },
  { phrase: 'market rally', weight: 1.8 },
  { phrase: 'fii buying', weight: 1.7 },
  { phrase: 'dii inflows', weight: 1.5 },
  { phrase: 'rbi rate cut', weight: 1.6 },
  { phrase: 'nifty hits record', weight: 1.9 },
  { phrase: 'sensex rallies', weight: 1.8 },
  { phrase: 'order win', weight: 1.6 },
  { phrase: 'deal wins', weight: 1.7 },
  { phrase: 'profit jumps', weight: 2.0 },
];

const BEARISH_PHRASES: LexiconRule[] = [
  { phrase: 'misses expectations', weight: -2.2 },
  { phrase: 'missed expectations', weight: -2.2 },
  { phrase: 'misses estimates', weight: -2.2 },
  { phrase: 'falls short', weight: -1.9 },
  { phrase: 'cuts guidance', weight: -2.4 },
  { phrase: 'cut guidance', weight: -2.4 },
  { phrase: 'lowers outlook', weight: -2.2 },
  { phrase: 'weak demand', weight: -1.9 },
  { phrase: 'margin compression', weight: -1.9 },
  { phrase: 'margin pressure', weight: -1.7 },
  { phrase: 'downgraded to sell', weight: -2.3 },
  { phrase: 'price target cut', weight: -2.0 },
  { phrase: 'antitrust probe', weight: -1.8 },
  { phrase: 'regulatory crackdown', weight: -1.9 },
  { phrase: 'sec investigation', weight: -2.1 },
  { phrase: 'sebi probe', weight: -2.0 },
  { phrase: 'fii outflow', weight: -1.7 },
  { phrase: 'fii selling', weight: -1.6 },
  { phrase: 'rupee weakens', weight: -1.2 },
  { phrase: 'sensex plunges', weight: -1.9 },
  { phrase: 'recession fears', weight: -2.0 },
  { phrase: 'inflation surges', weight: -1.8 },
  { phrase: 'supply disruption', weight: -1.6 },
  { phrase: 'job cuts', weight: -1.5 },
  { phrase: 'mass layoffs', weight: -1.7 },
  { phrase: 'profit warning', weight: -2.4 },
  { phrase: 'credit downgrade', weight: -2.1 },
  { phrase: 'debt default', weight: -2.5 },
  { phrase: 'market selloff', weight: -2.0 },
  { phrase: 'sharp decline', weight: -1.8 },
  { phrase: 'slowing growth', weight: -1.7 },
];

// Single-word financial lexicon inspired by Loughran-McDonald sentiment dictionary
const SINGLE_TERM_WEIGHTS: Record<string, number> = {
  // Bullish terms
  surge: 1.4,
  surges: 1.4,
  surged: 1.4,
  rally: 1.3,
  rallies: 1.3,
  rallied: 1.3,
  soar: 1.5,
  soars: 1.5,
  soared: 1.5,
  jump: 1.1,
  jumps: 1.1,
  jumped: 1.1,
  gain: 0.9,
  gains: 0.9,
  gained: 0.9,
  bullish: 1.6,
  upgrade: 1.4,
  upgraded: 1.4,
  outperform: 1.3,
  outperforms: 1.3,
  beat: 1.1,
  beats: 1.1,
  breakout: 1.3,
  expansion: 1.0,
  growth: 0.8,
  profit: 0.8,
  profitable: 1.0,
  boom: 1.3,
  booming: 1.3,
  resilient: 1.0,
  optimism: 1.1,
  optimistic: 1.1,
  recovery: 1.0,
  rebound: 1.1,
  rebounds: 1.1,
  momentum: 0.9,
  strong: 0.9,
  stronger: 1.0,
  record: 0.8,
  accelerat: 1.0,
  upside: 1.2,
  dividend: 0.6,
  buyback: 0.9,
  approval: 1.1,
  approved: 1.1,
  milestone: 0.9,

  // Bearish terms
  plunge: -1.6,
  plunges: -1.6,
  plunged: -1.6,
  slump: -1.4,
  slumps: -1.4,
  slumped: -1.4,
  tumble: -1.4,
  tumbles: -1.4,
  tumbled: -1.4,
  drop: -1.0,
  drops: -1.0,
  dropped: -1.0,
  fall: -0.9,
  falls: -0.9,
  fell: -0.9,
  slide: -1.1,
  slides: -1.1,
  selloff: -1.5,
  bearish: -1.6,
  downgrade: -1.5,
  downgraded: -1.5,
  underperform: -1.3,
  miss: -1.1,
  misses: -1.1,
  missed: -1.1,
  loss: -1.1,
  losses: -1.2,
  deficit: -1.0,
  decline: -1.0,
  declines: -1.0,
  declined: -1.0,
  contraction: -1.3,
  recession: -1.5,
  lawsuit: -1.3,
  probe: -1.1,
  investigation: -1.2,
  tariff: -0.9,
  tariffs: -0.9,
  layoffs: -1.2,
  warning: -1.2,
  risk: -0.6,
  risks: -0.6,
  headwind: -1.1,
  headwinds: -1.1,
  weak: -1.0,
  weaker: -1.1,
  weakness: -1.1,
  slowdown: -1.2,
  cut: -0.7,
  cuts: -0.7,
  delay: -0.9,
  delayed: -0.9,
  recall: -1.3,
  volatile: -0.7,
  volatility: -0.6,
  downside: -1.2,
  concern: -0.8,
  concerns: -0.8,
  pressure: -0.7,
  fear: -1.0,
  fears: -1.0,
  inflation: -0.6,
  default: -1.6,
  bankruptcy: -2.0,
};

const NEGATION_WORDS = new Set([
  'not',
  'no',
  'never',
  'without',
  'fails',
  'failed',
  'unlikely',
  'barely',
  'hardly',
  'despite',
]);

const INTENSIFIERS: Record<string, number> = {
  sharply: 1.35,
  significantly: 1.3,
  substantially: 1.3,
  strongly: 1.25,
  heavily: 1.25,
  dramatically: 1.35,
  unexpectedly: 1.2,
  slightly: 0.65,
  modestly: 0.7,
  mildly: 0.65,
};

export interface SentimentAnalysisResult {
  score: number; // -1.0 to +1.0
  label: SentimentLabel;
  confidence: number; // 0.35 to 0.98
  signals: string[];
}

export function analyzeFinancialSentiment(
  title: string,
  summary = ''
): SentimentAnalysisResult {
  // Headlines carry stronger weight than body summaries in financial news
  const titleLower = title.toLowerCase();
  const bodyLower = summary.toLowerCase();

  let rawScore = 0;
  let signalCount = 0;
  const detectedSignals: Array<{ label: string; magnitude: number }> = [];

  // 1. Phrase matching (2x weight on headline, 1x on summary)
  for (const rule of [...BULLISH_PHRASES, ...BEARISH_PHRASES]) {
    if (titleLower.includes(rule.phrase)) {
      rawScore += rule.weight * 1.6;
      signalCount += 1.5;
      detectedSignals.push({ label: rule.phrase, magnitude: Math.abs(rule.weight) * 1.6 });
    } else if (bodyLower.includes(rule.phrase)) {
      rawScore += rule.weight;
      signalCount += 1;
      detectedSignals.push({ label: rule.phrase, magnitude: Math.abs(rule.weight) });
    }
  }

  // 2. Token-level scoring with negation & intensifier lookback
  const scoreTextTokens = (text: string, multiplier: number) => {
    const tokens = text
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const baseWeight = SINGLE_TERM_WEIGHTS[token];
      if (baseWeight === undefined) continue;

      let weight = baseWeight * multiplier;

      // Check previous 2 tokens for negation or intensifier
      const prev1 = i >= 1 ? tokens[i - 1] : '';
      const prev2 = i >= 2 ? tokens[i - 2] : '';

      if (NEGATION_WORDS.has(prev1) || NEGATION_WORDS.has(prev2)) {
        weight *= -0.75;
      }
      if (INTENSIFIERS[prev1]) {
        weight *= INTENSIFIERS[prev1];
      }

      rawScore += weight;
      signalCount += 0.8;

      if (!detectedSignals.some((s) => s.label.includes(token))) {
        detectedSignals.push({ label: token, magnitude: Math.abs(weight) });
      }
    }
  };

  scoreTextTokens(titleLower, 1.35);
  scoreTextTokens(bodyLower, 0.85);

  // Squash raw score into [-1.0, +1.0] smoothly via tanh
  const normalized = Math.tanh(rawScore / 3.4);
  const roundedScore = Math.round(normalized * 100) / 100;

  let label: SentimentLabel = 'Neutral';
  if (roundedScore >= 0.16) {
    label = 'Bullish';
  } else if (roundedScore <= -0.16) {
    label = 'Bearish';
  }

  const confidence = Math.min(
    0.96,
    Math.max(0.42, Math.round((0.45 + Math.min(signalCount, 6) * 0.08 + Math.abs(roundedScore) * 0.15) * 100) / 100)
  );

  const signals = detectedSignals
    .sort((a, b) => b.magnitude - a.magnitude)
    .slice(0, 4)
    .map((s) => s.label);

  return {
    score: roundedScore,
    label,
    confidence,
    signals,
  };
}

export function summarizeSentiment(
  articles: NewsArticle[],
  scope: string
): SentimentSummary {
  const total = articles.length;
  if (total === 0) {
    return {
      scope,
      overallLabel: 'Neutral',
      score: 0,
      bullishCount: 0,
      neutralCount: 0,
      bearishCount: 0,
      totalArticles: 0,
      bullishPercent: 0,
      neutralPercent: 0,
      bearishPercent: 0,
      topBullishDrivers: [],
      topBearishDrivers: [],
      updatedAt: new Date().toISOString(),
    };
  }

  let bullishCount = 0;
  let neutralCount = 0;
  let bearishCount = 0;
  let weightedSum = 0;
  let totalWeight = 0;

  const bullishSignalFreq = new Map<string, number>();
  const bearishSignalFreq = new Map<string, number>();

  for (let i = 0; i < articles.length; i++) {
    const article = articles[i];
    if (article.sentimentLabel === 'Bullish') bullishCount++;
    else if (article.sentimentLabel === 'Bearish') bearishCount++;
    else neutralCount++;

    // Recency weighting: more recent articles carry slightly higher weight
    const recencyWeight = Math.max(0.5, 1 - i * 0.025) * article.confidence;
    weightedSum += article.sentimentScore * recencyWeight;
    totalWeight += recencyWeight;

    for (const sig of article.signals) {
      if (article.sentimentScore > 0.1) {
        bullishSignalFreq.set(sig, (bullishSignalFreq.get(sig) ?? 0) + 1);
      } else if (article.sentimentScore < -0.1) {
        bearishSignalFreq.set(sig, (bearishSignalFreq.get(sig) ?? 0) + 1);
      }
    }
  }

  const avgScore = totalWeight > 0 ? weightedSum / totalWeight : 0;
  const scaledScore = Math.round(avgScore * 100);

  let overallLabel: SentimentLabel = 'Neutral';
  if (scaledScore >= 14) overallLabel = 'Bullish';
  else if (scaledScore <= -14) overallLabel = 'Bearish';

  const bullishPercent = Math.round((bullishCount / total) * 100);
  const bearishPercent = Math.round((bearishCount / total) * 100);
  const neutralPercent = Math.max(0, 100 - bullishPercent - bearishPercent);

  const topBullishDrivers = Array.from(bullishSignalFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([term]) => term);

  const topBearishDrivers = Array.from(bearishSignalFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([term]) => term);

  return {
    scope,
    overallLabel,
    score: scaledScore,
    bullishCount,
    neutralCount,
    bearishCount,
    totalArticles: total,
    bullishPercent,
    neutralPercent,
    bearishPercent,
    topBullishDrivers,
    topBearishDrivers,
    updatedAt: new Date().toISOString(),
  };
}
