import React, { useState, useEffect, useMemo, useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn, formatCryptoPrice, formatUsdt, inferCryptoDecimals } from "@/lib/utils";
import {
  CheckCircle2,
  Clock,
  Shield,
  Target,
  Zap,
  Layers,
  Activity,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  BarChart2,
  Tv,
} from "lucide-react";

interface SmcChartOverlayProps {
  symbol: string;
  telemetry: any;
  currentPrice?: number;
  activePosition?: any;
  activeZones?: Array<{ type: string; label: string; range: string }>;
  accountMode?: string;
  leverage?: number;
  marketType?: "FUTURES" | "SPOT";
  telemetryLoading?: boolean;
  m1LtfEnabled?: boolean;
}

let tvScriptLoadingPromise: Promise<void> | null = null;

function TradingViewEmbedded({
  symbol,
  marketType = "FUTURES",
  interval = "5",
}: {
  symbol: string;
  marketType?: "FUTURES" | "SPOT";
  interval?: "1" | "5";
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  const mapSymbolToTV = (sym: string): string => {
    const s = sym.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const clean = s.endsWith("USDT") ? s : s.endsWith("USD") ? `${s}T` : `${s}USDT`;
    return marketType === "SPOT" ? `BINANCE:${clean}` : `BINANCE:${clean}.P`;
  };

  const tvSymbol = mapSymbolToTV(symbol);

  useEffect(() => {
    if (!tvScriptLoadingPromise) {
      tvScriptLoadingPromise = new Promise((resolve) => {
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

    tvScriptLoadingPromise.then(() => {
      if (containerRef.current && typeof (window as any).TradingView !== "undefined") {
        containerRef.current.innerHTML = "";
        const widgetId = `tv_crypto_embed_${symbol.replace(/[^a-zA-Z0-9]/g, "_")}_${interval}`;
        const widgetEl = document.createElement("div");
        widgetEl.id = widgetId;
        widgetEl.style.height = "560px";
        widgetEl.style.width = "100%";
        containerRef.current.appendChild(widgetEl);

        new (window as any).TradingView.widget({
          autosize: true,
          symbol: tvSymbol,
          interval,
          timezone: "Asia/Karachi",
          theme: "dark",
          style: "1",
          locale: "en",
          toolbar_bg: "#090d16",
          enable_publishing: false,
          hide_side_toolbar: false,
          allow_symbol_change: true,
          container_id: widgetId,
        });
      }
    });
  }, [symbol, tvSymbol, interval]);

  return (
    <div className="w-full bg-[#070a12] overflow-hidden">
      <div ref={containerRef} className="h-[560px] w-full" />
    </div>
  );
}

interface Candle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  isBullish: boolean;
  volume: number;
  isSweep?: boolean;
  isChoch?: boolean;
  isRetest?: boolean;
  isRejection?: boolean;
}

export function SmcChartOverlay({
  symbol,
  telemetry,
  currentPrice,
  activePosition,
  activeZones = [],
  accountMode = "PROP_FIRM",
  leverage = 5,
  marketType = "FUTURES",
  telemetryLoading = false,
  m1LtfEnabled = false,
}: SmcChartOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<"smc" | "tv">("smc");
  const [chartTf, setChartTf] = useState<"M5" | "M1">("M5");
  const lastAutoTfKeyRef = useRef<string>("");
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1.0);

  useEffect(() => {
    if (!containerRef.current) return;
    const updateSize = () => {
      if (containerRef.current) {
        const w = containerRef.current.clientWidth;
        if (w > 0) setContainerWidth(w);
      }
    };
    updateSize();
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(Math.round(entry.contentRect.width));
        }
      }
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  const effectiveWidth = containerWidth > 0 ? containerWidth : typeof window !== "undefined" ? window.innerWidth : 1000;
  const isMobile = effectiveWidth < 640;

  const parsedBounds = useMemo<Record<string, any> | null>(() => {
    try {
      const rawJson = telemetry?.fvg_bounds_json ?? telemetry?.fvgBoundsJson;
      if (!rawJson) return null;
      const parsed = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
      return typeof parsed === "object" && parsed !== null ? parsed : null;
    } catch {
      return null;
    }
  }, [telemetry]);

  const sweepPrice = Number(telemetry?.sweep_price ?? telemetry?.sweepPrice ?? parsedBounds?.sweep_price ?? 0);
  const chochPrice = Number(telemetry?.choch_price ?? telemetry?.chochPrice ?? 0);
  const rawM15Bias = String(telemetry?.m15_bias ?? telemetry?.m15Bias ?? "NEUTRAL ⚪").toUpperCase();
  const sweepStatus = String(telemetry?.sweep_status ?? telemetry?.sweepStatus ?? "FAIL ⚪");
  const chochStatus = String(telemetry?.choch_status ?? telemetry?.chochStatus ?? "FAIL ⚪");
  const fvgStatus = String(telemetry?.fvg_status ?? telemetry?.fvgStatus ?? "FAIL ⚪");
  const retestStatus = String(telemetry?.retest_status ?? telemetry?.retestStatus ?? "FAIL ⚪");
  const s6Status = String(telemetry?.s6_status ?? telemetry?.s6Status ?? "FAIL ⚪");
  const s7Status = String(telemetry?.s7_status ?? telemetry?.s7Status ?? "FAIL ⚪");
  const s8Status = String(telemetry?.s8_status ?? telemetry?.s8Status ?? "");
  const s9Status = String(telemetry?.s9_status ?? telemetry?.s9Status ?? "");
  const action = String(telemetry?.action ?? "NONE").toUpperCase();
  const qualityScore = Number(parsedBounds?.quality_score ?? 0);
  const poiKind = String(parsedBounds?.poi_kind ?? "FVG");
  const retraceRatio = Number(parsedBounds?.retrace_ratio ?? 0);

  const hasM1Candles = Array.isArray(parsedBounds?.candles_m1) && parsedBounds.candles_m1.length >= 8;
  const isM1Active = Boolean(
    m1LtfEnabled &&
      (parsedBounds?.execution_mode === "M1_LTF" ||
        parsedBounds?.m1_active ||
        chochStatus.includes("M1") ||
        fvgStatus.includes("M1") ||
        s6Status.includes("M1"))
  );
  const wantM1 = Boolean(m1LtfEnabled && chartTf === "M1" && hasM1Candles);
  const showM1Mode = Boolean(m1LtfEnabled && (isM1Active || wantM1));

  useEffect(() => {
    const tfKey = `${symbol}:${m1LtfEnabled && isM1Active && hasM1Candles ? "M1" : "M5"}`;
    if (lastAutoTfKeyRef.current !== tfKey) {
      lastAutoTfKeyRef.current = tfKey;
      setChartTf(m1LtfEnabled && isM1Active && hasM1Candles ? "M1" : "M5");
    }
  }, [symbol, m1LtfEnabled, isM1Active, hasM1Candles]);

  const isPassText = (val: string) =>
    typeof val === "string" && (val.includes("PASS") || val.includes("🟢"));

  const isM15Bullish = rawM15Bias.includes("BULLISH");
  const isM15Bearish = rawM15Bias.includes("BEARISH");
  const hasActivePosition = Boolean(activePosition && (activePosition.ticket || activePosition.entry || activePosition.entryPrice));
  const isActiveSmcTrade = hasActivePosition && String(activePosition?.comment ?? "SMC").toUpperCase().includes("SMC");

  const s1Pass = isActiveSmcTrade || ((isM15Bullish || isM15Bearish) && !rawM15Bias.includes("NEUTRAL"));
  const s2Pass = isActiveSmcTrade || (s1Pass && isPassText(sweepStatus));
  const s3Pass = isActiveSmcTrade || (s2Pass && isPassText(chochStatus));
  const s4Pass = isActiveSmcTrade || (s3Pass && isPassText(fvgStatus));
  const s5Pass = isActiveSmcTrade || (s4Pass && isPassText(retestStatus));
  const s6Pass = isActiveSmcTrade || (s5Pass && isPassText(s6Status));
  const s7Pass = isActiveSmcTrade || (s6Pass && isPassText(s7Status));
  const closedRejectPass = s4Pass && (s7Pass || (s5Pass && s6Pass));
  const closedRejectFail = s4Pass && !closedRejectPass && (s6Status.includes("FAIL") || s7Status.includes("FAIL"));

  const s8Fail = s8Status.includes("FAIL");
  const s8Pass = !s8Fail && (isPassText(s8Status) || (hasActivePosition && s2Pass));
  const s9Fail = s9Status.includes("FAIL");
  const s9Pass = !s9Fail && (isPassText(s9Status) || (hasActivePosition && closedRejectPass));
  const slTpPass = s8Pass && s9Pass;
  const slTpFail = s8Fail || s9Fail;

  const isSignalFired = (action === "BUY" || action === "SELL") && closedRejectPass && s8Pass && s9Pass;
  const isTradeActive = hasActivePosition || isSignalFired;

  const totalSteps = showM1Mode ? 6 : 7;
  const passedCount = showM1Mode
    ? [s1Pass, s2Pass, s3Pass, s4Pass, closedRejectPass, slTpPass].filter(Boolean).length
    : [s1Pass, s2Pass, s3Pass, s4Pass, closedRejectPass, s8Pass, s9Pass].filter(Boolean).length;

  const tradeDirection = hasActivePosition
    ? String(activePosition.type || activePosition.orderType || "BUY").toUpperCase()
    : action !== "NONE"
    ? action
    : isM15Bullish
    ? "BUY"
    : isM15Bearish
    ? "SELL"
    : "NONE";

  const isBullishSetup = tradeDirection === "BUY" || isM15Bullish;
  const isBearishSetup = tradeDirection === "SELL" || isM15Bearish;

  const livePrice = useMemo(() => {
    if (currentPrice && currentPrice > 0) return Number(currentPrice);
    if (Array.isArray(parsedBounds?.candles) && parsedBounds.candles.length > 0) {
      const c = Number(parsedBounds.candles[parsedBounds.candles.length - 1]?.close ?? 0);
      if (c > 0) return c;
    }
    if (sweepPrice > 0) return sweepPrice;
    return 0;
  }, [currentPrice, parsedBounds, sweepPrice]);

  const scaleRef = livePrice > 0 ? livePrice : 1;
  const defaultBuf = scaleRef * 0.0008;
  const frontRunBuf = scaleRef * 0.00025;
  const maxZoneDist = scaleRef * 0.04;
  const dupTol = scaleRef * 0.00035;
  const digits = inferCryptoDecimals(scaleRef);
  const fmtP = (v: number) => Number(v || 0).toFixed(digits);
  const roundPx = (v: number) => {
    const f = Math.pow(10, Math.min(8, Math.max(2, digits)));
    return Math.round(v * f) / f;
  };

  const effectiveEntryPrice = useMemo(() => {
    if (hasActivePosition && (activePosition.entry || activePosition.entryPrice)) {
      return Number(activePosition.entry || activePosition.entryPrice);
    }
    return livePrice;
  }, [hasActivePosition, activePosition, livePrice]);

  const effectiveSlPrice = useMemo(() => {
    if (hasActivePosition && activePosition && (Number(activePosition.sl) > 0 || Number(activePosition.slPrice) > 0)) {
      return Number(activePosition.sl || activePosition.slPrice);
    }
    if (parsedBounds?.sl_price && Number(parsedBounds.sl_price) > 0) {
      return Number(parsedBounds.sl_price);
    }
    const floorDist = effectiveEntryPrice * (showM1Mode ? 0.0035 : 0.005);
    if (sweepPrice > 0 && Math.abs(effectiveEntryPrice - sweepPrice) >= scaleRef * 0.0005) {
      const rawSl = isBearishSetup ? sweepPrice + defaultBuf : sweepPrice - defaultBuf;
      if (Math.abs(effectiveEntryPrice - rawSl) < floorDist) {
        return isBearishSetup ? effectiveEntryPrice + floorDist : effectiveEntryPrice - floorDist;
      }
      return rawSl;
    }
    const estSlDist = Math.max(floorDist, scaleRef * 0.005);
    return isBearishSetup ? effectiveEntryPrice + estSlDist : effectiveEntryPrice - estSlDist;
  }, [hasActivePosition, activePosition, parsedBounds, sweepPrice, effectiveEntryPrice, scaleRef, isBearishSetup, defaultBuf, showM1Mode]);

  const effectiveTpPrice = useMemo(() => {
    if (hasActivePosition && activePosition && (Number(activePosition.tp) > 0 || Number(activePosition.tpPrice) > 0)) {
      return Number(activePosition.tp || activePosition.tpPrice);
    }
    if (parsedBounds?.tp2_price && Number(parsedBounds.tp2_price) > 0) return Number(parsedBounds.tp2_price);
    if (parsedBounds?.opposing_tp && Number(parsedBounds.opposing_tp) > 0) return Number(parsedBounds.opposing_tp);
    if (parsedBounds?.tp_price && Number(parsedBounds.tp_price) > 0) return Number(parsedBounds.tp_price);

    let swLo = 0;
    let swHi = 0;
    const cArr = Array.isArray(telemetry?.candles) ? telemetry.candles : parsedBounds?.candles;
    if (Array.isArray(cArr) && cArr.length > 2) {
      const slc = cArr.slice(0, -1);
      swHi = Math.max(...slc.map((c: any) => Number(c.high || 0)));
      swLo = Math.min(...slc.filter((c: any) => Number(c.low) > 0).map((c: any) => Number(c.low)));
    }
    if (isBearishSetup && swLo > 0 && swLo < effectiveEntryPrice) return swLo + frontRunBuf;
    if (isBullishSetup && swHi > 0 && swHi > effectiveEntryPrice) return swHi - frontRunBuf;
    const slDist = Math.max(scaleRef * 0.003, Math.abs(effectiveEntryPrice - effectiveSlPrice));
    return isBearishSetup ? effectiveEntryPrice - 2.85 * slDist : effectiveEntryPrice + 2.85 * slDist;
  }, [hasActivePosition, activePosition, parsedBounds, telemetry, isBearishSetup, isBullishSetup, effectiveEntryPrice, effectiveSlPrice, frontRunBuf, scaleRef]);

  const effectiveTp1Price = useMemo(() => {
    if (hasActivePosition && activePosition && Number(activePosition.tp1) > 0) {
      return Number(activePosition.tp1);
    }
    if (parsedBounds?.tp1_price && Number(parsedBounds.tp1_price) > 0) {
      return Number(parsedBounds.tp1_price);
    }
    const slDist = Math.max(scaleRef * 0.003, Math.abs(effectiveEntryPrice - effectiveSlPrice));
    return roundPx(isBearishSetup ? effectiveEntryPrice - 1.9 * slDist : effectiveEntryPrice + 1.9 * slDist);
  }, [hasActivePosition, activePosition, parsedBounds, effectiveEntryPrice, effectiveSlPrice, isBearishSetup, scaleRef, digits]);

  const effectiveRrr = useMemo(() => {
    const slDist = Math.abs(effectiveEntryPrice - effectiveSlPrice);
    if (slDist <= scaleRef * 1e-6) return 2.85;
    const tpDist = Math.abs(effectiveTpPrice - effectiveEntryPrice);
    return Number((tpDist / slDist).toFixed(2));
  }, [effectiveEntryPrice, effectiveSlPrice, effectiveTpPrice, scaleRef]);

  const effectiveRrr1 = useMemo(() => {
    const slDist = Math.abs(effectiveEntryPrice - effectiveSlPrice);
    if (slDist <= scaleRef * 1e-6 || effectiveTp1Price <= 0) return 1.9;
    return Number((Math.abs(effectiveTp1Price - effectiveEntryPrice) / slDist).toFixed(2));
  }, [effectiveEntryPrice, effectiveSlPrice, effectiveTp1Price, scaleRef]);

  const entryPrice = effectiveEntryPrice;
  const slPrice = effectiveSlPrice;
  const tpPrice = effectiveTpPrice;

  // Wheel Zoom
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const zoomStep = 0.25;
      if (e.deltaY < 0) setZoomLevel((prev) => Math.min(3.5, Number((prev + zoomStep).toFixed(2))));
      else setZoomLevel((prev) => Math.max(0.4, Number((prev - zoomStep).toFixed(2))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const realCandles = useMemo<Candle[] | null>(() => {
    try {
      let rawList: any[] | null = null;
      if (wantM1) {
        rawList = parsedBounds?.candles_m1 ?? null;
      } else if (Array.isArray(telemetry?.candles) && telemetry.candles.length >= 8) {
        rawList = telemetry.candles;
      } else if (Array.isArray(parsedBounds?.candles) && parsedBounds.candles.length >= 8) {
        rawList = parsedBounds.candles;
      }
      if (!rawList || rawList.length < 8) return null;

      const maxCount = isMobile
        ? Math.max(12, Math.min(wantM1 ? 45 : 36, Math.round((wantM1 ? 24 : 18) / zoomLevel)))
        : Math.max(16, Math.min(wantM1 ? 60 : 50, Math.round((wantM1 ? 44 : 34) / zoomLevel)));
      const sliced = rawList.slice(-maxCount);

      const mapped: Candle[] = sliced.map((c, i) => {
        const isLast = i === sliced.length - 1;
        const openP = Number(c.open);
        const closeP = isLast && livePrice > 0 ? livePrice : Number(c.close);
        const highP = isLast && livePrice > 0 ? Math.max(Number(c.high), livePrice) : Number(c.high);
        const lowP = isLast && livePrice > 0 ? Math.min(Number(c.low), livePrice) : Number(c.low);
        return {
          time: c.time || "",
          open: openP,
          high: highP,
          low: lowP,
          close: closeP,
          isBullish: closeP >= openP,
          volume: Number(c.volume || 100),
          isSweep: Boolean(c.isSweep),
          isChoch: Boolean(c.isChoch),
          isRetest: Boolean(c.isRetest),
          isRejection: Boolean(c.isRejection),
        };
      });

      const matchTol = scaleRef * 0.005;
      if (s2Pass && sweepPrice > 0 && !mapped.some((c) => c.isSweep)) {
        let bestIdx = -1;
        let bestDiff = Infinity;
        mapped.forEach((c, idx) => {
          const diff = Math.abs((isBullishSetup ? c.low : c.high) - sweepPrice);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestIdx = idx;
          }
        });
        if (bestIdx >= 0 && bestDiff < matchTol) mapped[bestIdx]!.isSweep = true;
      }
      if (s3Pass && chochPrice > 0 && ((wantM1 && isM1Active) || (!wantM1 && !isM1Active)) && !mapped.some((c) => c.isChoch)) {
        const breakIdx = mapped.findIndex((c) =>
          isBullishSetup ? c.close > chochPrice && c.open <= chochPrice : c.close < chochPrice && c.open >= chochPrice
        );
        if (breakIdx >= 0) {
          mapped[breakIdx]!.isChoch = true;
        } else {
          let bestIdx = -1;
          let bestDiff = Infinity;
          mapped.forEach((c, idx) => {
            const diff = Math.abs(c.close - chochPrice);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestIdx = idx;
            }
          });
          if (bestIdx >= 0 && bestDiff < matchTol) mapped[bestIdx]!.isChoch = true;
        }
      }

      return mapped;
    } catch {
      return null;
    }
  }, [telemetry, parsedBounds, wantM1, isM1Active, livePrice, zoomLevel, isMobile, s2Pass, s3Pass, sweepPrice, chochPrice, isBullishSetup, scaleRef]);

  const candles = useMemo<Candle[]>(() => realCandles ?? [], [realCandles]);

  // Extract ALL 8 Crypto SMC Zone arrays from parsedBounds + activeZones + local candle OB fallback
  const parsedActiveZones = useMemo(() => {
    const list: Array<{ type: string; name: string; isBullish: boolean; low: number; high: number; label: string }> = [];
    const seenRanges: string[] = [];

    const getCategory = (typeStr: string, labelStr: string) => {
      const u = `${typeStr} ${labelStr}`.toUpperCase();
      if (u.includes("IFVG")) return "IFVG";
      if (u.includes("BREAKER")) return "BREAKER";
      if (u.includes("OB")) return "OB";
      return "FVG";
    };

    const pushZone = (typeStr: string, name: string, isBullish: boolean, low: number, high: number, label: string) => {
      if (!(high > low) || !Number.isFinite(low) || !Number.isFinite(high)) return;
      const mid = (low + high) / 2;
      if (livePrice > 0 && Math.abs(mid - livePrice) > maxZoneDist) return;
      const cat = getCategory(typeStr, label);
      const isDup = seenRanges.some((r) => {
        const [rCat, rL, rH] = r.split(":");
        return rCat === cat && Math.abs(Number(rL) - low) < dupTol && Math.abs(Number(rH) - high) < dupTol;
      });
      if (isDup) return;
      seenRanges.push(`${cat}:${low}:${high}`);
      list.push({ type: typeStr, name, isBullish, low, high, label });
    };

    if (parsedBounds) {
      const boundKeys: Array<{ key: string; type: string; name: string; bull: boolean; title: string }> = [
        { key: "bullish_ob", type: "BULLISH_OB", name: "OB", bull: true, title: "Bullish OB" },
        { key: "bearish_ob", type: "BEARISH_OB", name: "OB", bull: false, title: "Bearish OB" },
        { key: "bullish_breaker", type: "BULLISH_BREAKER", name: "BREAKER", bull: true, title: "Bullish Breaker" },
        { key: "bearish_breaker", type: "BEARISH_BREAKER", name: "BREAKER", bull: false, title: "Bearish Breaker" },
        { key: "bullish_ifvg", type: "BULLISH_iFVG", name: "iFVG", bull: true, title: "Bullish iFVG" },
        { key: "bearish_ifvg", type: "BEARISH_iFVG", name: "iFVG", bull: false, title: "Bearish iFVG" },
        { key: "bullish_fvg", type: "BULLISH_FVG", name: "FVG", bull: true, title: "Bullish FVG" },
        { key: "bearish_fvg", type: "BEARISH_FVG", name: "FVG", bull: false, title: "Bearish FVG" },
      ];
      for (const bk of boundKeys) {
        const arr = parsedBounds[bk.key];
        if (!Array.isArray(arr)) continue;
        for (const item of arr) {
          if (Array.isArray(item) && item.length >= 2) {
            pushZone(bk.type, bk.name, bk.bull, Number(item[0]), Number(item[1]), `${bk.title} (${symbol})`);
          }
        }
      }
    }

    if (activeZones && activeZones.length > 0) {
      for (const z of activeZones) {
        if (!z.range) continue;
        const uLabel = String(z.label || "").toUpperCase();
        const symU = symbol.toUpperCase();
        if (uLabel.includes("USDT") && !uLabel.includes(symU)) continue;
        const parts = z.range.split(/[\u2013\-]/);
        if (parts.length >= 2) {
          const low = parseFloat(parts[0]!.replace(/,/g, "").trim());
          const high = parseFloat(parts[1]!.replace(/,/g, "").trim());
          const isBull = z.type.toUpperCase().includes("BULLISH") || uLabel.includes("🟢");
          const name = z.type.replace("BULLISH_", "").replace("BEARISH_", "");
          pushZone(z.type, name, isBull, low, high, z.label);
        }
      }
    }

    // Fallback: synthesize unmitigated Order Block directly from visible candles if none in telemetry yet
    if (!list.some((z) => z.type.includes("OB")) && candles.length >= 6) {
      const minDisp = scaleRef * 0.0006;
      for (let i = candles.length - 2; i >= 2; i--) {
        const disp = Math.abs(candles[i]!.close - candles[i]!.open);
        if (disp < minDisp) continue;
        if (candles[i - 1]!.close < candles[i - 1]!.open && candles[i]!.close > candles[i - 2]!.high) {
          let broken = false;
          for (let k = i + 1; k < candles.length - 1; k++) {
            if (candles[k]!.close < candles[i - 1]!.low) {
              broken = true;
              break;
            }
          }
          if (broken) continue;
          pushZone("BULLISH_OB", "OB", true, candles[i - 1]!.low, candles[i - 1]!.high, `Bullish OB (${symbol})`);
          break;
        }
        if (candles[i - 1]!.close > candles[i - 1]!.open && candles[i]!.close < candles[i - 2]!.low) {
          let broken = false;
          for (let k = i + 1; k < candles.length - 1; k++) {
            if (candles[k]!.close > candles[i - 1]!.high) {
              broken = true;
              break;
            }
          }
          if (broken) continue;
          pushZone("BEARISH_OB", "OB", false, candles[i - 1]!.low, candles[i - 1]!.high, `Bearish OB (${symbol})`);
          break;
        }
      }
    }

    if (livePrice > 0) {
      list.sort((a, b) => Math.abs((a.low + a.high) / 2 - livePrice) - Math.abs((b.low + b.high) / 2 - livePrice));
    }

    const picked: typeof list = [];
    const pickedKeys = new Set<string>();
    for (const cat of ["IFVG", "BREAKER", "OB", "FVG"]) {
      const match = list.find((item) => getCategory(item.type, item.label) === cat);
      if (match) {
        const key = `${match.type}:${match.low}:${match.high}`;
        picked.push(match);
        pickedKeys.add(key);
      }
    }
    for (const item of list) {
      if (picked.length >= 6) break;
      const key = `${item.type}:${item.low}:${item.high}`;
      if (!pickedKeys.has(key)) {
        picked.push(item);
        pickedKeys.add(key);
      }
    }
    return picked;
  }, [parsedBounds, activeZones, candles, symbol, livePrice, maxZoneDist, dupTol, scaleRef]);

  const fvgBounds = useMemo(() => {
    if (parsedBounds) {
      const m1List = isBullishSetup ? parsedBounds.m1_bullish_fvg || [] : parsedBounds.m1_bearish_fvg || [];
      const m5List = isBullishSetup ? parsedBounds.bullish_fvg || [] : parsedBounds.bearish_fvg || [];
      const list = wantM1 && m1List.length > 0 ? m1List : m5List;
      for (const item of [...list].reverse()) {
        if (Array.isArray(item) && item.length >= 2) {
          const l = Number(item[0]);
          const h = Number(item[1]);
          if (h > l && Math.abs((l + h) / 2 - livePrice) <= maxZoneDist) {
            return { low: l, high: h, label: wantM1 && m1List.length > 0 ? "M1 DISPLACEMENT FVG" : "DISPLACEMENT FVG" };
          }
        }
      }
    }
    const fvgZ = parsedActiveZones.find((z) => z.type.toUpperCase().includes("FVG") && !z.type.toUpperCase().includes("IFVG"));
    if (fvgZ) return { low: fvgZ.low, high: fvgZ.high, label: fvgZ.label };
    return null;
  }, [parsedBounds, wantM1, parsedActiveZones, livePrice, isBullishSetup, maxZoneDist]);

  const swingStructure = useMemo(() => {
    if (!candles || candles.length < 5) return { swingHigh: 0, swingLow: 0, chochLvl: 0 };
    const completed = candles.slice(0, -1);
    const highest = Math.max(...completed.map((c) => c.high));
    const lowest = Math.min(...completed.map((c) => c.low));
    const swingHigh = sweepPrice > 0 && isBearishSetup ? sweepPrice : highest;
    const swingLow = sweepPrice > 0 && isBullishSetup ? sweepPrice : lowest;
    let chochLvl = (s2Pass || s3Pass || isTradeActive) && chochPrice > 0 ? chochPrice : 0;
    if (chochLvl <= 0 && completed.length >= 6) {
      const highs: Array<[number, number]> = [];
      const lows: Array<[number, number]> = [];
      for (let i = 2; i < completed.length - 2; i++) {
        const cur = completed[i]!;
        let isH = true;
        let isL = true;
        for (let k = 1; k <= 2; k++) {
          if (completed[i - k]!.high > cur.high || completed[i + k]!.high > cur.high) isH = false;
          if (completed[i - k]!.low < cur.low || completed[i + k]!.low < cur.low) isL = false;
        }
        if (isH) highs.push([cur.high, i]);
        if (isL) lows.push([cur.low, i]);
      }
      const sepTol = scaleRef * 0.0005;
      const pickInterior = (arr: Array<[number, number]>) => {
        for (let i = arr.length - 1; i >= 0; i--) {
          const p = arr[i]![0];
          if (Math.abs(p - swingHigh) > sepTol && Math.abs(p - swingLow) > sepTol) return p;
        }
        return arr.length ? arr[arr.length - 1]![0] : 0;
      };
      if (isM15Bullish) {
        chochLvl = pickInterior(highs);
      } else if (isM15Bearish) {
        chochLvl = pickInterior(lows);
      } else {
        const lastH = highs.length ? highs[highs.length - 1]! : null;
        const lastL = lows.length ? lows[lows.length - 1]! : null;
        const preferHigh = lastH && (!lastL || lastH[1] >= lastL[1]);
        chochLvl = preferHigh ? pickInterior(highs) : pickInterior(lows);
      }
      if (chochLvl <= 0) {
        const recent = completed.slice(-8, -1);
        if (recent.length > 0) {
          chochLvl = isM15Bearish ? Math.min(...recent.map((c) => c.low)) : Math.max(...recent.map((c) => c.high));
        }
      }
    }
    return { swingHigh, swingLow, chochLvl };
  }, [candles, sweepPrice, chochPrice, s2Pass, s3Pass, isTradeActive, isBullishSetup, isBearishSetup, isM15Bullish, isM15Bearish, scaleRef]);

  const fibOverlay = useMemo(() => {
    let fib100 = 0;
    let fib0 = 0;
    let isBull = isBullishSetup;
    if (parsedBounds?.fib_swing && Number(parsedBounds.fib_swing.fib_100) > 0 && Number(parsedBounds.fib_swing.fib_0) > 0) {
      fib100 = Number(parsedBounds.fib_swing.fib_100);
      fib0 = Number(parsedBounds.fib_swing.fib_0);
      isBull = Boolean(parsedBounds.fib_swing.is_bull);
    }
    if (!(fib100 > 0 && fib0 > 0) && swingStructure.swingHigh > swingStructure.swingLow) {
      fib100 = isBull ? swingStructure.swingLow : swingStructure.swingHigh;
      fib0 = isBull ? swingStructure.swingHigh : swingStructure.swingLow;
    }
    const minSpan = scaleRef * 0.0015;
    if (!(fib100 > 0 && fib0 > 0) || Math.abs(fib0 - fib100) < minSpan) {
      return null;
    }
    const levelAt = (ratio: number) => roundPx(fib0 + (fib100 - fib0) * ratio);
    return {
      isBull,
      fib0: roundPx(fib0),
      fib100: roundPx(fib100),
      p50: levelAt(0.5),
      p618: levelAt(0.618),
      p702: levelAt(0.702),
      p786: levelAt(0.786),
    };
  }, [parsedBounds, swingStructure, isBullishSetup, scaleRef, digits]);

  const svgWidth = Math.max(320, effectiveWidth);
  const svgHeight = isMobile ? 410 : 475;
  const chartLeft = isMobile ? 4 : 18;
  const rightTagWidth = isMobile ? 86 : 148;
  const chartRight = svgWidth - (rightTagWidth + 6);
  const chartTop = isMobile ? 16 : 25;
  const chartBottom = svgHeight - (isMobile ? 24 : 35);
  const plotWidth = Math.max(120, chartRight - chartLeft);
  const plotHeight = Math.max(100, chartBottom - chartTop);
  // Dedicated Right-Margin Annotation Gutter (zero candlesticks drawn in candlePlotRight..chartRight)
  const zoneGutterWidth = isMobile ? Math.min(116, Math.round(plotWidth * 0.37)) : Math.min(206, Math.round(plotWidth * 0.29));
  const candlePlotWidth = Math.max(isMobile ? 128 : 240, plotWidth - zoneGutterWidth);
  const candlePlotRight = chartLeft + candlePlotWidth;

  const showSlLevel = isTradeActive || s2Pass;
  const showTpLevel = isTradeActive || s4Pass;
  const showEntryLevel = isTradeActive || closedRejectPass;

  const candleMin = candles.length > 0 ? Math.min(...candles.map((c) => c.low), ...(livePrice > 0 ? [livePrice] : [])) : 0;
  const candleMax = candles.length > 0 ? Math.max(...candles.map((c) => c.high), ...(livePrice > 0 ? [livePrice] : [])) : 1;
  const candleSpan = Math.max(scaleRef * 0.0005, candleMax - candleMin);
  const vertPad = candleSpan * 0.16;

  const minPrice = useMemo(() => {
    let min = candleMin - vertPad;
    const pad = candleSpan * 0.08;
    if (showEntryLevel && effectiveEntryPrice > 0) min = Math.min(min, effectiveEntryPrice - pad);
    if (showSlLevel && effectiveSlPrice > 0 && candleMin - effectiveSlPrice <= candleSpan * 4.0) min = Math.min(min, effectiveSlPrice - pad);
    if (showTpLevel && effectiveTpPrice > 0 && candleMin - effectiveTpPrice <= candleSpan * 4.0) min = Math.min(min, effectiveTpPrice - pad);
    if (swingStructure.chochLvl > 0 && candleMin - swingStructure.chochLvl <= candleSpan * 1.5) min = Math.min(min, swingStructure.chochLvl - pad);
    if (swingStructure.swingLow > 0 && candleMin - swingStructure.swingLow <= candleSpan * 1.3) min = Math.min(min, swingStructure.swingLow - pad);
    return min;
  }, [candleMin, vertPad, candleSpan, showEntryLevel, effectiveEntryPrice, showSlLevel, effectiveSlPrice, showTpLevel, effectiveTpPrice, swingStructure.chochLvl, swingStructure.swingLow]);

  const maxPrice = useMemo(() => {
    let max = candleMax + vertPad;
    const pad = candleSpan * 0.08;
    if (showEntryLevel && effectiveEntryPrice > 0) max = Math.max(max, effectiveEntryPrice + pad);
    if (showTpLevel && effectiveTpPrice > 0 && effectiveTpPrice - candleMax <= candleSpan * 4.0) max = Math.max(max, effectiveTpPrice + pad);
    if (showSlLevel && effectiveSlPrice > 0 && effectiveSlPrice - candleMax <= candleSpan * 4.0) max = Math.max(max, effectiveSlPrice + pad);
    if (swingStructure.chochLvl > 0 && swingStructure.chochLvl - candleMax <= candleSpan * 1.5) max = Math.max(max, swingStructure.chochLvl + pad);
    if (swingStructure.swingHigh > 0 && swingStructure.swingHigh - candleMax <= candleSpan * 1.3) max = Math.max(max, swingStructure.swingHigh + pad);
    return max;
  }, [candleMax, vertPad, candleSpan, showEntryLevel, effectiveEntryPrice, showTpLevel, effectiveTpPrice, showSlLevel, effectiveSlPrice, swingStructure.chochLvl, swingStructure.swingHigh]);

  const priceRange = Math.max(scaleRef * 1e-6, maxPrice - minPrice);

  const rawGetY = (priceVal: number) => chartBottom - ((priceVal - minPrice) / priceRange) * plotHeight;
  const getY = (priceVal: number) => {
    const clamped = Math.max(minPrice, Math.min(maxPrice, priceVal));
    return chartBottom - ((clamped - minPrice) / priceRange) * plotHeight;
  };

  const candleSpacing = candlePlotWidth / Math.max(1, candles.length);
  const candleBodyWidth = Math.max(isMobile ? 3.2 : 5, Math.min(isMobile ? 11 : 19, candleSpacing * 0.72));

  const marketStructure = useMemo(() => {
    if (!candles || candles.length < 5) {
      return {
        swings: [] as Array<{ idx: number; price: number; type: "HH" | "HL" | "LH" | "LL"; x: number; y: number; isHigh: boolean }>,
        path: "",
        bosMarkers: [] as Array<{ x1: number; x2: number; y: number; price: number; isBull: boolean }>,
        hasEqh: false,
        hasEql: false,
      };
    }
    const swings: Array<{ idx: number; price: number; type: "HH" | "HL" | "LH" | "LL"; x: number; y: number; isHigh: boolean }> = [];
    const minAmp = scaleRef * 0.0012;

    for (let i = 2; i < candles.length - 2; i++) {
      const curr = candles[i]!;
      const cx = chartLeft + (i + 0.5) * candleSpacing;
      let isHigh = true;
      let isLow = true;
      for (let j = 1; j <= 2; j++) {
        if (candles[i - j]!.high > curr.high || candles[i + j]!.high > curr.high) isHigh = false;
        if (candles[i - j]!.low < curr.low || candles[i + j]!.low < curr.low) isLow = false;
      }
      if (isHigh) {
        const localMin = Math.min(...candles.slice(Math.max(0, i - 4), Math.min(candles.length, i + 5)).map((c) => c.low));
        if (curr.high - localMin < minAmp) isHigh = false;
      }
      if (isLow) {
        const localMax = Math.max(...candles.slice(Math.max(0, i - 4), Math.min(candles.length, i + 5)).map((c) => c.high));
        if (localMax - curr.low < minAmp) isLow = false;
      }
      if (isHigh && !isLow) {
        const prevH = [...swings].reverse().find((s) => s.isHigh);
        const tag: "HH" | "LH" = prevH ? (curr.high >= prevH.price ? "HH" : "LH") : isBullishSetup ? "HH" : "LH";
        const last = swings[swings.length - 1];
        if (last && last.isHigh) {
          if (curr.high > last.price) swings[swings.length - 1] = { idx: i, price: curr.high, type: tag, x: cx, y: getY(curr.high), isHigh: true };
        } else {
          swings.push({ idx: i, price: curr.high, type: tag, x: cx, y: getY(curr.high), isHigh: true });
        }
      } else if (isLow && !isHigh) {
        const prevL = [...swings].reverse().find((s) => !s.isHigh);
        const tag: "HL" | "LL" = prevL ? (curr.low <= prevL.price ? "LL" : "HL") : isBullishSetup ? "HL" : "LL";
        const last = swings[swings.length - 1];
        if (last && !last.isHigh) {
          if (curr.low < last.price) swings[swings.length - 1] = { idx: i, price: curr.low, type: tag, x: cx, y: getY(curr.low), isHigh: false };
        } else {
          swings.push({ idx: i, price: curr.low, type: tag, x: cx, y: getY(curr.low), isHigh: false });
        }
      }
    }

    const path = swings.length >= 2 ? swings.map((s, idx) => `${idx === 0 ? "M" : "L"} ${s.x.toFixed(1)} ${s.y.toFixed(1)}`).join(" ") : "";
    const bosMarkers: Array<{ x1: number; x2: number; y: number; price: number; isBull: boolean }> = [];
    const hiSwings = swings.filter((s) => s.isHigh);
    const loSwings = swings.filter((s) => !s.isHigh);
    for (let i = 1; i < hiSwings.length; i++) {
      if (hiSwings[i]!.type === "HH" && hiSwings[i]!.price > hiSwings[i - 1]!.price) {
        bosMarkers.push({ x1: hiSwings[i - 1]!.x, x2: hiSwings[i]!.x, y: getY(hiSwings[i - 1]!.price), price: hiSwings[i - 1]!.price, isBull: true });
      }
    }
    for (let i = 1; i < loSwings.length; i++) {
      if (loSwings[i]!.type === "LL" && loSwings[i]!.price < loSwings[i - 1]!.price) {
        bosMarkers.push({ x1: loSwings[i - 1]!.x, x2: loSwings[i]!.x, y: getY(loSwings[i - 1]!.price), price: loSwings[i - 1]!.price, isBull: false });
      }
    }
    const eqTol = scaleRef * 0.00055;
    const hasEqh = hiSwings.length >= 2 && Math.abs(hiSwings[hiSwings.length - 1]!.price - hiSwings[hiSwings.length - 2]!.price) <= eqTol;
    const hasEql = loSwings.length >= 2 && Math.abs(loSwings[loSwings.length - 1]!.price - loSwings[loSwings.length - 2]!.price) <= eqTol;

    return { swings, path, bosMarkers: bosMarkers.slice(-3), hasEqh, hasEql };
  }, [candles, candleSpacing, chartLeft, scaleRef, isBullishSetup, minPrice, maxPrice, priceRange, plotHeight, chartBottom]);

  const candleMilestones = useMemo(() => {
    const count = candles.length;
    const dSw = Math.max(2, Math.floor(count * 0.35));
    const dCh = Math.max(dSw + 2, Math.floor(count * 0.55));
    const dRe = Math.max(dCh + 2, Math.floor(count * 0.72));
    const dRj = Math.max(dRe + 1, Math.min(count - 2, Math.floor(count * 0.86)));
    const sIdx = candles.findIndex((c) => c.isSweep);
    const cIdx = candles.findIndex((c) => c.isChoch);
    const rIdx = candles.findIndex((c) => c.isRetest);
    const jIdx = candles.findIndex((c) => c.isRejection);
    const sweep = sIdx >= 0 ? sIdx : dSw;
    const choch = cIdx >= 0 ? cIdx : dCh;
    const retest = rIdx >= 0 ? rIdx : dRe;
    const rejection = jIdx >= 0 ? jIdx : dRj;
    const entry = isTradeActive || s7Pass ? rejection : s5Pass ? retest : choch;
    return { sweep, choch, retest, rejection, entry };
  }, [candles, isTradeActive, s7Pass, s5Pass]);

  const renderedSmcZones = useMemo(() => {
    const list: any[] = [];
    const findOrigin = (zLow: number, zHigh: number, type: string, zBull?: boolean) => {
      const u = type.toUpperCase();
      const tol = Math.max(scaleRef * 0.00025, (zHigh - zLow) * 0.15);
      if (u.includes("FVG")) {
        const wantBullGap = u.includes("IFVG") ? !zBull : Boolean(zBull);
        for (let k = candles.length - 1; k >= 2; k--) {
          if (wantBullGap) {
            if (Math.abs(candles[k - 2]!.high - zLow) <= tol && Math.abs(candles[k]!.low - zHigh) <= tol && candles[k]!.low > candles[k - 2]!.high) {
              return k - 1;
            }
          } else {
            if (Math.abs(candles[k]!.high - zLow) <= tol && Math.abs(candles[k - 2]!.low - zHigh) <= tol && candles[k - 2]!.low > candles[k]!.high) {
              return k - 1;
            }
          }
        }
      }
      if (u.includes("OB") || u.includes("BREAKER")) {
        for (let k = candles.length - 2; k >= 1; k--) {
          if (Math.abs(candles[k]!.low - zLow) <= tol && Math.abs(candles[k]!.high - zHigh) <= tol) {
            return k;
          }
        }
      }
      if (u.includes("OB")) {
        for (let k = Math.max(0, candleMilestones.sweep - 3); k <= candleMilestones.sweep; k++) {
          if (candles[k] && candles[k]!.high >= zLow && candles[k]!.low <= zHigh) return k;
        }
      }
      for (let k = 0; k < candles.length - 1; k++) {
        if (candles[k]!.high >= zLow && candles[k]!.low <= zHigh) return k;
      }
      return Math.max(0, Math.min(candles.length - 2, candleMilestones.choch));
    };

    const zonePillX = candlePlotRight + 4;
    const zonePillW = isMobile ? Math.max(60, Math.round(zoneGutterWidth * 0.58)) : Math.max(96, Math.round(zoneGutterWidth * 0.57));
    const badgeH = isMobile ? 13 : 15;

    const computeExactRect = (zLow: number, zHigh: number) => {
      const cTop = Math.max(chartTop, Math.min(chartBottom, rawGetY(zHigh)));
      const cBot = Math.max(chartTop, Math.min(chartBottom, rawGetY(zLow)));
      const span = Math.max(0, cBot - cTop);
      const midY = (cTop + cBot) / 2;
      const boxHeight = Math.max(2, span);
      const topY = span < 2 ? Math.max(chartTop, Math.min(chartBottom - 2, midY - 1)) : cTop;
      return { topY, botY: topY + boxHeight, midY, boxHeight };
    };

    if (fvgBounds && fvgBounds.high > fvgBounds.low) {
      const originIdx = findOrigin(fvgBounds.low, fvgBounds.high, "FVG", isBullishSetup);
      const originX = chartLeft + (originIdx + 0.5) * candleSpacing;
      const rect = computeExactRect(fvgBounds.low, fvgBounds.high);
      const title = isMobile ? (s5Pass ? "S5 FVG" : "FVG") : s5Pass ? "S5 RETEST FVG" : s4Pass ? "S4 FVG" : "FVG";
      const sub = `${fmtP(fvgBounds.low)}-${fmtP(fvgBounds.high)}`;
      list.push({
        id: "fvg-primary",
        low: fvgBounds.low,
        high: fvgBounds.high,
        originIdx,
        originX,
        topY: rect.topY,
        botY: rect.botY,
        midY: rect.midY,
        boxHeight: rect.boxHeight,
        boxWidth: Math.max(candleSpacing * 2, candlePlotRight - originX),
        badgeX: zonePillX,
        badgeY: Math.min(chartBottom - badgeH - 2, Math.max(chartTop + 2, rect.midY - badgeH / 2)),
        badgeWidth: zonePillW,
        badgeHeight: badgeH,
        badgeBg: s5Pass ? "#064e3b" : s4Pass ? "#134e4a" : "#0b1120",
        badgeStroke: s5Pass ? "#10b981" : s4Pass ? "#14b8a6" : isBullishSetup ? "#10b981" : "#f43f5e",
        badgeTextColor: "#ffffff",
        boxFill: "url(#fvgGradientZone)",
        boxStroke: s5Pass ? "#10b981" : s4Pass ? "#14b8a6" : isBullishSetup ? "#10b981" : "#f43f5e",
        strokeDash: s5Pass ? "none" : "4 4",
        strokeWidth: s5Pass ? 2.2 : 1.4,
        glowFilter: s5Pass ? "url(#glowGreen)" : undefined,
        badgeTitle: title,
        badgeSub: sub,
        isPrimaryFvg: true,
        typeKey: "FVG",
      });
    }

    parsedActiveZones.forEach((z, idx) => {
      if (list.length >= 12) return;
      const isOB = z.type.toUpperCase().includes("OB");
      const isBreaker = z.type.toUpperCase().includes("BREAKER");
      const isIFVG = z.type.toUpperCase().includes("IFVG");
      if (!isOB && !isBreaker && !isIFVG && fvgBounds && Math.abs(fvgBounds.low - z.low) < dupTol && Math.abs(fvgBounds.high - z.high) < dupTol) {
        return;
      }

      const originIdx = findOrigin(z.low, z.high, z.type, z.isBullish);
      const originX = chartLeft + (originIdx + 0.5) * candleSpacing;
      const rect = computeExactRect(z.low, z.high);

      let boxFill = "rgba(6, 182, 212, 0.10)";
      let boxStroke = "#06b6d4";
      let badgeBg = "#082f49";
      let badgeStroke = "#22d3ee";
      let strokeDash = "4 3";
      let strokeWidth = 1.2;
      if (isOB) {
        boxFill = z.isBullish ? "rgba(59, 130, 246, 0.11)" : "rgba(168, 85, 247, 0.11)";
        boxStroke = z.isBullish ? "#3b82f6" : "#a855f7";
        badgeBg = z.isBullish ? "#0f172a" : "#2e1065";
        badgeStroke = z.isBullish ? "#60a5fa" : "#c084fc";
        strokeDash = "none";
        strokeWidth = 1.3;
      } else if (isBreaker) {
        boxFill = "rgba(245, 158, 11, 0.11)";
        boxStroke = "#f59e0b";
        badgeBg = "#271406";
        badgeStroke = "#fbbf24";
        strokeDash = "5 3";
        strokeWidth = 1.3;
      } else if (isIFVG) {
        boxFill = "rgba(6, 182, 212, 0.10)";
        boxStroke = "#06b6d4";
        badgeBg = "#082f49";
        badgeStroke = "#22d3ee";
        strokeDash = "3 3";
      }

      const shortName = isOB
        ? z.isBullish ? "BULL OB" : "BEAR OB"
        : isBreaker
        ? "BREAKER"
        : isIFVG
        ? "iFVG"
        : z.isBullish ? "BULL FVG" : "BEAR FVG";

      const subStr = `${fmtP(z.low)}-${fmtP(z.high)}`;

      list.push({
        id: `pz-${idx}`,
        low: z.low,
        high: z.high,
        originIdx,
        originX,
        topY: rect.topY,
        botY: rect.botY,
        midY: rect.midY,
        boxHeight: rect.boxHeight,
        boxWidth: Math.max(candleSpacing * 2, candlePlotRight - originX),
        badgeX: zonePillX,
        badgeY: Math.min(chartBottom - badgeH - 2, Math.max(chartTop + 2, rect.midY - badgeH / 2)),
        badgeWidth: zonePillW,
        badgeHeight: badgeH,
        badgeBg,
        badgeStroke,
        badgeTextColor: z.isBullish && isOB ? "#93c5fd" : isOB ? "#e9d5ff" : isBreaker ? "#fde68a" : "#a5f3fc",
        boxFill,
        boxStroke,
        strokeDash,
        strokeWidth,
        badgeTitle: shortName,
        badgeSub: subStr,
        isPrimaryFvg: false,
        typeKey: isIFVG ? "IFVG" : isBreaker ? "BREAKER" : isOB ? "OB" : "FVG",
      });
    });

    // Strictly include ONLY zones intersecting visible [minPrice, maxPrice] — never clamp out-of-range iFVG/zones onto chart edge!
    const inView = list.filter((z) => z.high > minPrice && z.low < maxPrice);
    inView.sort((a, b) => {
      if (a.isPrimaryFvg !== b.isPrimaryFvg) return a.isPrimaryFvg ? -1 : 1;
      const prio = (k: string) => (k === "IFVG" ? 3 : k === "FVG" ? 2 : k === "BREAKER" ? 1 : 0);
      if (prio(a.typeKey) !== prio(b.typeKey)) return prio(b.typeKey) - prio(a.typeKey);
      const da = Math.abs((a.low + a.high) / 2 - (livePrice || scaleRef));
      const db = Math.abs((b.low + b.high) / 2 - (livePrice || scaleRef));
      return da - db;
    });
    const deduped: typeof list = [];
    const maxZones = isMobile ? 4 : 6;
    for (const z of inView) {
      if (deduped.length >= maxZones) break;
      const overlapsExisting = deduped.some((k) => {
        const inter = Math.max(0, Math.min(z.botY, k.botY) - Math.max(z.topY, k.topY));
        const minSpan = Math.max(2, Math.min(z.boxHeight, k.boxHeight));
        return inter / minSpan > 0.65;
      });
      if (!overlapsExisting) deduped.push(z);
    }
    return deduped;
  }, [candles, candleMilestones, fvgBounds, parsedActiveZones, chartLeft, candlePlotRight, zoneGutterWidth, chartTop, chartBottom, candleSpacing, isMobile, isBullishSetup, s4Pass, s5Pass, dupTol, digits, minPrice, maxPrice, priceRange, plotHeight, scaleRef, livePrice]);

  // Exact-Y Dual-Track Right Gutter (ZERO fake Y displacement: every Zone Pill & Fib Tag sits at its TRUE price coordinate!)
  const gutterAnnotations = useMemo(() => {
    const pillH = isMobile ? 13 : 15;
    const minZoneGap = pillH + 2;
    const zonePillX = candlePlotRight + 4;
    const zonePillW = isMobile ? Math.max(60, Math.round(zoneGutterWidth * 0.58)) : Math.max(96, Math.round(zoneGutterWidth * 0.57));
    const fibPillX = zonePillX + zonePillW + 4;
    const fibPillW = Math.max(36, chartRight - fibPillX - 3);
    const fibH = isMobile ? 12 : 13;

    interface ExactZonePill {
      id: string;
      exactY: number;
      bg: string;
      stroke: string;
      textCol: string;
      text: string;
      zoneRef: (typeof renderedSmcZones)[0];
    }

    const zonePills: ExactZonePill[] = [];
    for (const z of renderedSmcZones) {
      const exactY = z.midY;
      if (exactY < chartTop + pillH / 2 + 1 || exactY > chartBottom - pillH / 2 - 1) continue;
      // Keep ONLY highest-priority pill inside each Y band — never push a price pill to a wrong price coordinate!
      if (zonePills.some((p) => Math.abs(p.exactY - exactY) < minZoneGap)) continue;
      zonePills.push({
        id: `gz-${z.id}`,
        exactY,
        bg: z.badgeBg,
        stroke: z.badgeStroke,
        textCol: z.isPrimaryFvg ? "#ffffff" : z.badgeTextColor,
        text: isMobile ? `${z.badgeTitle} ${fmtP((z.low + z.high) / 2)}` : `${z.badgeTitle} ${z.badgeSub}`,
        zoneRef: z,
      });
    }

    interface ExactFibPill {
      id: string;
      exactY: number;
      col: string;
      text: string;
    }
    const fibPills: ExactFibPill[] = [];
    if (fibOverlay) {
      const fibDefs = [
        { key: "702", short: "70.2%", full: "70.2%", p: fibOverlay.p702, col: "#f59e0b" },
        { key: "50", short: "50%", full: "50% EQ", p: fibOverlay.p50, col: "#c084fc" },
        { key: "618", short: "61.8%", full: "61.8%", p: fibOverlay.p618, col: "#a855f7" },
        { key: "786", short: "78.6%", full: "78.6%", p: fibOverlay.p786, col: "#a855f7" },
      ];
      for (const f of fibDefs) {
        if (f.p <= minPrice || f.p >= maxPrice) continue;
        const exactY = rawGetY(f.p);
        if (exactY < chartTop + fibH / 2 + 1 || exactY > chartBottom - fibH / 2 - 1) continue;
        if (fibPills.some((p) => Math.abs(p.exactY - exactY) < fibH + 2)) continue;
        fibPills.push({
          id: `gf-${f.key}`,
          exactY,
          col: f.col,
          text: isMobile ? f.short : `${f.full} ${fmtP(f.p)}`,
        });
      }
    }

    return { zonePills, fibPills, zonePillX, zonePillW, pillH, fibPillX, fibPillW, fibH };
  }, [renderedSmcZones, fibOverlay, candlePlotRight, zoneGutterWidth, chartRight, chartTop, chartBottom, isMobile, digits, minPrice, maxPrice, priceRange, plotHeight]);

  const tagHeight = isMobile ? 15 : 18;
  const minTagGap = tagHeight + 2;

  const stackedTags = useMemo(() => {
    const list: Array<{ id: string; price: number; targetY: number; renderedY: number; bgFill: string; borderStroke: string; textColor: string; fontSize: string; label: string; priority: number }> = [];

    list.push({
      id: "live",
      price: livePrice,
      targetY: getY(livePrice),
      renderedY: getY(livePrice),
      bgFill: "#ffffff",
      borderStroke: "#94a3b8",
      textColor: "#000000",
      fontSize: isMobile ? "8.5" : "10.5",
      label: `LIVE $${fmtP(livePrice)}`,
      priority: 100,
    });

    if (showEntryLevel && effectiveEntryPrice > 0 && (isTradeActive || Math.abs(effectiveEntryPrice - livePrice) > scaleRef * 0.0005)) {
      list.push({
        id: "entry",
        price: effectiveEntryPrice,
        targetY: getY(effectiveEntryPrice),
        renderedY: getY(effectiveEntryPrice),
        bgFill: "#0284c7",
        borderStroke: "#38bdf8",
        textColor: "#ffffff",
        fontSize: isMobile ? "8" : "9.5",
        label: `ENTRY $${fmtP(effectiveEntryPrice)}`,
        priority: 92,
      });
    }

    if (swingStructure.chochLvl > 0) {
      list.push({
        id: "choch",
        price: swingStructure.chochLvl,
        targetY: getY(swingStructure.chochLvl),
        renderedY: getY(swingStructure.chochLvl),
        bgFill: s3Pass ? "#d97706" : "#78350f",
        borderStroke: s3Pass ? "#fde68a" : "#d97706",
        textColor: "#ffffff",
        fontSize: isMobile ? "7.8" : "9.5",
        label: `CHOCH $${fmtP(swingStructure.chochLvl)}`,
        priority: 95,
      });
    }

    if (showSlLevel && effectiveSlPrice > 0) {
      const isBe = isTradeActive && Math.abs(effectiveSlPrice - effectiveEntryPrice) <= effectiveEntryPrice * 0.002;
      list.push({
        id: "sl",
        price: effectiveSlPrice,
        targetY: getY(effectiveSlPrice),
        renderedY: getY(effectiveSlPrice),
        bgFill: isTradeActive ? "#dc2626" : "#7f1d1d",
        borderStroke: isTradeActive ? "#fca5a5" : "#b91c1c",
        textColor: "#ffffff",
        fontSize: isMobile ? "8" : "9.5",
        label: isBe ? `BE $${fmtP(effectiveSlPrice)}` : `SL $${fmtP(effectiveSlPrice)}`,
        priority: 88,
      });
    }

    if (showTpLevel && effectiveTpPrice > 0) {
      const hasDistinctTp1 = effectiveTp1Price > 0 && Math.abs(effectiveTpPrice - effectiveTp1Price) >= scaleRef * 0.0005;
      if (hasDistinctTp1) {
        list.push({
          id: "tp1",
          price: effectiveTp1Price,
          targetY: getY(effectiveTp1Price),
          renderedY: getY(effectiveTp1Price),
          bgFill: "#047857",
          borderStroke: "#34d399",
          textColor: "#ffffff",
          fontSize: isMobile ? "7.6" : "9",
          label: `TP1 $${fmtP(effectiveTp1Price)}`,
          priority: 85,
        });
      }
      list.push({
        id: "tp2",
        price: effectiveTpPrice,
        targetY: getY(effectiveTpPrice),
        renderedY: getY(effectiveTpPrice),
        bgFill: isTradeActive ? "#059669" : "#064e3b",
        borderStroke: isTradeActive ? "#6ee7b7" : "#059669",
        textColor: "#ffffff",
        fontSize: isMobile ? "8" : "9.5",
        label: hasDistinctTp1 ? `TP2 $${fmtP(effectiveTpPrice)}` : `TP $${fmtP(effectiveTpPrice)}`,
        priority: 86,
      });
    }

    if (swingStructure.swingHigh > 0 && !list.some((t) => Math.abs(t.targetY - getY(swingStructure.swingHigh)) < minTagGap)) {
      const swept = s2Pass && isBearishSetup;
      list.push({
        id: "swHi",
        price: swingStructure.swingHigh,
        targetY: getY(swingStructure.swingHigh),
        renderedY: getY(swingStructure.swingHigh),
        bgFill: swept ? "#0891b2" : "#164e63",
        borderStroke: swept ? "#a5f3fc" : "#0891b2",
        textColor: "#ffffff",
        fontSize: isMobile ? "7.6" : "9",
        label: `${swept ? "SWEPT" : "SW HI"} $${fmtP(swingStructure.swingHigh)}`,
        priority: 50,
      });
    }

    if (swingStructure.swingLow > 0 && !list.some((t) => Math.abs(t.targetY - getY(swingStructure.swingLow)) < minTagGap)) {
      const swept = s2Pass && isBullishSetup;
      list.push({
        id: "swLo",
        price: swingStructure.swingLow,
        targetY: getY(swingStructure.swingLow),
        renderedY: getY(swingStructure.swingLow),
        bgFill: swept ? "#0891b2" : "#164e63",
        borderStroke: swept ? "#a5f3fc" : "#0891b2",
        textColor: "#ffffff",
        fontSize: isMobile ? "7.6" : "9",
        label: `${swept ? "SWEPT" : "SW LO"} $${fmtP(swingStructure.swingLow)}`,
        priority: 50,
      });
    }

    list.sort((a, b) => a.targetY - b.targetY);
    for (let i = 1; i < list.length; i++) {
      if (list[i]!.renderedY < list[i - 1]!.renderedY + minTagGap) {
        list[i]!.renderedY = list[i - 1]!.renderedY + minTagGap;
      }
    }
    const botLimit = chartBottom - tagHeight / 2 - 2;
    const topLimit = chartTop + tagHeight / 2 + 2;
    if (list.length > 0 && list[list.length - 1]!.renderedY > botLimit) {
      const ov = list[list.length - 1]!.renderedY - botLimit;
      list.forEach((t) => (t.renderedY -= ov));
    }
    if (list.length > 0 && list[0]!.renderedY < topLimit) {
      const un = topLimit - list[0]!.renderedY;
      list.forEach((t) => (t.renderedY += un));
    }
    return list;
  }, [livePrice, showEntryLevel, effectiveEntryPrice, showSlLevel, effectiveSlPrice, showTpLevel, effectiveTpPrice, effectiveTp1Price, swingStructure, s2Pass, s3Pass, isTradeActive, isBullishSetup, isBearishSetup, isMobile, tagHeight, minTagGap, chartTop, chartBottom, digits, scaleRef]);

  const gridTicks = useMemo(() => {
    const ticks = [];
    const step = priceRange / 5;
    for (let i = 0; i <= 5; i++) {
      const p = minPrice + step * i;
      ticks.push({ price: p, y: getY(p) });
    }
    return ticks;
  }, [minPrice, priceRange]);

  const cursorPrice = useMemo(() => {
    if (!mousePos || mousePos.y < chartTop || mousePos.y > chartBottom) return null;
    return minPrice + ((chartBottom - mousePos.y) / plotHeight) * priceRange;
  }, [mousePos, minPrice, priceRange, plotHeight, chartTop, chartBottom]);

  const hoveredZone = useMemo(() => {
    if (!mousePos || mousePos.y < chartTop || mousePos.y > chartBottom || mousePos.x < chartLeft || mousePos.x > chartRight) {
      return null;
    }
    const matches = renderedSmcZones.filter((z) => {
      const inBox = mousePos.x >= z.originX && mousePos.x <= candlePlotRight && mousePos.y >= z.topY - 2 && mousePos.y <= z.botY + 2;
      const inPill =
        mousePos.x >= gutterAnnotations.zonePillX &&
        mousePos.x <= gutterAnnotations.zonePillX + gutterAnnotations.zonePillW &&
        Math.abs(mousePos.y - z.midY) <= gutterAnnotations.pillH / 2 + 2;
      return inBox || inPill;
    });
    if (matches.length === 0) return null;
    matches.sort((a, b) => a.boxHeight - b.boxHeight);
    return matches[0]!;
  }, [mousePos, renderedSmcZones, gutterAnnotations, chartLeft, chartRight, candlePlotRight, chartTop, chartBottom]);

  const updatePointerAtClient = (clientX: number, clientY: number, svgEl: SVGSVGElement) => {
    const rect = svgEl.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * svgWidth;
    const y = ((clientY - rect.top) / rect.height) * svgHeight;
    setMousePos({ x, y });
    if (x >= chartLeft && x <= candlePlotRight) {
      const idx = Math.floor((x - chartLeft) / candleSpacing);
      setHoveredCandle(candles[idx] ?? null);
    } else {
      setHoveredCandle(null);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    updatePointerAtClient(e.clientX, e.clientY, e.currentTarget);
  };

  const handleTouchMove = (e: React.TouchEvent<SVGSVGElement>) => {
    if (e.touches && e.touches.length > 0) {
      updatePointerAtClient(e.touches[0]!.clientX, e.touches[0]!.clientY, e.currentTarget);
    }
  };

  const handleMouseLeave = () => {
    setMousePos(null);
    setHoveredCandle(null);
  };

  const hasDistinctTp1Ui = effectiveTp1Price > 0 && Math.abs(effectiveTpPrice - effectiveTp1Price) >= scaleRef * 0.0005;

  return (
    <div className="w-full space-y-4 font-sans select-none">
      {/* 1. MASTER CRYPTO FUTURES SMC HUD */}
      <div
        className={cn(
          "px-4 py-3 rounded-xl border transition-all duration-300 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-xl",
          isTradeActive
            ? "bg-emerald-950/40 border-emerald-500 text-emerald-100 shadow-[0_0_24px_rgba(16,185,129,0.3)]"
            : s1Pass
            ? "bg-[#101726] border-indigo-500/50 text-indigo-100"
            : "bg-[#0b0e14] border-zinc-800 text-zinc-300"
        )}
      >
        <div className="flex items-center gap-3">
          <div
            className={cn(
              "w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shadow-md shrink-0",
              isTradeActive ? "bg-emerald-500 text-black animate-pulse" : s1Pass ? "bg-amber-500 text-black" : "bg-zinc-800 text-zinc-300"
            )}
          >
            {isTradeActive ? <Zap className="w-5 h-5 text-black" /> : <Activity className="w-5 h-5" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-black uppercase tracking-wider text-white">
                {isTradeActive
                  ? `⚡ FUTURES ${tradeDirection === "BUY" ? "LONG" : "SHORT"} ACTIVE @ $${fmtP(entryPrice)}`
                  : s1Pass
                  ? `🔍 ${symbol} SETUP SCANNING — ${Math.min(totalSteps, passedCount)} / ${totalSteps} SMC STEPS`
                  : `⚪ ${symbol} ORDER FLOW MONITORING`}
              </span>
              <Badge variant="outline" className="font-mono text-[10px] px-2 py-0.5 bg-sky-500/15 text-sky-300 border-sky-500/40">
                {accountMode === "PERSONAL" ? `PERSONAL ${leverage}x` : `BLUE GUARDIAN ${leverage}x`}
              </Badge>
              {qualityScore > 0 && (
                <Badge variant="outline" className="font-mono text-[10px] px-2 py-0.5 bg-amber-500/15 text-amber-300 border-amber-500/40 font-bold">
                  Q:{qualityScore.toFixed(0)}/100 · {poiKind}
                </Badge>
              )}
            </div>
            <p className="text-xs text-zinc-300 mt-0.5">
              {isTradeActive
                ? `${tradeDirection === "BUY" ? "LONG" : "SHORT"} ${symbol} | SL: $${fmtP(slPrice)} | ${
                    hasDistinctTp1Ui ? `TP1: $${fmtP(effectiveTp1Price)} (${effectiveRrr1}R) · TP2: $${fmtP(tpPrice)} (${effectiveRrr}R)` : `TP: $${fmtP(tpPrice)} (${effectiveRrr}R)`
                  } ${hasActivePosition && activePosition.profit !== undefined ? `| Float: ${formatUsdt(activePosition.profit, true)}` : ""}`
                : !s1Pass
                ? "Step 1 PENDING ⚪: M15 Market Structure Neutral (Waiting for HH/HL or LH/LL)"
                : !s2Pass
                ? "Step 1 PASS 🟢 — Step 2 PENDING ⚪: Waiting for M5 Liquidity Sweep wick"
                : !s3Pass
                ? `Step 1-2 PASS 🟢 — Step 3 PENDING ⚪: Waiting for ${showM1Mode ? "M1 LTF" : "M5"} CHoCH candle close`
                : !s4Pass
                ? `Step 1-3 PASS 🟢 — Step 4 PENDING ⚪: Waiting for ${showM1Mode ? "M1" : "M5"} Displacement FVG / Order Block`
                : !closedRejectPass
                ? `Step 1-4 PASS 🟢 — Step 5 PENDING ⚪: Waiting for Closed ${showM1Mode ? "M1" : "M5"} POI Retest (≥50% OTE) + Rejection`
                : showM1Mode
                ? !slTpPass
                  ? `Step 1-5 PASS 🟢 — Step 6 PENDING ⚪: Verifying M1 Sweep SL (≥0.35%) & Dual M15 Targets`
                  : "Steps 1-6 VERIFIED 🟢 — Pure M1 LTF Institutional SMC Aligned!"
                : !s8Pass
                ? "Step 1-5 PASS 🟢 — Step 6 PENDING 🔴: Structural SL Guard (≥0.50% Floor / Liquidation Cap)"
                : !s9Pass
                ? "Step 1-6 PASS 🟢 — Step 7 BLOCKED 🔴: No Unbroken M15 Target ≥ 1.35R / ≤ 4.5R"
                : "Steps 1-7 VERIFIED 🟢 — Pure M5 Institutional SMC Aligned!"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-end md:self-center font-mono text-xs">
          <div className="px-3 py-1 rounded bg-zinc-900 border border-zinc-700 text-white font-bold shadow-sm">
            Binance Futures: <span className="text-emerald-400 font-black">${fmtP(livePrice)}</span>
          </div>
          {sweepPrice > 0 && (
            <div className="px-3 py-1 rounded bg-cyan-950 border border-cyan-500 text-cyan-300 font-bold">
              Sweep: ${fmtP(sweepPrice)}
            </div>
          )}
          {swingStructure.chochLvl > 0 && (
            <div className={cn("px-3 py-1 rounded border font-bold", s3Pass ? "bg-amber-950 border-amber-400 text-amber-200" : "bg-amber-950/60 border-amber-600/60 text-amber-300")}>
              {s3Pass ? "CHoCH" : s2Pass ? "CHoCH Trigger" : "CHoCH Lvl"}: ${fmtP(swingStructure.chochLvl)}
            </div>
          )}
          {isTradeActive ? (
            <>
              <div className="px-3 py-1 rounded font-black text-xs font-mono border bg-sky-950 border-sky-400 text-sky-200">
                Entry: ${fmtP(entryPrice)}
              </div>
              <div className="px-3 py-1 rounded font-black text-xs font-mono border bg-rose-950 border-rose-500 text-rose-200">
                SL: ${fmtP(slPrice)}
              </div>
              {hasDistinctTp1Ui && (
                <div className="px-3 py-1 rounded font-black text-xs font-mono border bg-emerald-950 border-emerald-400 text-emerald-200">
                  TP1: ${fmtP(effectiveTp1Price)} ({effectiveRrr1}R)
                </div>
              )}
              <div className="px-3 py-1 rounded font-black text-xs font-mono border bg-emerald-950 border-emerald-500 text-emerald-200">
                {hasDistinctTp1Ui ? `TP2: $${fmtP(tpPrice)} (${effectiveRrr}R)` : `TP: $${fmtP(tpPrice)} (${effectiveRrr}R)`}
              </div>
            </>
          ) : (
            <div className="px-3 py-1 rounded font-bold text-xs font-mono border bg-zinc-900/70 border-zinc-700 text-zinc-400">
              Entry / SL / TP1-TP2: Waiting {totalSteps}/{totalSteps} ({Math.min(totalSteps, passedCount)}/{totalSteps})
            </div>
          )}
        </div>
      </div>

      {/* 2. CHART MODE SWITCH & ZOOM */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center sm:gap-2">
          <Button
            size="sm"
            variant={activeTab === "smc" ? "default" : "outline"}
            className={cn("h-8 px-3 text-xs font-mono font-bold", activeTab === "smc" ? "bg-emerald-600 text-white" : "bg-zinc-900 border-zinc-700 text-zinc-300")}
            onClick={() => setActiveTab("smc")}
          >
            <BarChart2 className="w-3.5 h-3.5 mr-1.5" /> 🎯 Pure SMC Canvas ({symbol})
          </Button>
          <Button
            size="sm"
            variant={activeTab === "tv" ? "default" : "outline"}
            className={cn("h-8 px-3 text-xs font-mono font-bold", activeTab === "tv" ? "bg-indigo-600 text-white" : "bg-zinc-900 border-zinc-700 text-zinc-300")}
            onClick={() => setActiveTab("tv")}
          >
            <Tv className="w-3.5 h-3.5 mr-1.5" /> 📈 TradingView Live (PKT)
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-1 gap-1">
            <Button
              size="sm"
              variant={chartTf === "M5" || !m1LtfEnabled ? "default" : "ghost"}
              className={cn("h-7 px-2.5 text-[11px] font-mono font-bold", (chartTf === "M5" || !m1LtfEnabled) ? "bg-cyan-600 text-white" : "text-zinc-300")}
              onClick={() => setChartTf("M5")}
            >
              M5 {!m1LtfEnabled && "(M15 Bias)"}
            </Button>
            {m1LtfEnabled && (
              <Button
                size="sm"
                variant={chartTf === "M1" ? "default" : "ghost"}
                disabled={activeTab === "smc" && !hasM1Candles}
                title={hasM1Candles ? "View M1 LTF Execution Refinement Candles" : "M1 LTF candles load when S1+S2 pass or coin is pinned"}
                className={cn("h-7 px-2.5 text-[11px] font-mono font-bold gap-1", chartTf === "M1" ? "bg-violet-600 text-white" : "text-zinc-300")}
                onClick={() => setChartTf("M1")}
              >
                M1
                {isM1Active && <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />}
              </Button>
            )}
          </div>
          {activeTab === "smc" && (
            <div className="flex items-center gap-1.5 bg-zinc-900 border border-zinc-800 rounded-lg p-1">
              <span className="text-xs font-mono font-bold text-zinc-300 px-2">Zoom: {Math.round(zoomLevel * 100)}%</span>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setZoomLevel((z) => Math.min(3.5, Number((z + 0.35).toFixed(2))))}>
                <ZoomIn className="w-4 h-4" />
              </Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setZoomLevel((z) => Math.max(0.4, Number((z - 0.35).toFixed(2))))}>
                <ZoomOut className="w-4 h-4" />
              </Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setZoomLevel(1.0)}>
                <RotateCcw className="w-3.5 h-3.5" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* 3. MAIN INTERACTIVE CHART CONTAINER */}
      <div ref={containerRef} className="relative w-full bg-[#070a12] border border-zinc-800 rounded-xl overflow-hidden shadow-2xl">
        {/* TOP 6/7-STEP FOREX-ALIGNED SEQUENCE STRIP */}
        <div className="px-3 py-2.5 bg-[#090d18] border-b border-zinc-800 text-xs font-mono space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-bold text-white flex items-center gap-1.5 text-xs">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                {symbol} PERPETUAL{" "}
                <span className="text-zinc-400 font-normal">
                  {showM1Mode ? "Pure 6-Step M1 LTF Sequence" : "Pure 7-Step SMC Sequence"}
                </span>
              </span>
              <Badge variant="outline" className={cn("text-[10px] px-2 py-0.5 font-bold", s1Pass && isM15Bullish ? "bg-emerald-500/20 text-emerald-300 border-emerald-500" : s1Pass && isM15Bearish ? "bg-rose-500/20 text-rose-300 border-rose-500" : "bg-zinc-800 text-zinc-300 border-zinc-700")}>
                M15 Bias: {rawM15Bias}
              </Badge>
              <Badge
                variant="outline"
                className={cn("text-[10px] px-2 py-0.5 font-bold", isM1Active ? "bg-violet-500/20 text-violet-300 border-violet-500" : "bg-cyan-500/20 text-cyan-300 border-cyan-500")}
              >
                {realCandles && realCandles.length >= 8
                  ? wantM1
                    ? "⚡ BINANCE M1 LTF LIVE"
                    : isM1Active
                    ? "⚡ BINANCE M5 + M1 LTF"
                    : "⚡ BINANCE M5 LIVE"
                  : "⏳ CONNECTING BINANCE"}
              </Badge>
              {retraceRatio > 0 && (
                <Badge variant="outline" className="text-[10px] px-2 py-0.5 font-bold bg-purple-500/15 text-purple-300 border-purple-500/40">
                  Fib {(retraceRatio * 100).toFixed(0)}% OTE
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <span className="text-zinc-400 font-bold hidden sm:inline">
                {showM1Mode ? "M1 LTF Progress:" : "M5 SMC Progress:"}
              </span>
              <span className="font-black px-2 py-0.5 rounded bg-zinc-800 text-emerald-400 border border-zinc-700 text-[11px]">
                {isTradeActive ? "FUTURES TRADE ACTIVE 🟢" : `${Math.min(totalSteps, passedCount)} / ${totalSteps} Steps Verified`}
              </span>
            </div>
          </div>

          <div className={cn("grid grid-cols-3 gap-1.5", showM1Mode ? "sm:grid-cols-6" : "sm:grid-cols-7")}>
            {(showM1Mode
              ? [
                  {
                    title: "1. M15 Bias",
                    val: s1Pass ? (isM15Bullish ? "BULL 🟢" : "BEAR 🔴") : "NEUT ⚪",
                    cls:
                      s1Pass && isM15Bullish
                        ? "bg-emerald-950/80 border-emerald-400 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.25)]"
                        : s1Pass && isM15Bearish
                        ? "bg-rose-950/80 border-rose-500 text-rose-200 shadow-[0_0_10px_rgba(244,63,94,0.25)]"
                        : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "2. M5 Sweep",
                    val: s2Pass ? "PASS 🟢" : s1Pass ? "SCAN ⏳" : "WAIT ⚪",
                    cls: s2Pass
                      ? "bg-cyan-950/80 border-cyan-400 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.25)]"
                      : s1Pass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "3. M1 CHoCH",
                    val: s3Pass ? "PASS 🟢" : s2Pass ? "SCAN ⏳" : "WAIT ⚪",
                    cls: s3Pass
                      ? "bg-amber-950/80 border-amber-400 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.25)]"
                      : s2Pass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "4. M1 POI",
                    val: s4Pass ? "PASS 🟢" : s3Pass ? "SCAN ⏳" : "WAIT ⚪",
                    cls: s4Pass
                      ? "bg-teal-950/80 border-teal-400 text-teal-200 shadow-[0_0_10px_rgba(20,184,166,0.25)]"
                      : s3Pass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "5. M1 OTE/Rej",
                    val: closedRejectPass ? "PASS 🟢" : closedRejectFail ? "FAIL 🔴" : s4Pass ? "WAIT ⏳" : "WAIT ⚪",
                    cls: closedRejectPass
                      ? "bg-emerald-950/80 border-emerald-400 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.25)]"
                      : closedRejectFail
                      ? "bg-rose-950/80 border-rose-500 text-rose-200"
                      : s4Pass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "6. SL & TP1/2",
                    val: slTpFail ? "FAIL 🔴" : slTpPass ? "LOCK 🟢" : "WAIT ⚪",
                    cls: slTpFail
                      ? "bg-rose-950/80 border-rose-500 text-rose-200"
                      : slTpPass
                      ? "bg-emerald-950/80 border-emerald-400 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.25)]"
                      : closedRejectPass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                ]
              : [
                  {
                    title: "1. M15 Bias",
                    val: s1Pass ? (isM15Bullish ? "BULL 🟢" : "BEAR 🔴") : "NEUT ⚪",
                    cls:
                      s1Pass && isM15Bullish
                        ? "bg-emerald-950/80 border-emerald-400 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.25)]"
                        : s1Pass && isM15Bearish
                        ? "bg-rose-950/80 border-rose-500 text-rose-200 shadow-[0_0_10px_rgba(244,63,94,0.25)]"
                        : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "2. M5 Sweep",
                    val: s2Pass ? "PASS 🟢" : s1Pass ? "SCAN ⏳" : "WAIT ⚪",
                    cls: s2Pass
                      ? "bg-cyan-950/80 border-cyan-400 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.25)]"
                      : s1Pass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "3. M5 CHoCH",
                    val: s3Pass ? "PASS 🟢" : s2Pass ? "SCAN ⏳" : "WAIT ⚪",
                    cls: s3Pass
                      ? "bg-amber-950/80 border-amber-400 text-amber-200 shadow-[0_0_10px_rgba(245,158,11,0.25)]"
                      : s2Pass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "4. M5 FVG",
                    val: s4Pass ? "PASS 🟢" : s3Pass ? "SCAN ⏳" : "WAIT ⚪",
                    cls: s4Pass
                      ? "bg-teal-950/80 border-teal-400 text-teal-200 shadow-[0_0_10px_rgba(20,184,166,0.25)]"
                      : s3Pass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "5. OTE & Rej",
                    val: closedRejectPass ? "PASS 🟢" : closedRejectFail ? "FAIL 🔴" : s4Pass ? "WAIT ⏳" : "WAIT ⚪",
                    cls: closedRejectPass
                      ? "bg-emerald-950/80 border-emerald-400 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.25)]"
                      : closedRejectFail
                      ? "bg-rose-950/80 border-rose-500 text-rose-200"
                      : s4Pass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "6. SL Guard",
                    val: s8Pass ? "LOCK 🟢" : s8Fail ? "FAIL 🔴" : "WAIT ⚪",
                    cls: s8Fail
                      ? "bg-rose-950/80 border-rose-500 text-rose-200"
                      : s8Pass
                      ? "bg-rose-950/80 border-rose-400 text-rose-200 shadow-[0_0_10px_rgba(244,63,94,0.25)]"
                      : s2Pass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                  {
                    title: "7. Dual TP1/2",
                    val: s9Pass ? "SET 🟢" : s9Fail ? "FAIL 🔴" : "WAIT ⚪",
                    cls: s9Pass
                      ? "bg-emerald-950/80 border-emerald-400 text-emerald-200 shadow-[0_0_10px_rgba(16,185,129,0.25)]"
                      : s9Fail
                      ? "bg-rose-950/80 border-rose-500 text-rose-200"
                      : closedRejectPass
                      ? "bg-amber-950/70 border-amber-400 text-amber-200 animate-pulse"
                      : "bg-slate-900 border-slate-600 text-slate-200",
                  },
                ]
            ).map((st) => (
              <div
                key={st.title}
                className={cn("min-h-[46px] px-1 py-1.5 rounded-lg border-2 flex flex-col items-center justify-center text-center transition-all", st.cls)}
              >
                <div className="text-[10px] leading-none text-slate-300 uppercase font-bold tracking-tight whitespace-nowrap">{st.title}</div>
                <div className="text-[11px] leading-tight font-black whitespace-nowrap mt-1">{st.val}</div>
              </div>
            ))}
          </div>
        </div>

        {activeTab === "tv" ? (
          <TradingViewEmbedded key={`${symbol}_${m1LtfEnabled && chartTf === "M1" ? "M1" : "M5"}`} symbol={symbol} marketType={marketType} interval={m1LtfEnabled && chartTf === "M1" ? "1" : "5"} />
        ) : (
          <>
            <div className="relative w-full h-[410px] sm:h-[475px] touch-pan-y">
              {candles.length === 0 ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-2 font-mono text-xs text-zinc-400 px-4 text-center">
                  <Activity className={cn("h-5 w-5 text-cyan-400", telemetryLoading && "animate-spin")} />
                  <span>
                    {telemetryLoading
                      ? `Fetching live Binance M5 candles for ${symbol}...`
                      : `Waiting for live Binance M5 bars for ${symbol} — try TradingView Live tab or reselect coin.`}
                  </span>
                </div>
              ) : (
                <>
                  <svg
                    viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                    preserveAspectRatio="none"
                    className="w-full h-full cursor-crosshair select-none"
                    onMouseMove={handleMouseMove}
                    onMouseLeave={handleMouseLeave}
                    onTouchStart={handleTouchMove}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleMouseLeave}
                  >
                    <defs>
                      <linearGradient id="fvgGradientZone" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={isBullishSetup ? "#10b981" : "#f43f5e"} stopOpacity="0.24" />
                        <stop offset="100%" stopColor={isBullishSetup ? "#10b981" : "#f43f5e"} stopOpacity="0.06" />
                      </linearGradient>
                      <filter id="glowGreen" x="-20%" y="-20%" width="140%" height="140%">
                        <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#10b981" floodOpacity="0.85" />
                      </filter>
                      <filter id="glowRed" x="-20%" y="-20%" width="140%" height="140%">
                        <feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#ef4444" floodOpacity="0.85" />
                      </filter>
                      <filter id="glowCyan" x="-20%" y="-20%" width="140%" height="140%">
                        <feDropShadow dx="0" dy="0" stdDeviation="2.5" floodColor="#06b6d4" floodOpacity="0.85" />
                      </filter>
                      <filter id="glowAmber" x="-20%" y="-20%" width="140%" height="140%">
                        <feDropShadow dx="0" dy="0" stdDeviation="2.5" floodColor="#f59e0b" floodOpacity="0.85" />
                      </filter>
                    </defs>

                    <rect x={chartRight} y={chartTop} width={svgWidth - chartRight} height={plotHeight} fill="#080c16" />
                    <line x1={chartRight} y1={chartTop} x2={chartRight} y2={chartBottom} stroke="#1e293b" strokeWidth="1.5" />

                    {gridTicks.map((tick, idx) => (
                      <g key={idx}>
                        <line x1={chartLeft} y1={tick.y} x2={chartRight} y2={tick.y} stroke="#1e293b" strokeWidth="1" strokeDasharray="4 4" />
                        <text x={chartRight + (isMobile ? 5 : 10)} y={tick.y + 4} fill="#64748b" fontSize={isMobile ? "9" : "11"} fontFamily="monospace" fontWeight="700">
                          ${fmtP(tick.price)}
                        </text>
                      </g>
                    ))}

                    {/* ══ LAYER 1 (BEHIND CANDLES): Fib OTE Zone, SMC Boxes, Structural & Bracket Lines ══ */}
                    {fibOverlay && (() => {
                      const y50 = getY(fibOverlay.p50);
                      const y786 = getY(fibOverlay.p786);
                      const yTopOte = Math.min(y50, y786);
                      const hOte = Math.max(4, Math.abs(y786 - y50));
                      const fibX1 = chartLeft + (candleMilestones.sweep + 0.5) * candleSpacing;
                      const fibLevelsList = [
                        { r: "50.0% EQ", p: fibOverlay.p50, col: "#c084fc", dash: "4 3" },
                        { r: "61.8%", p: fibOverlay.p618, col: "#a855f7", dash: "2 3" },
                        { r: "70.2% OTE", p: fibOverlay.p702, col: "#f59e0b", dash: "4 3" },
                        { r: "78.6%", p: fibOverlay.p786, col: "#a855f7", dash: "2 3" },
                      ];
                      return (
                        <g pointerEvents="none">
                          <rect
                            x={fibX1}
                            y={yTopOte}
                            width={Math.max(candleSpacing * 2, candlePlotRight - fibX1)}
                            height={hOte}
                            fill="rgba(168, 85, 247, 0.06)"
                            stroke="rgba(168, 85, 247, 0.24)"
                            strokeWidth="0.8"
                            strokeDasharray="3 3"
                          />
                          <line
                            x1={fibX1}
                            y1={getY(fibOverlay.fib100)}
                            x2={Math.min(candlePlotRight - 10, fibX1 + candleSpacing * 10)}
                            y2={getY(fibOverlay.fib0)}
                            stroke="#94a3b8"
                            strokeWidth="1"
                            strokeDasharray="3 4"
                            opacity="0.45"
                          />
                          {fibLevelsList.map((lvl) => {
                            if (lvl.p <= minPrice || lvl.p >= maxPrice) return null;
                            const ly = rawGetY(lvl.p);
                            if (ly < chartTop + 4 || ly > chartBottom - 4) return null;
                            return <line key={lvl.r} x1={fibX1} y1={ly} x2={gutterAnnotations.fibPillX} y2={ly} stroke={lvl.col} strokeWidth="0.9" strokeDasharray={lvl.dash} opacity="0.5" />;
                          })}
                        </g>
                      );
                    })()}

                    {renderedSmcZones.map((zone) => {
                      const originCandle = candles[zone.originIdx];
                      const candleCenterY = originCandle ? getY((originCandle.open + originCandle.close) / 2) : zone.topY;
                      const isHov = hoveredZone?.id === zone.id;
                      return (
                        <g key={`bg-${zone.id}`} pointerEvents="none">
                          <rect
                            x={zone.originX}
                            y={zone.topY}
                            width={zone.boxWidth}
                            height={zone.boxHeight}
                            fill={zone.boxFill}
                            stroke={zone.boxStroke}
                            strokeWidth={isHov ? zone.strokeWidth + 0.9 : zone.strokeWidth}
                            strokeDasharray={zone.strokeDash}
                            opacity={isHov ? 1 : zone.isPrimaryFvg && s5Pass ? 0.94 : 0.78}
                            filter={zone.glowFilter}
                            rx="1.5"
                          />
                          <line
                            x1={zone.originX}
                            y1={Math.min(zone.topY, candleCenterY)}
                            x2={zone.originX}
                            y2={Math.max(zone.botY, candleCenterY)}
                            stroke={zone.boxStroke}
                            strokeWidth="1.2"
                            strokeDasharray="2 2"
                            opacity="0.7"
                          />
                        </g>
                      );
                    })}

                    {swingStructure.swingHigh > 0 && (
                      <line
                        x1={chartLeft}
                        y1={getY(swingStructure.swingHigh)}
                        x2={chartRight}
                        y2={getY(swingStructure.swingHigh)}
                        stroke={s2Pass && isBearishSetup ? "#06b6d4" : "#0891b2"}
                        strokeWidth={s2Pass && isBearishSetup ? 2.4 : 1.4}
                        strokeDasharray={s2Pass && isBearishSetup ? "none" : "6 4"}
                        filter={s2Pass && isBearishSetup ? "url(#glowCyan)" : undefined}
                      />
                    )}
                    {swingStructure.swingLow > 0 && (
                      <line
                        x1={chartLeft}
                        y1={getY(swingStructure.swingLow)}
                        x2={chartRight}
                        y2={getY(swingStructure.swingLow)}
                        stroke={s2Pass && isBullishSetup ? "#06b6d4" : "#0891b2"}
                        strokeWidth={s2Pass && isBullishSetup ? 2.4 : 1.4}
                        strokeDasharray={s2Pass && isBullishSetup ? "none" : "6 4"}
                        filter={s2Pass && isBullishSetup ? "url(#glowCyan)" : undefined}
                      />
                    )}

                    {marketStructure.bosMarkers.map((bos, bIdx) => (
                      <line
                        key={`bos-ln-${bIdx}`}
                        x1={bos.x1}
                        y1={bos.y}
                        x2={bos.x2}
                        y2={bos.y}
                        stroke={bos.isBull ? "#60a5fa" : "#f472b6"}
                        strokeWidth="1.4"
                        strokeDasharray="3 3"
                        opacity="0.88"
                      />
                    ))}

                    {swingStructure.chochLvl > 0 && (
                      <line
                        x1={chartLeft}
                        y1={getY(swingStructure.chochLvl)}
                        x2={chartRight}
                        y2={getY(swingStructure.chochLvl)}
                        stroke={s3Pass ? "#f59e0b" : "#d97706"}
                        strokeWidth={s3Pass ? 2.4 : 1.5}
                        strokeDasharray={s3Pass ? "none" : "6 4"}
                        opacity={s3Pass ? 1 : 0.8}
                        filter={s3Pass ? "url(#glowAmber)" : undefined}
                      />
                    )}

                    {(() => {
                      const entryX = chartLeft + (candleMilestones.entry + 0.5) * candleSpacing;
                      const sweepX = chartLeft + (candleMilestones.sweep + 0.5) * candleSpacing;
                      const chochX = chartLeft + (candleMilestones.choch + 0.5) * candleSpacing;
                      const hasBracket = isTradeActive || (s7Pass && s9Pass);
                      return (
                        <g pointerEvents="none">
                          {hasBracket && effectiveEntryPrice > 0 && effectiveTpPrice > 0 && effectiveSlPrice > 0 && (
                            <>
                              <rect
                                x={entryX}
                                y={Math.min(getY(effectiveEntryPrice), getY(effectiveTpPrice))}
                                width={Math.max(candleSpacing * 2, candlePlotRight - entryX)}
                                height={Math.max(4, Math.abs(getY(effectiveTpPrice) - getY(effectiveEntryPrice)))}
                                fill="rgba(16, 185, 129, 0.08)"
                                stroke="#10b981"
                                strokeWidth="1"
                                strokeDasharray="4 3"
                              />
                              <rect
                                x={entryX}
                                y={Math.min(getY(effectiveEntryPrice), getY(effectiveSlPrice))}
                                width={Math.max(candleSpacing * 2, candlePlotRight - entryX)}
                                height={Math.max(4, Math.abs(getY(effectiveSlPrice) - getY(effectiveEntryPrice)))}
                                fill="rgba(239, 68, 68, 0.08)"
                                stroke="#ef4444"
                                strokeWidth="1"
                                strokeDasharray="4 3"
                              />
                            </>
                          )}
                          {showEntryLevel && effectiveEntryPrice > 0 && (
                            <line x1={hasBracket ? entryX : chartLeft} y1={getY(effectiveEntryPrice)} x2={chartRight} y2={getY(effectiveEntryPrice)} stroke="#38bdf8" strokeWidth="2.3" />
                          )}
                          {showSlLevel && effectiveSlPrice > 0 && (
                            <line x1={s2Pass ? sweepX : chartLeft} y1={getY(effectiveSlPrice)} x2={chartRight} y2={getY(effectiveSlPrice)} stroke="#ef4444" strokeWidth={isTradeActive ? 2.6 : 1.7} strokeDasharray={isTradeActive ? "none" : "5 5"} filter={isTradeActive ? "url(#glowRed)" : undefined} />
                          )}
                          {showTpLevel && hasDistinctTp1Ui && (
                            <line x1={s4Pass ? chochX : chartLeft} y1={getY(effectiveTp1Price)} x2={chartRight} y2={getY(effectiveTp1Price)} stroke="#34d399" strokeWidth={1.6} strokeDasharray="4 3" opacity="0.9" />
                          )}
                          {showTpLevel && effectiveTpPrice > 0 && (
                            <line x1={s4Pass ? chochX : chartLeft} y1={getY(effectiveTpPrice)} x2={chartRight} y2={getY(effectiveTpPrice)} stroke="#10b981" strokeWidth={isTradeActive ? 2.6 : 1.7} strokeDasharray={isTradeActive ? "none" : "5 5"} filter={isTradeActive ? "url(#glowGreen)" : undefined} />
                          )}
                        </g>
                      );
                    })()}

                    {/* ══ LAYER 2: Zigzag Structure, Candlesticks & HH/HL/LH/LL Fractals ══ */}
                    {marketStructure.path && (
                      <path d={marketStructure.path} fill="none" stroke="#818cf8" strokeWidth="2" strokeDasharray="5 3" opacity="0.82" />
                    )}
                    <line x1={chartLeft} y1={getY(livePrice)} x2={chartRight} y2={getY(livePrice)} stroke="#ffffff" strokeWidth="1.5" strokeDasharray="4 3" />

                    {candles.map((c, idx) => {
                      const cx = chartLeft + (idx + 0.5) * candleSpacing;
                      const yHigh = getY(c.high);
                      const yLow = getY(c.low);
                      const yOpen = getY(c.open);
                      const yClose = getY(c.close);
                      const bodyFill = c.isBullish ? "#00c076" : "#ff3b69";
                      const strokeColor = c.isBullish ? "#00e68c" : "#ff5c85";
                      return (
                        <g key={idx}>
                          <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={strokeColor} strokeWidth="1.8" />
                          <rect x={cx - candleBodyWidth / 2} y={Math.min(yOpen, yClose)} width={candleBodyWidth} height={Math.max(3, Math.abs(yClose - yOpen))} fill={bodyFill} stroke={strokeColor} strokeWidth="1.2" rx="1" />
                          {idx % (isMobile ? 5 : 4) === 0 && (
                            <text x={cx} y={chartBottom + (isMobile ? 16 : 20)} fill="#cbd5e1" fontSize={isMobile ? "8.5" : "10"} fontFamily="monospace" fontWeight="700" textAnchor="middle">
                              {c.time}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    {marketStructure.swings.map((swing, sIdx) => {
                      const isBullTag = swing.type === "HH" || swing.type === "HL";
                      const tagY = swing.isHigh ? Math.max(chartTop + 4, swing.y - 18) : Math.min(chartBottom - 18, swing.y + 6);
                      return (
                        <g key={`sw-${sIdx}`} pointerEvents="none">
                          <circle cx={swing.x} cy={swing.y} r="3" fill={isBullTag ? "#10b981" : "#ef4444"} stroke="#ffffff" strokeWidth="1" />
                          <rect x={swing.x - 13} y={tagY} width="26" height="14" rx="3" fill={isBullTag ? "#064e3b" : "#450a0a"} stroke={isBullTag ? "#10b981" : "#ef4444"} />
                          <text x={swing.x} y={tagY + 10} fill={isBullTag ? "#34d399" : "#f87171"} fontSize="8.5" fontFamily="monospace" fontWeight="900" textAnchor="middle">
                            {swing.type}
                          </text>
                        </g>
                      );
                    })}

                    {/* ══ LAYER 3 (EXACT-Y DUAL-TRACK RIGHT GUTTER — ZERO VERTICAL DRIFT ON HOVER) ══ */}
                    <line x1={candlePlotRight} y1={chartTop} x2={candlePlotRight} y2={chartBottom} stroke="#1e293b" strokeWidth="1" strokeDasharray="3 3" opacity="0.7" />
                    <g pointerEvents="none">
                      {gutterAnnotations.zonePills.map((item) => {
                        const isHov = hoveredZone?.id === item.zoneRef.id;
                        return (
                          <g key={item.id}>
                            <line
                              x1={candlePlotRight}
                              y1={item.exactY}
                              x2={gutterAnnotations.zonePillX}
                              y2={item.exactY}
                              stroke={item.stroke}
                              strokeWidth={isHov ? "1.5" : "1"}
                              strokeDasharray="2 2"
                              opacity={isHov ? 1 : 0.75}
                            />
                            <rect
                              x={gutterAnnotations.zonePillX}
                              y={item.exactY - gutterAnnotations.pillH / 2}
                              width={gutterAnnotations.zonePillW}
                              height={gutterAnnotations.pillH}
                              rx="3"
                              fill={item.bg}
                              fillOpacity={0.96}
                              stroke={item.stroke}
                              strokeWidth={isHov ? "1.6" : "1"}
                            />
                            <text
                              x={gutterAnnotations.zonePillX + gutterAnnotations.zonePillW / 2}
                              y={item.exactY + (isMobile ? 2.6 : 3.2)}
                              fill={item.textCol}
                              fontSize={isMobile ? "6.6" : "7.8"}
                              fontFamily="monospace"
                              fontWeight="900"
                              textAnchor="middle"
                            >
                              {item.text}
                            </text>
                          </g>
                        );
                      })}
                      {gutterAnnotations.fibPills.map((item) => (
                        <g key={item.id}>
                          <rect
                            x={gutterAnnotations.fibPillX}
                            y={item.exactY - gutterAnnotations.fibH / 2}
                            width={gutterAnnotations.fibPillW}
                            height={gutterAnnotations.fibH}
                            rx="2.5"
                            fill="#090d16"
                            fillOpacity={0.95}
                            stroke={item.col}
                            strokeWidth="0.85"
                          />
                          <text
                            x={gutterAnnotations.fibPillX + gutterAnnotations.fibPillW / 2}
                            y={item.exactY + (isMobile ? 2.5 : 3.0)}
                            fill={item.col}
                            fontSize={isMobile ? "6.3" : "7.2"}
                            fontFamily="monospace"
                            fontWeight="800"
                            textAnchor="middle"
                          >
                            {item.text}
                          </text>
                        </g>
                      ))}
                    </g>

                    {/* Compact Corner Liquidity Pills (Anchored strictly on outer SW HI / SW LO margins, never hiding candles) */}
                    {swingStructure.swingHigh > 0 && (
                      <g pointerEvents="none">
                        <rect
                          x={chartLeft + 4}
                          y={Math.max(chartTop + 2, getY(swingStructure.swingHigh) - 16)}
                          width={marketStructure.hasEqh ? (isMobile ? 64 : 110) : (isMobile ? 64 : 104)}
                          height="13"
                          rx="3"
                          fill="#083344"
                          fillOpacity={0.92}
                          stroke="#06b6d4"
                          strokeWidth="0.85"
                        />
                        <text x={chartLeft + 9} y={Math.max(chartTop + 2, getY(swingStructure.swingHigh) - 16) + 9.5} fill="#67e8f9" fontSize={isMobile ? "6.8" : "8"} fontFamily="monospace" fontWeight="800">
                          {marketStructure.hasEqh ? (isMobile ? "⚖️ EQH" : "⚖️ EQUAL HIGHS") : (isMobile ? "💧 BSL" : "💧 BUY-SIDE LIQ")}
                        </text>
                      </g>
                    )}
                    {swingStructure.swingLow > 0 && (
                      <g pointerEvents="none">
                        <rect
                          x={chartLeft + 4}
                          y={Math.min(chartBottom - 15, getY(swingStructure.swingLow) + 3)}
                          width={marketStructure.hasEql ? (isMobile ? 64 : 110) : (isMobile ? 64 : 104)}
                          height="13"
                          rx="3"
                          fill="#083344"
                          fillOpacity={0.92}
                          stroke="#06b6d4"
                          strokeWidth="0.85"
                        />
                        <text x={chartLeft + 9} y={Math.min(chartBottom - 15, getY(swingStructure.swingLow) + 3) + 9.5} fill="#67e8f9" fontSize={isMobile ? "6.8" : "8"} fontFamily="monospace" fontWeight="800">
                          {marketStructure.hasEql ? (isMobile ? "⚖️ EQL" : "⚖️ EQUAL LOWS") : (isMobile ? "💧 SSL" : "💧 SELL-SIDE LIQ")}
                        </text>
                      </g>
                    )}

                    {/* Foreground BOS Pills */}
                    {marketStructure.bosMarkers.map((bos, bIdx) => (
                      <g key={`bos-fg-${bIdx}`} pointerEvents="none">
                        <rect x={(bos.x1 + bos.x2) / 2 - 13} y={Math.max(chartTop + 2, bos.y - 13)} width="26" height="11" rx="2.5" fill={bos.isBull ? "#1e3a8a" : "#831843"} fillOpacity={0.92} stroke={bos.isBull ? "#60a5fa" : "#f472b6"} strokeWidth="0.8" />
                        <text x={(bos.x1 + bos.x2) / 2} y={Math.max(chartTop + 2, bos.y - 13) + 8} fill="#ffffff" fontSize="7.5" fontFamily="monospace" fontWeight="900" textAnchor="middle">
                          BOS
                        </text>
                      </g>
                    ))}

                    {candles.map((c, idx) => {
                      const cx = chartLeft + (idx + 0.5) * candleSpacing;
                      const yHigh = getY(c.high);
                      const yLow = getY(c.low);
                      return (
                        <g key={`c-fg-${idx}`} pointerEvents="none">
                          {c.isSweep && (
                            <g>
                              <rect x={Math.max(chartLeft + 2, Math.min(candlePlotRight - 46, cx - 22))} y={isBullishSetup ? Math.min(chartBottom - 16, yLow + 8) : Math.max(chartTop + 2, yHigh - 22)} width="44" height="14" fill="#0891b2" fillOpacity={0.94} rx="3" stroke="#22d3ee" />
                              <text x={Math.max(chartLeft + 24, Math.min(candlePlotRight - 24, cx))} y={(isBullishSetup ? Math.min(chartBottom - 16, yLow + 8) : Math.max(chartTop + 2, yHigh - 22)) + 10} fill="#ffffff" fontSize="8" fontFamily="monospace" fontWeight="900" textAnchor="middle">
                                SWEEP
                              </text>
                            </g>
                          )}
                          {c.isChoch && (
                            <g>
                              <circle cx={cx} cy={isBullishSetup ? Math.max(chartTop + 6, yHigh - 6) : Math.min(chartBottom - 6, yLow + 6)} r="3.2" fill="#f59e0b" stroke="#ffffff" strokeWidth="0.9" />
                              <rect x={Math.max(chartLeft + 2, Math.min(candlePlotRight - 50, cx - 23))} y={isBullishSetup ? Math.max(chartTop + 2, yHigh - 24) : Math.min(chartBottom - 18, yLow + 10)} width="46" height="15" fill="#d97706" fillOpacity={0.94} rx="3.5" stroke="#fde68a" strokeWidth="1" />
                              <text x={Math.max(chartLeft + 25, Math.min(candlePlotRight - 27, cx))} y={(isBullishSetup ? Math.max(chartTop + 2, yHigh - 24) : Math.min(chartBottom - 18, yLow + 10)) + 10.5} fill="#ffffff" fontSize={isMobile ? "7.8" : "8.5"} fontFamily="monospace" fontWeight="900" textAnchor="middle">
                                CHOCH
                              </text>
                            </g>
                          )}
                        </g>
                      );
                    })}

                    {/* Compact Anchor Dots for Active Bracket (SL/TP/CHOCH values already stack cleanly in Right Axis Rail) */}
                    {(() => {
                      const entryX = chartLeft + (candleMilestones.entry + 0.5) * candleSpacing;
                      const sweepX = chartLeft + (candleMilestones.sweep + 0.5) * candleSpacing;
                      const chochX = chartLeft + (candleMilestones.choch + 0.5) * candleSpacing;
                      const hasBracket = isTradeActive || (s7Pass && s9Pass);
                      return (
                        <g pointerEvents="none">
                          {hasBracket && effectiveEntryPrice > 0 && effectiveTpPrice > 0 && effectiveSlPrice > 0 && (
                            <g>
                              <rect x={Math.min(candlePlotRight - (isMobile ? 92 : 120), entryX + 8)} y={Math.max(chartTop + 2, Math.min(chartBottom - 20, getY(effectiveEntryPrice) - 10))} width={isMobile ? 88 : 116} height="16" rx="3.5" fill="#090d16" fillOpacity={0.94} stroke="#38bdf8" strokeWidth="1" />
                              <text x={Math.min(candlePlotRight - (isMobile ? 92 : 120), entryX + 8) + (isMobile ? 44 : 58)} y={Math.max(chartTop + 2, Math.min(chartBottom - 20, getY(effectiveEntryPrice) - 10)) + 11} fill="#38bdf8" fontSize={isMobile ? "7.2" : "8.2"} fontFamily="monospace" fontWeight="900" textAnchor="middle">
                                {isTradeActive ? `⚡ ${effectiveRrr}R ${isBullishSetup ? "LONG" : "SHORT"}` : `🎯 ${effectiveRrr}R ${isBullishSetup ? "LONG" : "SHORT"}`}
                              </text>
                            </g>
                          )}
                          {showEntryLevel && effectiveEntryPrice > 0 && (
                            <circle cx={entryX} cy={getY(effectiveEntryPrice)} r="4" fill="#38bdf8" stroke="#ffffff" strokeWidth="1.3" />
                          )}
                          {showSlLevel && effectiveSlPrice > 0 && s2Pass && (
                            <circle cx={sweepX} cy={getY(effectiveSlPrice)} r="3.2" fill="#ef4444" stroke="#ffffff" strokeWidth="1" />
                          )}
                          {showTpLevel && effectiveTpPrice > 0 && s4Pass && (
                            <circle cx={chochX} cy={getY(effectiveTpPrice)} r="3.2" fill="#10b981" stroke="#ffffff" strokeWidth="1" />
                          )}
                        </g>
                      );
                    })()}

                    {stackedTags.map((tag) => {
                      const badgeX = chartRight + 5;
                      return (
                        <g key={tag.id}>
                          {Math.abs(tag.renderedY - tag.targetY) > 2 && (
                            <path d={`M ${chartRight} ${tag.targetY} L ${badgeX} ${tag.renderedY}`} stroke={tag.borderStroke} strokeWidth="1" strokeDasharray="2 2" />
                          )}
                          <rect x={badgeX} y={tag.renderedY - tagHeight / 2} width={rightTagWidth} height={tagHeight} fill={tag.bgFill} rx="4" stroke={tag.borderStroke} />
                          <text x={badgeX + (isMobile ? 4 : 6)} y={tag.renderedY + (isMobile ? 3.5 : 4)} fill={tag.textColor} fontSize={tag.fontSize} fontFamily="monospace" fontWeight="900">
                            {tag.label}
                          </text>
                        </g>
                      );
                    })}

                    {mousePos && mousePos.x >= chartLeft && mousePos.x <= chartRight && cursorPrice !== null && (
                      <g pointerEvents="none">
                        <line x1={mousePos.x} y1={chartTop} x2={mousePos.x} y2={chartBottom} stroke="#94a3b8" strokeDasharray="4 4" />
                        <line x1={chartLeft} y1={mousePos.y} x2={chartRight} y2={mousePos.y} stroke="#94a3b8" strokeDasharray="4 4" />
                        <rect x={chartRight + 5} y={mousePos.y - tagHeight / 2} width={rightTagWidth} height={tagHeight} fill="#2563eb" rx="4" stroke="#bfdbfe" />
                        <text x={chartRight + (isMobile ? 7 : 9)} y={mousePos.y + 4} fill="#ffffff" fontSize={isMobile ? "9" : "10.5"} fontFamily="monospace" fontWeight="900">
                          ${fmtP(cursorPrice)}
                        </text>
                      </g>
                    )}
                  </svg>

                  {(hoveredCandle || hoveredZone) && (
                    <div className="absolute top-2 left-3 bg-[#0d121f]/95 border border-zinc-700 px-3 py-1.5 rounded-lg text-[10px] sm:text-xs font-mono text-zinc-100 shadow-2xl pointer-events-none flex flex-wrap items-center gap-3">
                      {hoveredCandle && (
                        <>
                          <span>Time: <strong>{hoveredCandle.time} PKT</strong></span>
                          <span>O: <strong className={hoveredCandle.isBullish ? "text-emerald-400" : "text-rose-400"}>${formatCryptoPrice(hoveredCandle.open)}</strong></span>
                          <span>H: <strong>${formatCryptoPrice(hoveredCandle.high)}</strong></span>
                          <span>L: <strong>${formatCryptoPrice(hoveredCandle.low)}</strong></span>
                          <span>C: <strong className={hoveredCandle.isBullish ? "text-emerald-400" : "text-rose-400"}>${formatCryptoPrice(hoveredCandle.close)}</strong></span>
                        </>
                      )}
                      {hoveredZone && (
                        <span className="text-cyan-300 font-bold">
                          Zone: <strong>{hoveredZone.badgeTitle}</strong> (${hoveredZone.badgeSub})
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {renderedSmcZones.length > 0 && (
              <div className="px-2.5 py-2 border-t border-zinc-800/80 bg-[#080c16] flex flex-wrap items-center gap-1.5 font-mono">
                <span className="text-[10px] text-zinc-400 uppercase font-bold mr-1">Active Zones:</span>
                {renderedSmcZones.map((zone) => (
                  <span
                    key={`legend-${zone.id}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold"
                    style={{
                      backgroundColor: zone.badgeBg,
                      borderColor: zone.badgeStroke,
                      color: zone.isPrimaryFvg ? "#ffffff" : zone.badgeTextColor,
                    }}
                  >
                    <span>{zone.badgeTitle}</span>
                    <span className="text-white/90">${zone.badgeSub}</span>
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* 4. FOREX-ALIGNED 6/7-CONDITION PIPELINE CARDS */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-mono font-bold text-white uppercase tracking-wider flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-400" /> Pure SMC {totalSteps}-Condition Verification Status ({showM1Mode ? "M1 LTF" : "M5"})
          </h4>
          <span className="text-[11px] font-mono text-zinc-400">
            {showM1Mode ? "6 Active M1 LTF Rules · 1m Follow-Through" : "7 Active M5 SMC Rules"} · Live Binance Sync
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 font-mono text-xs">
          {(showM1Mode
            ? [
                {
                  label: "C1: M15 Structural Bias",
                  pass: s1Pass,
                  badge: s1Pass ? rawM15Bias : "NEUTRAL ⚪",
                  desc: s1Pass ? `M15 order flow confirmed ${isM15Bullish ? "Bullish (HH/HL -> LONG)" : "Bearish (LH/LL -> SHORT)"}.` : "Waiting for clear M15 swing trend.",
                },
                {
                  label: "C2: M5 Liquidity Sweep",
                  pass: s2Pass,
                  badge: s2Pass ? sweepStatus : "PENDING ⚪",
                  desc: s2Pass ? `Swept M5 stops at $${fmtP(sweepPrice)} via closed wick reclaim.` : "Waiting for M5 sweep wick beyond prior swing.",
                },
                {
                  label: "C3: M1 LTF CHoCH Break",
                  pass: s3Pass,
                  badge: s3Pass ? chochStatus : s2Pass && chochPrice > 0 ? `SCAN $${fmtP(chochPrice)}` : "PENDING ⚪",
                  desc: s3Pass
                    ? `Confirmed M1 LTF shift closing past $${fmtP(chochPrice)}.`
                    : s2Pass && chochPrice > 0
                    ? `Awaiting M1 close ${isBullishSetup ? "above" : "below"} minor swing pivot $${fmtP(chochPrice)}.`
                    : "Waiting for M1 candle close beyond minor pivot.",
                },
                {
                  label: "C4: M1 Displacement FVG / OB",
                  pass: s4Pass,
                  badge: s4Pass ? fvgStatus : "PENDING ⚪",
                  desc: s4Pass ? `Institutional POI (${poiKind}) active on Sweep-to-CHoCH M1 leg.` : "Waiting for M1 Sweep-to-CHoCH displacement FVG or OB.",
                },
                {
                  label: "C5: Closed M1 OTE Retest & Reject",
                  pass: closedRejectPass,
                  fail: closedRejectFail,
                  badge: closedRejectPass ? (s7Status && isPassText(s7Status) ? s7Status : s6Status || "PASS 🟢") : closedRejectFail ? "FAIL 🔴" : "PENDING ⚪",
                  desc: closedRejectPass ? `Closed M1 tapped ${poiKind} (>=50% Fib OTE), rejected & held 1m follow-through.` : "Waits for >=50% Discount/Premium POI Retest + Rejection + 1m hold.",
                },
                {
                  label: "C6: SL Guard & Dual M15 Targets",
                  pass: slTpPass,
                  fail: slTpFail,
                  badge: slTpFail ? "FAIL 🔴" : slTpPass ? `LOCK 🟢 (${effectiveRrr}R)` : "PENDING ⚪",
                  desc: slTpPass
                    ? `SL $${fmtP(slPrice)} (>=0.35% floor) | TP1 $${fmtP(effectiveTp1Price)} (${effectiveRrr1}R) + TP2 $${fmtP(tpPrice)} (${effectiveRrr}R).`
                    : "Enforces >=0.35% sweep SL floor & Dual M15 Opposing Liquidity Targets.",
                },
              ]
            : [
                {
                  label: "C1: M15 Structural Bias",
                  pass: s1Pass,
                  badge: s1Pass ? rawM15Bias : "NEUTRAL ⚪",
                  desc: s1Pass ? `M15 order flow confirmed ${isM15Bullish ? "Bullish (HH/HL -> LONG)" : "Bearish (LH/LL -> SHORT)"}.` : "Waiting for clear M15 swing trend.",
                },
                {
                  label: "C2: M5 Liquidity Sweep",
                  pass: s2Pass,
                  badge: s2Pass ? sweepStatus : "PENDING ⚪",
                  desc: s2Pass ? `Swept M5 stops at $${fmtP(sweepPrice)} via closed wick reclaim.` : "Waiting for M5 sweep wick beyond prior swing.",
                },
                {
                  label: "C3: M5 CHoCH Break",
                  pass: s3Pass,
                  badge: s3Pass ? chochStatus : s2Pass && chochPrice > 0 ? `SCAN $${fmtP(chochPrice)}` : "PENDING ⚪",
                  desc: s3Pass
                    ? `Closed past $${fmtP(chochPrice)} confirming shift.`
                    : s2Pass && chochPrice > 0
                    ? `Awaiting M5 close ${isBullishSetup ? "above" : "below"} minor swing pivot $${fmtP(chochPrice)}.`
                    : "Waiting for closed-candle break past minor pivot.",
                },
                {
                  label: "C4: M5 Displacement FVG",
                  pass: s4Pass,
                  badge: s4Pass ? fvgStatus : "PENDING ⚪",
                  desc: s4Pass ? `Institutional POI (${poiKind}) active in sweep-to-CHoCH impulse leg.` : "Waiting for sweep-to-CHoCH displacement FVG.",
                },
                {
                  label: "C5: Closed M5 OTE Retest & Reject",
                  pass: closedRejectPass,
                  fail: closedRejectFail,
                  badge: closedRejectPass ? (s7Status && isPassText(s7Status) ? s7Status : s6Status || "PASS 🟢") : closedRejectFail ? "FAIL 🔴" : "PENDING ⚪",
                  desc: closedRejectPass ? `Closed M5 retested ${poiKind} (>=50% Fib OTE) & rejected inside M15 Discount/Premium.` : "Waits for >=50% Fib OTE POI Retest + Closed Rejection & M15 alignment.",
                },
                {
                  label: "C6: SL Guard (>=0.50% / FVG Rescue)",
                  pass: s8Pass,
                  fail: s8Fail,
                  badge: s8Status || (s8Pass ? "PASS 🟢" : "PENDING ⚪"),
                  desc: s8Pass ? `SL anchored $${fmtP(slPrice)} behind sweep/FVG (>=0.50% floor, Liquidation Guard).` : "Locks behind sweep wick (or FVG-refined SL rescue) inside risk cap.",
                },
                {
                  label: "C7: Dual M15 Structural Targets",
                  pass: s9Pass,
                  fail: s9Fail,
                  badge: s9Status || (s9Pass ? `PASS 🟢 (${effectiveRrr}R)` : "PENDING ⚪"),
                  desc: s9Pass
                    ? `TP1 (50%): $${fmtP(effectiveTp1Price)} (${effectiveRrr1}R) · TP2 (Runner): $${fmtP(tpPrice)} (${effectiveRrr}R).`
                    : "Computes Dual Unbroken M15 Liquidity Targets (TP1 Partial + TP2 up to 4.50R).",
                },
              ]
          ).map((c) => (
            <div key={c.label} className={cn("p-3 rounded-lg border transition-all", c.fail ? "bg-rose-950/30 border-rose-500/60 text-white" : c.pass ? "bg-emerald-950/30 border-emerald-500/50 text-white" : "bg-[#0d121f] border-zinc-800 text-zinc-400")}>
              <div className="flex items-center justify-between mb-1 gap-1">
                <span className="font-bold flex items-center gap-1.5 text-white">
                  {c.pass ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : c.label.includes("C6") ? <Shield className="w-4 h-4 text-zinc-500 shrink-0" /> : c.label.includes("C7") ? <Target className="w-4 h-4 text-zinc-500 shrink-0" /> : <Clock className="w-4 h-4 text-zinc-500 shrink-0" />}
                  {c.label}
                </span>
                <Badge variant="outline" className={cn("text-[9px] px-1.5 font-bold", c.fail ? "bg-rose-500/20 text-rose-300 border-rose-400" : c.pass ? "bg-emerald-500/20 text-emerald-300 border-emerald-400" : "bg-zinc-800 text-zinc-400 border-zinc-700")}>
                  {c.badge}
                </Badge>
              </div>
              <p className="text-[11px] text-zinc-300 leading-snug">{c.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
