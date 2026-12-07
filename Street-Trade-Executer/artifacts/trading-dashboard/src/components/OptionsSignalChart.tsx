import React, { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatCryptoPrice } from "@/lib/utils";
import { BarChart2, Tv } from "lucide-react";

export interface OptionsChartBar {
  timeMs: number;
  timePkt: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  takerBuyPct: number;
  ema20: number;
  ema50: number;
  rsi14: number;
  signal: "UP" | "DOWN" | null;
  setupType: string;
  confidence: number;
}

interface OptionsSignalChartProps {
  symbol: string;
  series: OptionsChartBar[];
  livePrice: number;
  targetPrice: number;
  invalidationPrice: number;
  action: "UP" | "DOWN" | "WAIT";
  lean: "LEAN_UP" | "LEAN_DOWN" | "CHOP";
  marketType?: "FUTURES" | "SPOT";
  loading?: boolean;
}

let tvOptionsPromise: Promise<void> | null = null;

function TradingView15mEmbed({ symbol, marketType = "FUTURES" }: { symbol: string; marketType?: "FUTURES" | "SPOT" }) {
  const ref = useRef<HTMLDivElement>(null);
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const clean = s.endsWith("USDT") ? s : s.endsWith("USD") ? `${s}T` : `${s}USDT`;
  const tvSym = marketType === "SPOT" ? `BINANCE:${clean}` : `BINANCE:${clean}.P`;

  useEffect(() => {
    if (!tvOptionsPromise) {
      tvOptionsPromise = new Promise((resolve) => {
        const existing = document.getElementById("tradingview-widget-loading-script");
        if (existing) {
          resolve();
          return;
        }
        const script = document.createElement("script");
        script.id = "tradingview-widget-loading-script";
        script.src = "https://s3.tradingview.com/tv.js";
        script.type = "text/javascript";
        script.onload = () => resolve();
        document.head.appendChild(script);
      });
    }
    tvOptionsPromise.then(() => {
      if (ref.current && typeof (window as any).TradingView !== "undefined") {
        ref.current.innerHTML = "";
        const id = `tv_opt_15m_${clean}`;
        const el = document.createElement("div");
        el.id = id;
        el.style.height = "430px";
        el.style.width = "100%";
        ref.current.appendChild(el);
        new (window as any).TradingView.widget({
          autosize: true,
          symbol: tvSym,
          interval: "15",
          timezone: "Asia/Karachi",
          theme: "dark",
          style: "1",
          locale: "en",
          toolbar_bg: "#090d16",
          enable_publishing: false,
          hide_side_toolbar: false,
          allow_symbol_change: true,
          container_id: id,
        });
      }
    });
  }, [tvSym, clean]);

  return <div ref={ref} className="w-full h-[430px] bg-[#070a12] rounded border border-zinc-800 overflow-hidden" />;
}

