import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ChartDrawing,
  ChartPoint,
  ChartType,
  DrawingToolType,
  IndicatorConfig,
  OHLCVBar,
  TimeframeKey,
} from '../../types/market.ts';
import type { ChartSignalMarker, ComputedIndicators, SignalAction } from '../../lib/indicators.ts';
import {
  formatChartAxisTime,
  formatCompactNumber,
  formatFullTimestamp,
  formatPlainNumber,
} from '../../lib/format.ts';

export interface ChartTradePlan {
  action: SignalAction;
  entryPrice: number;
  target1: number | null;
  target2: number | null;
  stopLoss: number | null;
}

interface InteractiveChartProps {
  symbol: string;
  bars: OHLCVBar[];
  indicators: ComputedIndicators;
  chartType: ChartType;
  timeframe: TimeframeKey;
  indicatorConfig: IndicatorConfig;
  signalMarkers?: ChartSignalMarker[];
  tradePlan?: ChartTradePlan | null;
  activeTool: DrawingToolType;
  drawings: ChartDrawing[];
  onAddDrawing: (drawing: Omit<ChartDrawing, 'id' | 'createdAt'>) => void;
  onToolComplete?: () => void;
  isDark: boolean;
  height?: number;
  compact?: boolean;
  zoomTrigger?: { dir: 'in' | 'out' | 'reset'; seq: number };
}

const RIGHT_AXIS_WIDTH = 72;
const TIME_AXIS_HEIGHT = 26;
const TOP_PADDING = 34;
const PANE_GAP = 10;

const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

export const InteractiveChart: React.FC<InteractiveChartProps> = ({
  symbol,
  bars,
  indicators,
  chartType,
  timeframe,
  indicatorConfig,
  signalMarkers = [],
  tradePlan = null,
  activeTool,
  drawings,
  onAddDrawing,
  onToolComplete,
  isDark,
  height = 520,
  compact = false,
  zoomTrigger,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 900,
    height,
  });

  // Visible slice of bars [startIdx, endIdx]
  const [viewRange, setViewRange] = useState<{ start: number; end: number }>({
    start: 0,
    end: Math.max(1, bars.length - 1),
  });

  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [draftPoint, setDraftPoint] = useState<ChartPoint | null>(null);
  const [noteModal, setNoteModal] = useState<{
    point: ChartPoint;
    x: number;
    y: number;
    text: string;
  } | null>(null);

  const isPanningRef = useRef(false);
  const panStartXRef = useRef(0);
  const panStartYRef = useRef(0);
  const panStartRangeRef = useRef<{ start: number; end: number }>({ start: 0, end: 1 });
  const touchModeRef = useRef<'none' | 'pan' | 'pinch' | 'vertical'>('none');
  const pinchStartDistRef = useRef(0);
  const pinchStartRangeRef = useRef<{ start: number; end: number }>({ start: 0, end: 1 });
  const prevSymbolTfRef = useRef<string>('');

  // Reset visible window whenever symbol or timeframe changes
  useEffect(() => {
    const key = `${symbol}:${timeframe}`;
    if (bars.length > 0 && prevSymbolTfRef.current !== key) {
      prevSymbolTfRef.current = key;
      const defaultVisible = compact ? Math.min(bars.length, 65) : Math.min(bars.length, 95);
      setViewRange({
        start: Math.max(0, bars.length - defaultVisible),
        end: bars.length - 1,
      });
      setDraftPoint(null);
      setNoteModal(null);
    } else if (bars.length > 0 && viewRange.end >= bars.length) {
      setViewRange({
        start: Math.max(0, bars.length - 95),
        end: bars.length - 1,
      });
    }
  }, [symbol, timeframe, bars.length, compact, viewRange.end]);

  // Handle toolbar zoom/reset buttons
  useEffect(() => {
    if (!zoomTrigger || bars.length < 5) return;
    setViewRange((prev) => {
      const count = prev.end - prev.start + 1;
      if (zoomTrigger.dir === 'reset') {
        const defaultVisible = Math.min(bars.length, 95);
        return {
          start: Math.max(0, bars.length - defaultVisible),
          end: bars.length - 1,
        };
      }
      const factor = zoomTrigger.dir === 'in' ? 0.75 : 1.3;
      const nextCount = Math.max(15, Math.min(bars.length, Math.round(count * factor)));
      const nextEnd = Math.min(bars.length - 1, prev.end);
      const nextStart = Math.max(0, nextEnd - nextCount + 1);
      return { start: nextStart, end: nextEnd };
    });
  }, [zoomTrigger, bars.length]);

  // Cancel draft point if tool changes
  useEffect(() => {
    setDraftPoint(null);
    setNoteModal(null);
  }, [activeTool]);

  // Observe container width/height
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.floor(entry.contentRect.width));
        setSize({ width: w, height });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [height]);

  // Prevent browser pinch-zoom or horizontal swipe-back while actively panning/pinching on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onNativeTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length === 2 || touchModeRef.current === 'pan' || activeTool !== 'cursor') {
        ev.preventDefault();
      }
    };
    canvas.addEventListener('touchmove', onNativeTouchMove, { passive: false });
    return () => canvas.removeEventListener('touchmove', onNativeTouchMove);
  }, [activeTool]);

  // Compute pane geometry
  const layout = useMemo(() => {
    const plotWidth = Math.max(160, size.width - RIGHT_AXIS_WIDTH);
    const totalContentHeight = Math.max(180, size.height - TIME_AXIS_HEIGHT);
    const showRsi = !compact && indicatorConfig.rsi;
    const showMacd = !compact && indicatorConfig.macd;

    const oscCount = (showRsi ? 1 : 0) + (showMacd ? 1 : 0);
    const oscHeight = oscCount === 0 ? 0 : oscCount === 1 ? Math.round(totalContentHeight * 0.24) : Math.round(totalContentHeight * 0.2);
    const mainHeight = totalContentHeight - oscCount * (oscHeight + PANE_GAP);

    const mainTop = 0;
    const mainBottom = mainHeight;

    let cursorY = mainBottom;
    let rsiTop = 0;
    let rsiBottom = 0;
    if (showRsi) {
      rsiTop = cursorY + PANE_GAP;
      rsiBottom = rsiTop + oscHeight;
      cursorY = rsiBottom;
    }

    let macdTop = 0;
    let macdBottom = 0;
    if (showMacd) {
      macdTop = cursorY + PANE_GAP;
      macdBottom = macdTop + oscHeight;
    }

    return {
      plotWidth,
      totalContentHeight,
      mainTop,
      mainBottom,
      showRsi,
      rsiTop,
      rsiBottom,
      showMacd,
      macdTop,
      macdBottom,
    };
  }, [size.width, size.height, compact, indicatorConfig.rsi, indicatorConfig.macd]);

  // Compute visible slice min/max price
  const scaleMeta = useMemo(() => {
    const safeStart = Math.max(0, Math.min(viewRange.start, Math.max(0, bars.length - 1)));
    const safeEnd = Math.max(safeStart, Math.min(viewRange.end, Math.max(0, bars.length - 1)));
    const visibleCount = Math.max(1, safeEnd - safeStart + 1);

    let minPrice = Number.POSITIVE_INFINITY;
    let maxPrice = Number.NEGATIVE_INFINITY;
    let maxVol = 0;

    for (let i = safeStart; i <= safeEnd && i < bars.length; i++) {
      const b = bars[i];
      if (!b) continue;
      if (b.low < minPrice) minPrice = b.low;
      if (b.high > maxPrice) maxPrice = b.high;
      if (b.volume > maxVol) maxVol = b.volume;

      if (indicatorConfig.bollinger) {
        const up = indicators.bollinger.upper[i];
        const lo = indicators.bollinger.lower[i];
        if (up !== null && up > maxPrice) maxPrice = up;
        if (lo !== null && lo < minPrice) minPrice = lo;
      }
      if (indicatorConfig.sma20) {
        const v = indicators.sma20[i];
        if (v !== null) {
          if (v > maxPrice) maxPrice = v;
          if (v < minPrice) minPrice = v;
        }
      }
      if (indicatorConfig.sma50) {
        const v = indicators.sma50[i];
        if (v !== null) {
          if (v > maxPrice) maxPrice = v;
          if (v < minPrice) minPrice = v;
        }
      }
    }

    if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) {
      minPrice = 0;
      maxPrice = 100;
    }
    const rawRange = maxPrice - minPrice || Math.max(1, maxPrice * 0.02);
    const pad = rawRange * 0.08;
    const paddedMin = minPrice - pad;
    const paddedMax = maxPrice + pad;

    return {
      safeStart,
      safeEnd,
      visibleCount,
      minPrice: paddedMin,
      maxPrice: paddedMax,
      maxVol: maxVol || 1,
    };
  }, [bars, viewRange.start, viewRange.end, indicators, indicatorConfig.bollinger, indicatorConfig.sma20, indicatorConfig.sma50]);

  const indexToX = useCallback(
    (idx: number) => {
      const step = layout.plotWidth / scaleMeta.visibleCount;
      return (idx - scaleMeta.safeStart + 0.5) * step;
    },
    [layout.plotWidth, scaleMeta.visibleCount, scaleMeta.safeStart]
  );

  const xToIndex = useCallback(
    (x: number) => {
      const step = layout.plotWidth / scaleMeta.visibleCount;
      const raw = Math.floor(x / step) + scaleMeta.safeStart;
      return Math.max(0, Math.min(bars.length - 1, raw));
    },
    [layout.plotWidth, scaleMeta.visibleCount, scaleMeta.safeStart, bars.length]
  );

  const priceToY = useCallback(
    (price: number) => {
      const usableTop = layout.mainTop + TOP_PADDING;
      const usableBottom = layout.mainBottom - 14;
      const ratio = (price - scaleMeta.minPrice) / (scaleMeta.maxPrice - scaleMeta.minPrice || 1);
      return usableBottom - ratio * (usableBottom - usableTop);
    },
    [layout.mainTop, layout.mainBottom, scaleMeta.minPrice, scaleMeta.maxPrice]
  );

  const yToPrice = useCallback(
    (y: number) => {
      const usableTop = layout.mainTop + TOP_PADDING;
      const usableBottom = layout.mainBottom - 14;
      const ratio = (usableBottom - y) / (usableBottom - usableTop || 1);
      return scaleMeta.minPrice + ratio * (scaleMeta.maxPrice - scaleMeta.minPrice);
    },
    [layout.mainTop, layout.mainBottom, scaleMeta.minPrice, scaleMeta.maxPrice]
  );

  const timeToX = useCallback(
    (time: number): number | null => {
      if (bars.length === 0) return null;
      // Find closest bar index by timestamp
      let lo = 0;
      let hi = bars.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (bars[mid].time < time) lo = mid + 1;
        else hi = mid;
      }
      if (lo > 0 && Math.abs(bars[lo - 1].time - time) < Math.abs(bars[lo].time - time)) {
        lo = lo - 1;
      }
      return indexToX(lo);
    },
    [bars, indexToX]
  );

  const hoveredIndex = useMemo(() => {
    if (!hoverPos || bars.length === 0) return bars.length - 1;
    return xToIndex(hoverPos.x);
  }, [hoverPos, bars.length, xToIndex]);

  const activeBar = bars[hoveredIndex] ?? bars[bars.length - 1];

  // Primary High-DPI Canvas Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || bars.length === 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(size.width * dpr);
    canvas.height = Math.floor(size.height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Palette matching Tailwind light/dark institutional surfaces
    const colors = {
      bg: isDark ? '#0F172A' : '#FFFFFF',
      grid: isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(15, 23, 42, 0.06)',
      divider: isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.12)',
      axisText: isDark ? '#94A3B8' : '#64748B',
      crosshair: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(15, 23, 42, 0.32)',
      bull: '#16A34A',
      bear: '#DC2626',
      bullSoft: isDark ? 'rgba(22, 163, 74, 0.28)' : 'rgba(22, 163, 74, 0.22)',
      bearSoft: isDark ? 'rgba(220, 38, 38, 0.28)' : 'rgba(220, 38, 38, 0.22)',
      lineStroke: isDark ? '#3B82F6' : '#1D4ED8',
      sma20: '#2563EB',
      sma50: '#D97706',
      ema12: '#0D9488',
      ema26: '#7C3AED',
      bbStroke: isDark ? 'rgba(96, 165, 250, 0.65)' : 'rgba(37, 99, 235, 0.55)',
      bbFill: isDark ? 'rgba(59, 130, 246, 0.08)' : 'rgba(37, 99, 235, 0.06)',
      badgeBg: isDark ? '#1E293B' : '#0F172A',
      badgeText: '#F8FAFC',
    };

    // Clear canvas
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, size.width, size.height);

    const step = layout.plotWidth / scaleMeta.visibleCount;
    const candleWidth = Math.max(2, Math.min(18, step * 0.68));

    // --- 1. MAIN PANE GRIDLINES & PRICE AXIS ---
    ctx.font = '11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    const yTicks = compact ? 4 : 6;
    for (let i = 0; i <= yTicks; i++) {
      const price =
        scaleMeta.minPrice + ((scaleMeta.maxPrice - scaleMeta.minPrice) * i) / yTicks;
      const y = Math.round(priceToY(price)) + 0.5;
      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(layout.plotWidth, y);
      ctx.stroke();

      ctx.fillStyle = colors.axisText;
      ctx.fillText(formatPlainNumber(price, price >= 1000 ? 1 : 2), layout.plotWidth + 8, y);
    }

    // Vertical time gridlines + bottom time axis labels
    const desiredXTicks = Math.max(4, Math.min(8, Math.floor(layout.plotWidth / 120)));
    const xTickStride = Math.max(1, Math.floor(scaleMeta.visibleCount / desiredXTicks));

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const timeAxisY = size.height - TIME_AXIS_HEIGHT / 2;

    for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i += xTickStride) {
      const bar = bars[i];
      if (!bar) continue;
      const x = Math.round(indexToX(i)) + 0.5;
      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, layout.totalContentHeight);
      ctx.stroke();

      if (x > 28 && x < layout.plotWidth - 28) {
        ctx.fillStyle = colors.axisText;
        ctx.fillText(formatChartAxisTime(bar.time, timeframe), x, timeAxisY);
      }
    }

    // Clip to main price plot area
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, layout.mainTop, layout.plotWidth, layout.mainBottom - layout.mainTop);
    ctx.clip();

    // --- 2. VOLUME SUB-LAYER ---
    if (indicatorConfig.volume && scaleMeta.maxVol > 0) {
      const volMaxHeight = (layout.mainBottom - layout.mainTop) * 0.2;
      for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
        const b = bars[i];
        if (!b) continue;
        const x = indexToX(i);
        const h = (b.volume / scaleMeta.maxVol) * volMaxHeight;
        ctx.fillStyle = b.close >= b.open ? colors.bullSoft : colors.bearSoft;
        ctx.fillRect(x - candleWidth / 2, layout.mainBottom - h, candleWidth, h);
      }
    }

    // --- 3. BOLLINGER BANDS SHADING & LINES ---
    if (indicatorConfig.bollinger) {
      const upperPts: Array<{ x: number; y: number }> = [];
      const lowerPts: Array<{ x: number; y: number }> = [];

      for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
        const up = indicators.bollinger.upper[i];
        const lo = indicators.bollinger.lower[i];
        if (up !== null && lo !== null) {
          const x = indexToX(i);
          upperPts.push({ x, y: priceToY(up) });
          lowerPts.push({ x, y: priceToY(lo) });
        }
      }

      if (upperPts.length > 1) {
        ctx.fillStyle = colors.bbFill;
        ctx.beginPath();
        ctx.moveTo(upperPts[0].x, upperPts[0].y);
        for (let i = 1; i < upperPts.length; i++) {
          ctx.lineTo(upperPts[i].x, upperPts[i].y);
        }
        for (let i = lowerPts.length - 1; i >= 0; i--) {
          ctx.lineTo(lowerPts[i].x, lowerPts[i].y);
        }
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = colors.bbStroke;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        upperPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();

        ctx.beginPath();
        lowerPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // --- 4. PRIMARY PRICE SERIES (CANDLESTICK / OHLC BAR / LINE) ---
    if (chartType === 'line') {
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
        const b = bars[i];
        if (!b) continue;
        pts.push({ x: indexToX(i), y: priceToY(b.close) });
      }

      if (pts.length > 1) {
        const firstClose = bars[scaleMeta.safeStart]?.close ?? 0;
        const lastClose = bars[scaleMeta.safeEnd]?.close ?? 0;
        const lineColor = lastClose >= firstClose ? colors.bull : colors.bear;

        const grad = ctx.createLinearGradient(0, layout.mainTop + TOP_PADDING, 0, layout.mainBottom);
        grad.addColorStop(0, lastClose >= firstClose ? 'rgba(22, 163, 74, 0.18)' : 'rgba(220, 38, 38, 0.18)');
        grad.addColorStop(1, 'rgba(22, 163, 74, 0.0)');

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, layout.mainBottom);
        pts.forEach((p) => ctx.lineTo(p.x, p.y));
        ctx.lineTo(pts[pts.length - 1].x, layout.mainBottom);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      }
    } else if (chartType === 'bar') {
      const tickHalf = Math.max(2, Math.min(7, step * 0.36));
      ctx.lineWidth = step > 9 ? 1.6 : 1.2;

      for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
        const b = bars[i];
        if (!b) continue;
        const x = Math.round(indexToX(i)) + 0.5;
        const yOpen = priceToY(b.open);
        const yHigh = priceToY(b.high);
        const yLow = priceToY(b.low);
        const yClose = priceToY(b.close);

        ctx.strokeStyle = b.close >= b.open ? colors.bull : colors.bear;
        ctx.beginPath();
        // High-Low vertical stem
        ctx.moveTo(x, yHigh);
        ctx.lineTo(x, yLow);
        // Open left tick
        ctx.moveTo(x - tickHalf, yOpen);
        ctx.lineTo(x, yOpen);
        // Close right tick
        ctx.moveTo(x, yClose);
        ctx.lineTo(x + tickHalf, yClose);
        ctx.stroke();
      }
    } else {
      // Candlestick chart
      for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
        const b = bars[i];
        if (!b) continue;
        const x = Math.round(indexToX(i)) + 0.5;
        const yOpen = priceToY(b.open);
        const yHigh = priceToY(b.high);
        const yLow = priceToY(b.low);
        const yClose = priceToY(b.close);
        const isBull = b.close >= b.open;
        const col = isBull ? colors.bull : colors.bear;

        // Wick
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x, yHigh);
        ctx.lineTo(x, yLow);
        ctx.stroke();

        // Body
        const bodyTop = Math.min(yOpen, yClose);
        const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
        ctx.fillStyle = col;
        ctx.fillRect(x - candleWidth / 2, bodyTop, candleWidth, bodyHeight);
      }
    }

    // --- 5. MOVING AVERAGE OVERLAYS ---
    const drawOverlayLine = (series: Array<number | null>, color: string, lineWidth = 1.5) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      let started = false;
      for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
        const val = series[i];
        if (val === null) continue;
        const x = indexToX(i);
        const y = priceToY(val);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    };

    if (indicatorConfig.sma20) drawOverlayLine(indicators.sma20, colors.sma20, 1.5);
    if (indicatorConfig.sma50) drawOverlayLine(indicators.sma50, colors.sma50, 1.5);
    if (indicatorConfig.ema12) drawOverlayLine(indicators.ema12, colors.ema12, 1.3);
    if (indicatorConfig.ema26) drawOverlayLine(indicators.ema26, colors.ema26, 1.3);

    // --- 5A. SUPERTREND (10, 3) REGIME LINE ---
    if (indicatorConfig.supertrend) {
      ctx.lineWidth = 1.6;
      for (let i = Math.max(scaleMeta.safeStart + 1, 1); i <= scaleMeta.safeEnd; i++) {
        const curVal = indicators.supertrend.line[i];
        const prevVal = indicators.supertrend.line[i - 1];
        const curDir = indicators.supertrend.direction[i];
        const prevDir = indicators.supertrend.direction[i - 1];
        if (curVal === null || prevVal === null || curDir === null || curDir !== prevDir) continue;
        ctx.strokeStyle = curDir === 1 ? 'rgba(22, 163, 74, 0.85)' : 'rgba(220, 38, 38, 0.85)';
        ctx.beginPath();
        ctx.moveTo(indexToX(i - 1), priceToY(prevVal));
        ctx.lineTo(indexToX(i), priceToY(curVal));
        ctx.stroke();
      }
    }

    // --- 5B. TECHNICAL BUY / SELL SIGNAL MARKERS ---
    if (indicatorConfig.signals && signalMarkers.length > 0) {
      ctx.font = '600 9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (const m of signalMarkers) {
        if (m.index < scaleMeta.safeStart || m.index > scaleMeta.safeEnd) continue;
        const bar = bars[m.index];
        if (!bar) continue;

        const x = Math.round(indexToX(m.index)) + 0.5;
        const isBuy = m.type === 'BUY';
        const markerColor = isBuy ? colors.bull : colors.bear;

        if (isBuy) {
          const tipY = Math.min(layout.mainBottom - 20, priceToY(bar.low) + 7);
          // Upward triangle arrow
          ctx.fillStyle = markerColor;
          ctx.beginPath();
          ctx.moveTo(x, tipY);
          ctx.lineTo(x - 4.5, tipY + 6.5);
          ctx.lineTo(x + 4.5, tipY + 6.5);
          ctx.closePath();
          ctx.fill();

          // Compact BUY label below arrow
          const labelW = 28;
          const labelH = 13;
          ctx.fillStyle = markerColor;
          ctx.fillRect(x - labelW / 2, tipY + 8, labelW, labelH);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText('BUY', x, tipY + 14.5);
        } else {
          const tipY = Math.max(layout.mainTop + TOP_PADDING + 22, priceToY(bar.high) - 7);
          // Downward triangle arrow
          ctx.fillStyle = markerColor;
          ctx.beginPath();
          ctx.moveTo(x, tipY);
          ctx.lineTo(x - 4.5, tipY - 6.5);
          ctx.lineTo(x + 4.5, tipY - 6.5);
          ctx.closePath();
          ctx.fill();

          // Compact SELL label above arrow
          const labelW = 32;
          const labelH = 13;
          ctx.fillStyle = markerColor;
          ctx.fillRect(x - labelW / 2, tipY - 21, labelW, labelH);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText('SELL', x, tipY - 14.5);
        }
      }
    }

    // --- 5C. ACTIVE TARGET & STOP-LOSS TRADE LEVELS ---
    if (indicatorConfig.signals && tradePlan && !compact) {
      const levels: Array<{ price: number | null; label: string; color: string }> = [
        { price: tradePlan.target2, label: 'T2', color: 'rgba(22, 163, 74, 0.7)' },
        { price: tradePlan.target1, label: 'T1', color: 'rgba(22, 163, 74, 0.92)' },
        { price: tradePlan.stopLoss, label: 'SL', color: 'rgba(220, 38, 38, 0.92)' },
      ];
      const lineStartX = Math.max(0, layout.plotWidth * 0.58);

      for (const lvl of levels) {
        if (lvl.price === null) continue;
        if (lvl.price < scaleMeta.minPrice || lvl.price > scaleMeta.maxPrice) continue;
        const y = Math.round(priceToY(lvl.price)) + 0.5;
        ctx.save();
        ctx.strokeStyle = lvl.color;
        ctx.lineWidth = 1.1;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(lineStartX, y);
        ctx.lineTo(layout.plotWidth, y);
        ctx.stroke();
        ctx.setLineDash([]);

        const tag = `${lvl.label} ${formatPlainNumber(lvl.price, lvl.price >= 1000 ? 1 : 2)}`;
        ctx.font = '600 9.5px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(tag).width + 10;
        ctx.fillStyle = lvl.color;
        ctx.fillRect(layout.plotWidth - tw - 4, y - 8, tw, 16);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, layout.plotWidth - tw / 2 - 4, y);
        ctx.restore();
      }
    }

    // --- 6. USER DRAWINGS & ANNOTATIONS ---
    const renderDrawing = (
      type: ChartDrawing['type'],
      p1: ChartPoint,
      p2: ChartPoint | undefined,
      color: string,
      label?: string,
      isPreview = false
    ) => {
      const x1 = timeToX(p1.time);
      const y1 = priceToY(p1.price);
      if (x1 === null) return;

      ctx.save();
      if (isPreview) ctx.setLineDash([5, 4]);

      if (type === 'hline') {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, y1);
        ctx.lineTo(layout.plotWidth, y1);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.font = '10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(
          `${label ? `${label} · ` : ''}${formatPlainNumber(p1.price)}`,
          layout.plotWidth - 8,
          y1 - 8
        );
      } else if (type === 'trendline' && p2) {
        const x2 = timeToX(p2.time);
        const y2 = priceToY(p2.price);
        if (x2 !== null) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();

          // Anchor handles
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(x1, y1, 3.5, 0, Math.PI * 2);
          ctx.arc(x2, y2, 3.5, 0, Math.PI * 2);
          ctx.fill();

          const pct = p1.price > 0 ? ((p2.price - p1.price) / p1.price) * 100 : 0;
          const midX = (x1 + x2) / 2;
          const midY = (y1 + y2) / 2 - 10;
          ctx.font = '10px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = color;
          ctx.fillText(`${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%`, midX, midY);
        }
      } else if (type === 'fibonacci' && p2) {
        const x2 = timeToX(p2.time);
        if (x2 !== null) {
          const leftX = Math.min(x1, x2);
          const rightX = Math.max(x1, x2, leftX + 60);
          const diff = p2.price - p1.price;

          FIB_LEVELS.forEach((lvl, idx) => {
            const levelPrice = p2.price - diff * lvl;
            const y = priceToY(levelPrice);
            ctx.strokeStyle = idx === 3 ? '#D97706' : color;
            ctx.lineWidth = idx === 0 || idx === FIB_LEVELS.length - 1 ? 1.4 : 1;
            ctx.beginPath();
            ctx.moveTo(leftX, y);
            ctx.lineTo(rightX, y);
            ctx.stroke();

            if (idx > 0) {
              const prevPrice = p2.price - diff * FIB_LEVELS[idx - 1];
              const prevY = priceToY(prevPrice);
              ctx.fillStyle = idx % 2 === 0 ? 'rgba(37, 99, 235, 0.06)' : 'rgba(14, 165, 233, 0.04)';
              ctx.fillRect(leftX, Math.min(y, prevY), rightX - leftX, Math.abs(y - prevY));
            }

            ctx.font = '10px "IBM Plex Mono", monospace';
            ctx.textAlign = 'left';
            ctx.fillStyle = isDark ? '#CBD5E1' : '#334155';
            ctx.fillText(
              `${(lvl * 100).toFixed(1)}% (${formatPlainNumber(levelPrice)})`,
              leftX + 4,
              y - 6
            );
          });
        }
      } else if (type === 'measure' && p2) {
        const x2 = timeToX(p2.time);
        const y2 = priceToY(p2.price);
        if (x2 !== null) {
          const delta = p2.price - p1.price;
          const pct = p1.price > 0 ? (delta / p1.price) * 100 : 0;
          const isUp = delta >= 0;
          const boxColor = isUp ? '#16A34A' : '#DC2626';
          const fillCol = isUp ? 'rgba(22, 163, 74, 0.12)' : 'rgba(220, 38, 38, 0.12)';

          const rx = Math.min(x1, x2);
          const ry = Math.min(y1, y2);
          const rw = Math.abs(x2 - x1);
          const rh = Math.abs(y2 - y1);

          ctx.fillStyle = fillCol;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = boxColor;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(rx, ry, rw, rh);

          const text = `${delta >= 0 ? '+' : ''}${formatPlainNumber(delta)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
          ctx.font = '11px "IBM Plex Mono", monospace';
          const tw = ctx.measureText(text).width + 14;
          const lx = Math.max(4, Math.min(layout.plotWidth - tw - 4, rx + rw / 2 - tw / 2));
          const ly = Math.max(TOP_PADDING + 4, ry - 24);
          ctx.fillStyle = boxColor;
          ctx.fillRect(lx, ly, tw, 20);
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, lx + tw / 2, ly + 10);
        }
      } else if (type === 'note') {
        const text = label || 'Note';
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x1, y1, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = '500 11px "DM Sans", sans-serif';
        const tw = ctx.measureText(text).width + 14;
        const bx = Math.min(layout.plotWidth - tw - 6, x1 + 8);
        const by = Math.max(TOP_PADDING + 2, y1 - 24);
        ctx.fillStyle = isDark ? '#1E293B' : '#0F172A';
        ctx.fillRect(bx, by, tw, 21);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, tw, 21);
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, bx + 7, by + 10.5);
      }

      ctx.restore();
    };

    for (const d of drawings) {
      renderDrawing(d.type, d.p1, d.p2, d.color, d.label, false);
    }

    // Active preview while placing 2nd point of a 2-point drawing tool
    if (draftPoint && hoverPos && activeTool !== 'cursor' && activeTool !== 'hline' && activeTool !== 'note') {
      const hoverBarIdx = xToIndex(hoverPos.x);
      const previewPoint: ChartPoint = {
        time: bars[hoverBarIdx]?.time ?? draftPoint.time,
        price: yToPrice(hoverPos.y),
      };
      renderDrawing(activeTool, draftPoint, previewPoint, '#2563EB', undefined, true);
    }

    // Live Last Price horizontal dashed line
    const latestBar = bars[bars.length - 1];
    if (latestBar) {
      const ly = priceToY(latestBar.close);
      const isUp = latestBar.close >= latestBar.open;
      const lpColor = isUp ? colors.bull : colors.bear;
      ctx.strokeStyle = lpColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(layout.plotWidth, ly);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore(); // End main price pane clip

    // Live Last Price Y-axis badge
    if (latestBar) {
      const ly = Math.max(TOP_PADDING, Math.min(layout.mainBottom - 10, priceToY(latestBar.close)));
      const lpColor = latestBar.close >= latestBar.open ? colors.bull : colors.bear;
      ctx.fillStyle = lpColor;
      ctx.fillRect(layout.plotWidth + 1, ly - 10, RIGHT_AXIS_WIDTH - 2, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        formatPlainNumber(latestBar.close, latestBar.close >= 1000 ? 1 : 2),
        layout.plotWidth + 7,
        ly
      );
    }

    // --- 7. RSI OSCILLATOR PANE ---
    if (layout.showRsi) {
      const top = layout.rsiTop;
      const bottom = layout.rsiBottom;
      const rsiToY = (val: number) => bottom - 8 - (val / 100) * (bottom - top - 24);

      // Divider
      ctx.strokeStyle = colors.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, top - PANE_GAP / 2);
      ctx.lineTo(size.width, top - PANE_GAP / 2);
      ctx.stroke();

      // Overbought / Oversold shaded bands
      const y70 = rsiToY(70);
      const y30 = rsiToY(30);
      ctx.fillStyle = isDark ? 'rgba(220, 38, 38, 0.08)' : 'rgba(220, 38, 38, 0.05)';
      ctx.fillRect(0, top + 14, layout.plotWidth, Math.max(0, y70 - (top + 14)));
      ctx.fillStyle = isDark ? 'rgba(22, 163, 74, 0.08)' : 'rgba(22, 163, 74, 0.05)';
      ctx.fillRect(0, y30, layout.plotWidth, Math.max(0, bottom - 8 - y30));

      // Guide lines 70 / 50 / 30
      [70, 50, 30].forEach((lvl) => {
        const y = Math.round(rsiToY(lvl)) + 0.5;
        ctx.strokeStyle = colors.grid;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(layout.plotWidth, y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = colors.axisText;
        ctx.font = '10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(lvl), layout.plotWidth + 8, y);
      });

      // RSI Line
      ctx.strokeStyle = '#6366F1';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let started = false;
      for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
        const v = indicators.rsi[i];
        if (v === null) continue;
        const x = indexToX(i);
        const y = rsiToY(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      // Pane Legend
      const curRsi = indicators.rsi[hoveredIndex];
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = isDark ? '#CBD5E1' : '#334155';
      ctx.fillText(
        `RSI (${indicatorConfig.rsiPeriod})  ${curRsi !== null ? curRsi.toFixed(1) : '—'}`,
        10,
        top + 8
      );
    }

    // --- 8. MACD OSCILLATOR PANE ---
    if (layout.showMacd) {
      const top = layout.macdTop;
      const bottom = layout.macdBottom;

      ctx.strokeStyle = colors.divider;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, top - PANE_GAP / 2);
      ctx.lineTo(size.width, top - PANE_GAP / 2);
      ctx.stroke();

      let maxAbs = 0.1;
      for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
        const m = indicators.macd.macd[i];
        const s = indicators.macd.signal[i];
        const h = indicators.macd.histogram[i];
        if (m !== null) maxAbs = Math.max(maxAbs, Math.abs(m));
        if (s !== null) maxAbs = Math.max(maxAbs, Math.abs(s));
        if (h !== null) maxAbs = Math.max(maxAbs, Math.abs(h));
      }
      maxAbs *= 1.15;

      const macdToY = (v: number) => {
        const usableH = bottom - top - 24;
        const mid = top + 16 + usableH / 2;
        return mid - (v / maxAbs) * (usableH / 2);
      };

      const zeroY = Math.round(macdToY(0)) + 0.5;
      ctx.strokeStyle = colors.grid;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, zeroY);
      ctx.lineTo(layout.plotWidth, zeroY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = colors.axisText;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('0.00', layout.plotWidth + 8, zeroY);

      // Histogram bars
      for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
        const h = indicators.macd.histogram[i];
        if (h === null) continue;
        const x = indexToX(i);
        const yVal = macdToY(h);
        ctx.fillStyle = h >= 0 ? 'rgba(22, 163, 74, 0.55)' : 'rgba(220, 38, 38, 0.55)';
        ctx.fillRect(
          x - candleWidth / 2,
          Math.min(zeroY, yVal),
          candleWidth,
          Math.max(1, Math.abs(yVal - zeroY))
        );
      }

      // MACD & Signal lines
      const drawMacdSeries = (series: Array<number | null>, color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        let started = false;
        for (let i = scaleMeta.safeStart; i <= scaleMeta.safeEnd; i++) {
          const v = series[i];
          if (v === null) continue;
          const x = indexToX(i);
          const y = macdToY(v);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      };

      drawMacdSeries(indicators.macd.macd, '#2563EB');
      drawMacdSeries(indicators.macd.signal, '#D97706');

      const curM = indicators.macd.macd[hoveredIndex];
      const curS = indicators.macd.signal[hoveredIndex];
      const curH = indicators.macd.histogram[hoveredIndex];
      ctx.font = '500 11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = isDark ? '#CBD5E1' : '#334155';
      ctx.fillText(
        `MACD (12,26,9)  ${curM !== null ? curM.toFixed(2) : '—'} / Sig ${curS !== null ? curS.toFixed(2) : '—'} / Hist ${curH !== null ? curH.toFixed(2) : '—'}`,
        10,
        top + 8
      );
    }

    // --- 9. RIGHT & BOTTOM AXIS BORDERS ---
    ctx.strokeStyle = colors.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(layout.plotWidth + 0.5, 0);
    ctx.lineTo(layout.plotWidth + 0.5, layout.totalContentHeight);
    ctx.moveTo(0, layout.totalContentHeight + 0.5);
    ctx.lineTo(size.width, layout.totalContentHeight + 0.5);
    ctx.stroke();

    // --- 10. CROSSHAIR OVERLAY ---
    if (hoverPos && hoverPos.x >= 0 && hoverPos.x <= layout.plotWidth && hoverPos.y <= layout.totalContentHeight) {
      const snappedX = Math.round(indexToX(hoveredIndex)) + 0.5;
      const cy = Math.round(hoverPos.y) + 0.5;

      ctx.strokeStyle = colors.crosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(snappedX, 0);
      ctx.lineTo(snappedX, layout.totalContentHeight);
      ctx.moveTo(0, cy);
      ctx.lineTo(layout.plotWidth, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Crosshair Price Badge (when inside main price pane)
      if (hoverPos.y >= layout.mainTop && hoverPos.y <= layout.mainBottom) {
        const hoverPrice = yToPrice(hoverPos.y);
        ctx.fillStyle = colors.badgeBg;
        ctx.fillRect(layout.plotWidth + 1, cy - 10, RIGHT_AXIS_WIDTH - 2, 20);
        ctx.fillStyle = colors.badgeText;
        ctx.font = '500 11px "IBM Plex Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          formatPlainNumber(hoverPrice, hoverPrice >= 1000 ? 1 : 2),
          layout.plotWidth + 7,
          cy
        );
      }

      // Crosshair Time Badge
      const hb = bars[hoveredIndex];
      if (hb) {
        const timeStr = formatFullTimestamp(hb.time, timeframe);
        ctx.font = '500 10px "IBM Plex Mono", monospace';
        const tw = ctx.measureText(timeStr).width + 14;
        const tx = Math.max(2, Math.min(layout.plotWidth - tw - 2, snappedX - tw / 2));
        ctx.fillStyle = colors.badgeBg;
        ctx.fillRect(tx, layout.totalContentHeight + 3, tw, TIME_AXIS_HEIGHT - 5);
        ctx.fillStyle = colors.badgeText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(timeStr, tx + tw / 2, layout.totalContentHeight + TIME_AXIS_HEIGHT / 2 + 0.5);
      }
    }
  }, [
    bars,
    size,
    layout,
    scaleMeta,
    chartType,
    timeframe,
    indicatorConfig,
    indicators,
    signalMarkers,
    tradePlan,
    drawings,
    draftPoint,
    activeTool,
    hoverPos,
    hoveredIndex,
    isDark,
    compact,
    indexToX,
    priceToY,
    timeToX,
    xToIndex,
    yToPrice,
  ]);

  // Mouse & Touch Interactions (Pan, Pinch-Zoom, Crosshair, Drawing Placement)
  const getCoordsFromClient = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  };

  const getCanvasCoords = (e: React.MouseEvent<HTMLCanvasElement>) =>
    getCoordsFromClient(e.clientX, e.clientY);

  const placeDrawingOrStartPan = (pos: { x: number; y: number }, isTouch: boolean) => {
    if (bars.length === 0) return;
    if (pos.x > layout.plotWidth || pos.y > layout.mainBottom) return;

    const idx = xToIndex(pos.x);
    const bar = bars[idx];
    if (!bar) return;

    const clickedPoint: ChartPoint = {
      time: bar.time,
      price: yToPrice(pos.y),
    };

    if (activeTool === 'cursor') {
      isPanningRef.current = true;
      panStartXRef.current = pos.x;
      panStartYRef.current = pos.y;
      panStartRangeRef.current = { ...viewRange };
      if (isTouch) {
        setHoverPos(pos);
      }
      return;
    }

    if (activeTool === 'hline') {
      onAddDrawing({
        symbol,
        type: 'hline',
        p1: clickedPoint,
        color: '#2563EB',
        label: 'Level',
      });
      onToolComplete?.();
      return;
    }

    if (activeTool === 'note') {
      setNoteModal({
        point: clickedPoint,
        x: Math.min(Math.max(8, size.width - 236), Math.max(8, pos.x)),
        y: Math.min(layout.mainBottom - 84, Math.max(38, pos.y)),
        text: '',
      });
      return;
    }

    // Two-point tools: trendline, fibonacci, measure
    if (!draftPoint) {
      setDraftPoint(clickedPoint);
    } else {
      const palette: Record<string, string> = {
        trendline: '#2563EB',
        fibonacci: '#0284C7',
        measure: '#16A34A',
      };
      onAddDrawing({
        symbol,
        type: activeTool,
        p1: draftPoint,
        p2: clickedPoint,
        color: palette[activeTool] ?? '#2563EB',
      });
      setDraftPoint(null);
      onToolComplete?.();
    }
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    placeDrawingOrStartPan(getCanvasCoords(e), false);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pos = getCanvasCoords(e);
    setHoverPos(pos);

    if (isPanningRef.current && activeTool === 'cursor' && bars.length > 0) {
      const dx = pos.x - panStartXRef.current;
      const step = layout.plotWidth / Math.max(1, panStartRangeRef.current.end - panStartRangeRef.current.start + 1);
      const barShift = Math.round(-dx / Math.max(2, step));
      const count = panStartRangeRef.current.end - panStartRangeRef.current.start;
      let nextStart = panStartRangeRef.current.start + barShift;
      nextStart = Math.max(0, Math.min(bars.length - 1 - count, nextStart));
      setViewRange({
        start: nextStart,
        end: Math.min(bars.length - 1, nextStart + count),
      });
    }
  };

  const handleMouseUp = () => {
    isPanningRef.current = false;
  };

  const handleMouseLeave = () => {
    isPanningRef.current = false;
    setHoverPos(null);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (bars.length === 0) return;
    if (e.touches.length === 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      touchModeRef.current = 'pinch';
      pinchStartDistRef.current = Math.max(10, dist);
      pinchStartRangeRef.current = { ...viewRange };
      isPanningRef.current = false;
      return;
    }
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      const pos = getCoordsFromClient(touch.clientX, touch.clientY);
      touchModeRef.current = 'none';
      placeDrawingOrStartPan(pos, true);
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (bars.length === 0) return;

    // Two-finger pinch-to-zoom
    if (e.touches.length === 2 && bars.length >= 10) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const scale = pinchStartDistRef.current / Math.max(10, dist);
      const startCount = pinchStartRangeRef.current.end - pinchStartRangeRef.current.start + 1;
      const nextCount = Math.max(15, Math.min(bars.length, Math.round(startCount * scale)));
      const midX = (t1.clientX + t2.clientX) / 2;
      const midCoords = getCoordsFromClient(midX, (t1.clientY + t2.clientY) / 2);
      const focusRatio = Math.max(0, Math.min(1, midCoords.x / layout.plotWidth));
      const deltaCount = nextCount - startCount;
      let nextStart = Math.round(pinchStartRangeRef.current.start - deltaCount * focusRatio);
      let nextEnd = nextStart + nextCount - 1;
      if (nextEnd >= bars.length) {
        nextEnd = bars.length - 1;
        nextStart = Math.max(0, nextEnd - nextCount + 1);
      }
      if (nextStart < 0) {
        nextStart = 0;
        nextEnd = Math.min(bars.length - 1, nextCount - 1);
      }
      setViewRange({ start: nextStart, end: nextEnd });
      return;
    }

    // Single-finger horizontal pan / crosshair scrub
    if (e.touches.length === 1 && activeTool === 'cursor' && isPanningRef.current) {
      const touch = e.touches[0];
      const pos = getCoordsFromClient(touch.clientX, touch.clientY);
      const dx = pos.x - panStartXRef.current;
      const dy = pos.y - panStartYRef.current;

      if (touchModeRef.current === 'none' && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
        touchModeRef.current = Math.abs(dx) >= Math.abs(dy) ? 'pan' : 'vertical';
      }

      if (touchModeRef.current === 'vertical') {
        return;
      }

      setHoverPos(pos);

      if (touchModeRef.current === 'pan') {
        const step = layout.plotWidth / Math.max(1, panStartRangeRef.current.end - panStartRangeRef.current.start + 1);
        const barShift = Math.round(-dx / Math.max(2, step));
        const count = panStartRangeRef.current.end - panStartRangeRef.current.start;
        let nextStart = panStartRangeRef.current.start + barShift;
        nextStart = Math.max(0, Math.min(bars.length - 1 - count, nextStart));
        setViewRange({
          start: nextStart,
          end: Math.min(bars.length - 1, nextStart + count),
        });
      }
    }
  };

  const handleTouchEnd = () => {
    isPanningRef.current = false;
    touchModeRef.current = 'none';
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (bars.length < 10) return;
    e.preventDefault();
    const pos = getCanvasCoords(e);
    const focusRatio = Math.max(0, Math.min(1, pos.x / layout.plotWidth));

    setViewRange((prev) => {
      const curCount = prev.end - prev.start + 1;
      const zoomIn = e.deltaY < 0;
      const nextCount = Math.max(
        15,
        Math.min(bars.length, Math.round(curCount * (zoomIn ? 0.85 : 1.18)))
      );
      const deltaCount = nextCount - curCount;
      let nextStart = Math.round(prev.start - deltaCount * focusRatio);
      let nextEnd = nextStart + nextCount - 1;

      if (nextEnd >= bars.length) {
        nextEnd = bars.length - 1;
        nextStart = Math.max(0, nextEnd - nextCount + 1);
      }
      if (nextStart < 0) {
        nextStart = 0;
        nextEnd = Math.min(bars.length - 1, nextCount - 1);
      }
      return { start: nextStart, end: nextEnd };
    });
  };

  const submitNote = () => {
    if (!noteModal) return;
    const trimmed = noteModal.text.trim();
    if (trimmed) {
      onAddDrawing({
        symbol,
        type: 'note',
        p1: noteModal.point,
        color: '#2563EB',
        label: trimmed.slice(0, 48),
      });
    }
    setNoteModal(null);
    onToolComplete?.();
  };

  const cursorClass =
    activeTool === 'cursor'
      ? isPanningRef.current
        ? 'cursor-grabbing touch-pan-y'
        : 'cursor-crosshair touch-pan-y'
      : 'cursor-cell touch-none';

  return (
    <div
      ref={containerRef}
      className="relative w-full select-none overflow-hidden bg-white dark:bg-slate-900"
      style={{ height }}
    >
      {/* Top OHLCV & Indicator Live Readout Bar */}
      {activeBar && (
        <div className="pointer-events-none absolute top-1.5 left-2 sm:left-2.5 right-18 sm:right-20 z-10 flex flex-wrap items-center gap-x-2 sm:gap-x-3 gap-y-0.5 text-[10px] sm:text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            O {formatPlainNumber(activeBar.open)}
          </span>
          <span>H {formatPlainNumber(activeBar.high)}</span>
          <span>L {formatPlainNumber(activeBar.low)}</span>
          <span
            className={
              activeBar.close >= activeBar.open
                ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                : 'font-semibold text-red-600 dark:text-red-400'
            }
          >
            C {formatPlainNumber(activeBar.close)}
          </span>
          {activeBar.volume > 0 && (
            <span className="hidden sm:inline text-slate-500 dark:text-slate-400">
              Vol {formatCompactNumber(activeBar.volume)}
            </span>
          )}
          {indicatorConfig.sma20 && indicators.sma20[hoveredIndex] !== null && (
            <span className="hidden sm:inline text-blue-600 dark:text-blue-400">
              SMA{indicatorConfig.sma20Period} {formatPlainNumber(indicators.sma20[hoveredIndex]!)}
            </span>
          )}
          {indicatorConfig.sma50 && indicators.sma50[hoveredIndex] !== null && (
            <span className="hidden md:inline text-amber-600 dark:text-amber-400">
              SMA{indicatorConfig.sma50Period} {formatPlainNumber(indicators.sma50[hoveredIndex]!)}
            </span>
          )}
          {indicatorConfig.ema12 && indicators.ema12[hoveredIndex] !== null && (
            <span className="hidden md:inline text-teal-600 dark:text-teal-400">
              EMA12 {formatPlainNumber(indicators.ema12[hoveredIndex]!)}
            </span>
          )}
          {indicatorConfig.bollinger && indicators.bollinger.upper[hoveredIndex] !== null && (
            <span className="hidden md:inline text-blue-500 dark:text-blue-300">
              BB {formatPlainNumber(indicators.bollinger.upper[hoveredIndex]!)} /{' '}
              {formatPlainNumber(indicators.bollinger.lower[hoveredIndex]!)}
            </span>
          )}
          {indicatorConfig.supertrend && indicators.supertrend.line[hoveredIndex] !== null && (
            <span
              className={
                indicators.supertrend.direction[hoveredIndex] === 1
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }
            >
              ST {formatPlainNumber(indicators.supertrend.line[hoveredIndex]!)}
            </span>
          )}
          {indicatorConfig.signals &&
            signalMarkers
              .filter((m) => m.index === hoveredIndex)
              .map((m) => (
                <span
                  key={`${m.index}-${m.type}`}
                  className={
                    m.type === 'BUY'
                      ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                      : 'font-semibold text-red-600 dark:text-red-400'
                  }
                >
                  {m.type} · {m.reason}
                </span>
              ))}
        </div>
      )}

      {/* Active Drawing Tool Hint */}
      {activeTool !== 'cursor' && !noteModal && (
        <div className="pointer-events-none absolute top-1.5 right-18 sm:right-20 z-10 text-[10px] sm:text-[11px] font-medium text-blue-700 dark:text-blue-300 bg-blue-50/95 dark:bg-blue-950/90 px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800">
          {draftPoint
            ? 'Tap second point'
            : activeTool === 'hline'
              ? 'Tap chart to place level'
              : activeTool === 'note'
                ? 'Tap chart to pin note'
                : 'Tap start point on chart'}
        </div>
      )}

      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height }}
        className={`block ${cursorClass}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        onWheel={handleWheel}
      />

      {/* Inline Text Annotation Popover */}
      {noteModal && (
        <div
          style={{ left: noteModal.x, top: noteModal.y }}
          className="absolute z-20 w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 shadow-lg"
        >
          <div className="text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5">
            Pin Note at {formatPlainNumber(noteModal.point.price)}
          </div>
          <input
            type="text"
            autoFocus
            value={noteModal.text}
            onChange={(e) => setNoteModal({ ...noteModal, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitNote();
              if (e.key === 'Escape') setNoteModal(null);
            }}
            placeholder="e.g. Breakout resistance"
            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <div className="mt-2 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setNoteModal(null)}
              className="px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={submitNote}
              className="px-2.5 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded"
            >
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