export function OptionsSignalChart({
  symbol,
  series,
  livePrice,
  targetPrice,
  invalidationPrice,
  action,
  lean,
  marketType = "FUTURES",
  loading = false,
}: OptionsSignalChartProps) {
  const [chartTab, setChartTab] = useState<"ENGINE" | "TV">("ENGINE");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visibleBars = useMemo(() => (Array.isArray(series) ? series.slice(-68) : []), [series]);

  const { minP, maxP } = useMemo(() => {
    if (visibleBars.length === 0) return { minP: 0, maxP: 1 };
    let lo = Infinity;
    let hi = -Infinity;
    for (const b of visibleBars) {
      if (b.low < lo) lo = b.low;
      if (b.high > hi) hi = b.high;
      if (b.ema20 > 0) {
        if (b.ema20 < lo) lo = b.ema20;
        if (b.ema20 > hi) hi = b.ema20;
      }
      if (b.ema50 > 0) {
        if (b.ema50 < lo) lo = b.ema50;
        if (b.ema50 > hi) hi = b.ema50;
      }
    }
    for (const extra of [livePrice, targetPrice, invalidationPrice]) {
      if (extra > 0 && Number.isFinite(extra)) {
        if (extra < lo) lo = extra;
        if (extra > hi) hi = extra;
      }
    }
    const pad = Math.max((hi - lo) * 0.14, hi * 0.001);
    return { minP: lo - pad, maxP: hi + pad };
  }, [visibleBars, livePrice, targetPrice, invalidationPrice]);

  const W = 920;
  const H = 390;
  const PAD_L = 12;
  const PAD_R = 118;
  const PAD_T = 22;
  const PAD_B = 34;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const span = Math.max(1e-9, maxP - minP);
  const priceToY = (p: number) => PAD_T + ((maxP - p) / span) * plotH;

  const ema20Path = useMemo(() => {
    if (visibleBars.length < 2) return "";
    return visibleBars
      .map((b, idx) => {
        const x = PAD_L + ((idx + 0.5) / visibleBars.length) * plotW;
        const y = priceToY(b.ema20 || b.close);
        return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [visibleBars, minP, maxP]);

  const ema50Path = useMemo(() => {
    if (visibleBars.length < 2) return "";
    return visibleBars
      .map((b, idx) => {
        const x = PAD_L + ((idx + 0.5) / visibleBars.length) * plotW;
        const y = priceToY(b.ema50 || b.close);
        return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [visibleBars, minP, maxP]);

  const hovered = hoverIdx !== null && visibleBars[hoverIdx] ? visibleBars[hoverIdx]! : null;
  const latestBar = visibleBars.length > 0 ? visibleBars[visibleBars.length - 1]! : null;
  const isUpSide = action === "UP" || (action === "WAIT" && lean === "LEAN_UP");
  const isDnSide = action === "DOWN" || (action === "WAIT" && lean === "LEAN_DOWN");

  // Resolve right-gutter non-overlapping badges strictly centered at exact Y or nudged in badge-column only while horizontal line stays pinned to exact price Y!
  const sideTags = useMemo(() => {
    const raw: Array<{ id: string; label: string; price: number; exactY: number; color: string; bg: string }> = [];
    if (targetPrice > 0) {
      raw.push({
        id: "TARGET",
        label: `TGT ${formatCryptoPrice(targetPrice)}`,
        price: targetPrice,
        exactY: priceToY(targetPrice),
        color: "#34d399",
        bg: "#064e3b",
      });
    }
    if (livePrice > 0) {
      raw.push({
        id: "LIVE",
        label: `NOW ${formatCryptoPrice(livePrice)}`,
        price: livePrice,
        exactY: priceToY(livePrice),
        color: "#f8fafc",
        bg: "#1e293b",
      });
    }
    if (invalidationPrice > 0) {
      raw.push({
        id: "INVALID",
        label: `CUT ${formatCryptoPrice(invalidationPrice)}`,
        price: invalidationPrice,
        exactY: priceToY(invalidationPrice),
        color: "#fb7185",
        bg: "#881337",
      });
    }
    raw.sort((a, b) => a.exactY - b.exactY);
    const placed: Array<typeof raw[number] & { boxY: number }> = [];
    for (const item of raw) {
      let by = Math.max(PAD_T + 10, Math.min(H - PAD_B - 10, item.exactY));
      for (const prev of placed) {
        if (Math.abs(by - prev.boxY) < 20) by = prev.boxY + 20;
      }
      placed.push({ ...item, boxY: Math.min(H - PAD_B - 8, by) });
    }
    return placed;
  }, [targetPrice, livePrice, invalidationPrice, minP, maxP]);

  const yTicks = useMemo(() => {
    const ticks: number[] = [];
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      ticks.push(minP + ((maxP - minP) * i) / steps);
    }
    return ticks;
  }, [minP, maxP]);

  return (
    <div className="rounded-lg border border-zinc-800 bg-[#080c14] p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-bold text-sm text-white">{symbol} · 15m Options Chart</span>
          <Badge
            variant="outline"
            className={cn(
              "font-mono text-[10px]",
              action === "UP"
                ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                : action === "DOWN"
                ? "bg-rose-500/20 text-rose-300 border-rose-500/40"
                : isUpSide
                ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                : isDnSide
                ? "bg-orange-500/15 text-orange-300 border-orange-500/30"
                : "bg-zinc-800 text-zinc-400 border-zinc-700"
            )}
          >
            {action === "UP"
              ? "🟢 BUY UP (CALL)"
              : action === "DOWN"
              ? "🔴 BUY DOWN (PUT)"
              : "⏳ WAIT / WATCH"}
          </Badge>
          <span className="text-[11px] font-mono text-zinc-400 hidden sm:inline">
            <span className="text-sky-400">━ EMA20</span> · <span className="text-amber-400">┈ EMA50</span> ·{" "}
            <span className="text-emerald-400">▲ UP Signal</span> · <span className="text-rose-400">▼ DOWN Signal</span>
          </span>
        </div>

        <div className="flex items-center gap-1 bg-zinc-900 p-0.5 rounded border border-zinc-800">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setChartTab("ENGINE")}
            className={cn("h-6 px-2.5 text-[11px] font-mono", chartTab === "ENGINE" ? "bg-indigo-600 text-white" : "text-zinc-400")}
          >
            <BarChart2 className="w-3 h-3 mr-1" /> 15m Signals
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setChartTab("TV")}
            className={cn("h-6 px-2.5 text-[11px] font-mono", chartTab === "TV" ? "bg-indigo-600 text-white" : "text-zinc-400")}
          >
            <Tv className="w-3 h-3 mr-1" /> TradingView 15m
          </Button>
        </div>
      </div>

      {chartTab === "TV" ? (
        <TradingView15mEmbed symbol={symbol} marketType={marketType} />
      ) : loading && visibleBars.length === 0 ? (
        <div className="h-[390px] flex items-center justify-center text-xs font-mono text-zinc-400 border border-dashed border-zinc-800 rounded">
          Loading {symbol} 15m closed candles &amp; order flow...
        </div>
      ) : visibleBars.length === 0 ? (
        <div className="h-[390px] flex items-center justify-center text-xs font-mono text-zinc-500 border border-dashed border-zinc-800 rounded">
          No candle data available for {symbol}
        </div>
      ) : (
        <div className="relative select-none">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono px-2 py-1 rounded bg-zinc-900/70 border border-zinc-800/80 mb-1.5">
            {hovered ? (
              <>
                <span className="text-zinc-300">{hovered.timePkt}</span>
                <span>
                  O:{formatCryptoPrice(hovered.open)} H:{formatCryptoPrice(hovered.high)} L:{formatCryptoPrice(hovered.low)} C:
                  <strong className="text-white ml-0.5">{formatCryptoPrice(hovered.close)}</strong>
                </span>
                <span className={hovered.takerBuyPct >= 51.5 ? "text-emerald-400" : hovered.takerBuyPct <= 48.5 ? "text-rose-400" : "text-zinc-300"}>
                  Buyers Flow: {hovered.takerBuyPct.toFixed(1)}% · RSI {hovered.rsi14}
                </span>
              </>
            ) : latestBar ? (
              <>
                <span className="text-zinc-400">Latest Closed 15m: {latestBar.timePkt}</span>
                <span>
                  Close: <strong className="text-white">{formatCryptoPrice(latestBar.close)}</strong> | Target:{" "}
                  <strong className="text-emerald-400">{formatCryptoPrice(targetPrice)}</strong> | Cut:{" "}
                  <strong className="text-rose-400">{formatCryptoPrice(invalidationPrice)}</strong>
                </span>
                <span className={latestBar.takerBuyPct >= 51.5 ? "text-emerald-400" : latestBar.takerBuyPct <= 48.5 ? "text-rose-400" : "text-zinc-300"}>
                  Buyers Flow: {latestBar.takerBuyPct.toFixed(1)}% · RSI {latestBar.rsi14}
                </span>
              </>
            ) : null}
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-[360px] bg-[#060911] rounded border border-zinc-800/90"
            onMouseLeave={() => setHoverIdx(null)}
          >
            {/* Grid Y ticks */}
            {yTicks.map((tVal, idx) => {
              const y = priceToY(tVal);
              return (
                <g key={idx}>
                  <line x1={PAD_L} y1={y} x2={W - PAD_R} y2={y} stroke="#162032" strokeDasharray="3,4" strokeWidth={1} />
                  <text x={W - PAD_R + 6} y={y + 3} fill="#64748b" fontSize={10} fontFamily="monospace">
                    {formatCryptoPrice(tVal)}
                  </text>
                </g>
              );
            })}

            {/* EMA 50 & EMA 20 */}
            {ema50Path && <path d={ema50Path} fill="none" stroke="#f59e0b" strokeWidth={1.3} strokeDasharray="4,3" opacity={0.85} />}
            {ema20Path && <path d={ema20Path} fill="none" stroke="#38bdf8" strokeWidth={1.6} opacity={0.9} />}

            {/* Horizontal Exact Target / Live / Invalidation Lines */}
            {sideTags.map((tag) => (
              <line
                key={`line-${tag.id}`}
                x1={PAD_L}
                y1={tag.exactY}
                x2={W - PAD_R}
                y2={tag.exactY}
                stroke={tag.color}
                strokeWidth={tag.id === "LIVE" ? 1.2 : 1.4}
                strokeDasharray={tag.id === "LIVE" ? "2,3" : "5,4"}
                opacity={0.8}
              />
            ))}

            {/* Candles + Signal Markers */}
            {visibleBars.map((b, idx) => {
              const stepW = plotW / visibleBars.length;
              const cx = PAD_L + (idx + 0.5) * stepW;
              const bodyW = Math.max(3, stepW * 0.62);
              const isBull = b.close >= b.open;
              const fill = isBull ? "#10b981" : "#f43f5e";
              const yHi = priceToY(b.high);
              const yLo = priceToY(b.low);
              const yOpen = priceToY(b.open);
              const yClose = priceToY(b.close);
              const rectY = Math.min(yOpen, yClose);
              const rectH = Math.max(2, Math.abs(yClose - yOpen));

              return (
                <g key={b.timeMs} onMouseEnter={() => setHoverIdx(idx)}>
                  <rect x={cx - stepW / 2} y={PAD_T} width={stepW} height={plotH} fill="transparent" />
                  <line x1={cx} y1={yHi} x2={cx} y2={yLo} stroke={fill} strokeWidth={1.3} />
                  <rect x={cx - bodyW / 2} y={rectY} width={bodyW} height={rectH} fill={fill} rx={1} />

                  {b.signal === "UP" && (
                    <g>
                      <polygon
                        points={`${cx},${yLo + 6} ${cx - 5},${yLo + 15} ${cx + 5},${yLo + 15}`}
                        fill="#34d399"
                      />
                      <text x={cx} y={Math.min(H - 12, yLo + 26)} textAnchor="middle" fill="#6ee7b7" fontSize={9} fontWeight="bold" fontFamily="monospace">
                        UP
                      </text>
                    </g>
                  )}
                  {b.signal === "DOWN" && (
                    <g>
                      <polygon
                        points={`${cx},${yHi - 6} ${cx - 5},${yHi - 15} ${cx + 5},${yHi - 15}`}
                        fill="#fb7185"
                      />
                      <text x={cx} y={Math.max(12, yHi - 20)} textAnchor="middle" fill="#fda4af" fontSize={9} fontWeight="bold" fontFamily="monospace">
                        DN
                      </text>
                    </g>
                  )}

                  {idx % 12 === 0 && (
                    <text x={cx} y={H - 8} textAnchor="middle" fill="#64748b" fontSize={9} fontFamily="monospace">
                      {b.timePkt.replace(" PKT", "").trim().split(/\s+/).slice(-2).join(" ")}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Hover crosshair */}
            {hoverIdx !== null && visibleBars[hoverIdx] && (
              <line
                x1={PAD_L + (hoverIdx + 0.5) * (plotW / visibleBars.length)}
                y1={PAD_T}
                x2={PAD_L + (hoverIdx + 0.5) * (plotW / visibleBars.length)}
                y2={H - PAD_B}
                stroke="#475569"
                strokeDasharray="3,3"
                strokeWidth={1}
              />
            )}

            {/* Right Axis Pinned Badges */}
            {sideTags.map((tag) => (
              <g key={`tag-${tag.id}`}>
                <rect x={W - PAD_R + 3} y={tag.boxY - 9} width={PAD_R - 7} height={18} rx={3} fill={tag.bg} stroke={tag.color} strokeWidth={0.9} />
                <text x={W - PAD_R + 8} y={tag.boxY + 3} fill={tag.color} fontSize={9.5} fontWeight="bold" fontFamily="monospace">
                  {tag.label}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}
    </div>
  );
}
