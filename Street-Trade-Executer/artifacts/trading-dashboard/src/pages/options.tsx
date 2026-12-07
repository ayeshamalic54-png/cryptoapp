import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BinanceCoinSearch, TOP_10_CRYPTO_COINS } from "@/components/BinanceCoinSearch";
import { OptionsSignalChart, type OptionsChartBar } from "@/components/OptionsSignalChart";
import { getApiUrl } from "@/lib/api";
import { cn, formatCryptoPrice, formatPktDateTime } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  Flame,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
} from "lucide-react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";

interface OptionContractPick {
  contractSymbol: string;
  underlying: string;
  side: "CALL" | "PUT";
  strikePrice: number;
  expiryMs: number;
  expiryPkt: string;
  hoursToExpiry: number;
  markPrice: number;
  bidPrice: number;
  askPrice: number;
  minQty: number;
  estMinCostUsdt: number;
  delta: number;
  thetaPerDay: number;
  markIvPct: number;
  ivHealth: "CHEAP" | "FAIR" | "HIGH_IV";
}

interface CoinOptionsAdvisory {
  symbol: string;
  isTop10: boolean;
  isPinned: boolean;
  isFavorite: boolean;
  hasLiveBinanceOptions: boolean;
  livePrice: number;
  changePct24h: number;
  atr14: number;
  atrPct: number;
  rsi14: number;
  takerBuyPct: number;
  volRatio: number;
  action: "UP" | "DOWN" | "WAIT";
  lean: "LEAN_UP" | "LEAN_DOWN" | "CHOP";
  setupType: "1H_EXHAUSTION_SNAP" | "2H_SMC_SWEEP_TREND" | "NONE";
  grade: "A++ ELITE" | "A+ SNAP" | "WATCH" | "WAIT";
  recommendedTimeframe: string;
  bestHorizonMinutes: 60 | 120 | 0;
  confidence: number;
  targetPrice: number;
  targetMovePct: number;
  invalidationPrice: number;
  invalidationPct: number;
  signalBarTimeMs: number;
  signalBarPkt: string;
  headline: string;
  reasonEn: string;
  reasonEasy: string;
  manualSteps: string[];
  gates: {
    h4Trend: "PASS_UP" | "PASS_DOWN" | "CHOP";
    h1Momentum: "PASS_UP" | "PASS_DOWN" | "NEUTRAL";
    btcLeader: "PASS_UP" | "PASS_DOWN" | "MIXED";
    triggerFlow: "SNAP_UP" | "SNAP_DOWN" | "SWEEP_UP" | "SWEEP_DOWN" | "WAITING";
    volatilityOk: boolean;
  };
  suggestedContract: OptionContractPick | null;
}

interface OptionsPaperSignalRecord {
  id: number;
  symbol: string;
  direction: "UP" | "DOWN";
  setupType: string;
  confidence: number;
  horizonMinutes: number;
  signalBarTimeMs: number;
  signalBarIso: string;
  expiryTimeMs: number;
  expiryIso: string;
  entryPrice: number;
  exitPrice: number | null;
  targetPrice: number;
  invalidationPrice: number;
  contractSymbol: string | null;
  movePct: number | null;
  eventUnitPnl: number | null;
  status: "PENDING" | "WIN" | "LOSS";
  remainingSeconds: number;
  createdAt: string;
  resolvedAt: string | null;
}

interface OptionsPaperSummary {
  totalTracked: number;
  resolvedCount: number;
  wins: number;
  losses: number;
  pendingCount: number;
  winRatePct: number;
  eventNetUnits: number;
  avgMovePct: number;
}

interface OptionsSignalsResponse {
  updatedAt: string;
  next15mCloseMs: number;
  secondsToNextClose: number;
  recommendedTimeframe: string;
  autoExecute: boolean;
  activePair: string;
  favoritePairs: string[];
  btcRegime: { trend: "UP" | "DOWN" | "MIXED"; btcPrice: number; label: string };
  bestSetup: CoinOptionsAdvisory | null;
  summary: { totalCoins: number; upCount: number; downCount: number; watchCount: number; waitCount: number };
  paperSummary?: OptionsPaperSummary;
  paperHistory?: OptionsPaperSignalRecord[];
  latestPaperBySymbol?: Record<string, OptionsPaperSignalRecord>;
  coins: CoinOptionsAdvisory[];
}

interface OptionsChartResponse {
  advisory: CoinOptionsAdvisory;
  chartSeries: OptionsChartBar[];
  chain: OptionContractPick[];
  marketType?: "FUTURES" | "SPOT";
}

interface OptionsBacktestResponse {
  symbol: string;
  mode: "HYBRID" | "EXHAUST_SNAP" | "SMC_SWEEP";
  timeframe: string;
  days: number;
  minAtrPct: number;
  totalSignals: number;
  wins: number;
  losses: number;
  winRate: number;
  firstHalfCount: number;
  firstHalfWinRate: number;
  secondHalfCount: number;
  secondHalfWinRate: number;
  eventContractRoiPerTradePct: number;
  eventNetUnits: number;
  avgOptionHoldRoiPct: number;
  optionProfitFactor: number;
  snapCount: number;
  snapWinRate: number;
  sweepCount: number;
  sweepWinRate: number;
  perCoin: Array<{
    symbol: string;
    signals: number;
    wins: number;
    winRate: number;
    eventNetUnits: number;
    avgOptionRoiPct: number;
  }>;
  equityCurve: Array<{ time: string; balance: number }>;
  trades: Array<{
    symbol: string;
    direction: "UP" | "DOWN";
    setupType: string;
    horizonMinutes: 60 | 120;
    entryTime: string;
    exitTime: string;
    entryPrice: number;
    exitPrice: number;
    movePct: number;
    eventWin: boolean;
    eventRoiPct: number;
    optionHoldRoiPct: number;
    atrPct: number;
    takerBuyPct: number;
    confidence: number;
  }>;
}

export default function OptionsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [binanceProductMode, setBinanceProductMode] = useState<"EVENT" | "OPTIONS">("EVENT");
  const [selectedSymbol, setSelectedSymbol] = useState<string>("BTCUSDT");
  const hasAutoSelected = useRef(false);
  const [activeTab, setActiveTab] = useState<"LIVE" | "BACKTEST">("LIVE");
  const [countdownSec, setCountdownSec] = useState<number>(0);

  // Backtester controls
  const [btSymbol, setBtSymbol] = useState<string>("ALL");
  const [btDays, setBtDays] = useState<"30" | "90" | "180">("90");
  const [btMode, setBtMode] = useState<"HYBRID" | "EXHAUST_SNAP" | "SMC_SWEEP">("HYBRID");
  const [btAtrFloor, setBtAtrFloor] = useState<"0.35" | "0.40">("0.35");
  const [btLoading, setBtLoading] = useState(false);
  const [btResults, setBtResults] = useState<OptionsBacktestResponse | null>(null);

  const {
    data: signalsData,
    isLoading: signalsLoading,
    isFetching: signalsFetching,
    refetch: refetchSignals,
  } = useQuery<OptionsSignalsResponse>({
    queryKey: ["binance-options-signals"],
    queryFn: async () => {
      const res = await fetch(getApiUrl("/api/options/signals"));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    refetchInterval: 20_000,
  });

  useEffect(() => {
    if (!signalsData || hasAutoSelected.current) return;
    hasAutoSelected.current = true;
    if (signalsData.bestSetup?.symbol) {
      setSelectedSymbol(signalsData.bestSetup.symbol);
    } else if (signalsData.activePair) {
      setSelectedSymbol(signalsData.activePair);
    }
  }, [signalsData]);

  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      const nextClose = Math.ceil(now / 900_000) * 900_000;
      const rem = Math.max(0, Math.round((nextClose - now) / 1000));
      setCountdownSec(rem);
      if (rem === 896) {
        // 4s after new 15m candle closes, refresh signals cleanly
        void queryClient.invalidateQueries({ queryKey: ["binance-options-signals"] });
        void queryClient.invalidateQueries({ queryKey: ["binance-options-chart"] });
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [queryClient]);

  const { data: chartData, isFetching: chartLoading } = useQuery<OptionsChartResponse>({
    queryKey: ["binance-options-chart", selectedSymbol],
    queryFn: async () => {
      const res = await fetch(getApiUrl(`/api/options/chart?symbol=${encodeURIComponent(selectedSymbol)}`));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    enabled: Boolean(selectedSymbol),
    refetchInterval: 20_000,
  });

  const handleForceRefresh = async () => {
    try {
      const res = await fetch(getApiUrl("/api/options/signals?refresh=1"));
      if (res.ok) {
        const json = await res.json();
        queryClient.setQueryData(["binance-options-signals"], json);
        await refetchSignals();
        toast({ title: "Refreshed Binance Options Scanner", description: "Updated all coins on latest closed 15m/1H/4H data." });
      }
    } catch {
      toast({ title: "Refresh failed", variant: "destructive" });
    }
  };

  const handleCopyCard = (item: CoinOptionsAdvisory) => {
    const dir = item.action === "UP" ? "UP (CALL) 🟢" : item.action === "DOWN" ? "DOWN (PUT) 🔴" : "WAIT ⏳";
    const contractLine = item.suggestedContract
      ? `\nContract: ${item.suggestedContract.contractSymbol} (Strike $${formatCryptoPrice(item.suggestedContract.strikePrice)}, ~${item.suggestedContract.estMinCostUsdt} USDT min ${item.suggestedContract.minQty})`
      : "";
    const txt =
      `BINANCE OPTIONS SIGNAL · ${item.symbol}\n` +
      `Action: ${dir} | Confidence: ${item.confidence}%\n` +
      `Timeframe: ${item.recommendedTimeframe}\n` +
      `Price Now: $${formatCryptoPrice(item.livePrice)} | Target: $${formatCryptoPrice(item.targetPrice)} | Cut Below/Above: $${formatCryptoPrice(item.invalidationPrice)}` +
      contractLine +
      `\nReason: ${item.reasonEasy}`;
    navigator.clipboard.writeText(txt).then(() => {
      toast({ title: `Copied ${item.symbol} Setup`, description: "Ready to paste or review while placing manual Binance trade." });
    });
  };

  const handleRunBacktest = async () => {
    setBtLoading(true);
    try {
      const res = await fetch(getApiUrl("/api/options/backtest"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: btSymbol,
          days: Number(btDays),
          mode: btMode,
          minAtrPct: Number(btAtrFloor),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setBtResults(json);
      toast({
        title: `Options Backtest Done (${json.totalSignals} Signals)`,
        description: `Win Rate: ${json.winRate}% | Event ROI: ${json.eventContractRoiPerTradePct > 0 ? "+" : ""}${json.eventContractRoiPerTradePct}% / trade`,
      });
    } catch (err: any) {
      toast({ title: "Backtest Failed", description: err?.message || "Could not run backtest", variant: "destructive" });
    } finally {
      setBtLoading(false);
    }
  };

  const coins = signalsData?.coins ?? [];
  const selectedAdvisory = useMemo(() => {
    return chartData?.advisory ?? coins.find((c) => c.symbol === selectedSymbol) ?? null;
  }, [chartData?.advisory, coins, selectedSymbol]);

  const mins = String(Math.floor(countdownSec / 60)).padStart(2, "0");
  const secs = String(countdownSec % 60).padStart(2, "0");
  const best = signalsData?.bestSetup ?? null;
  const paperSummary = signalsData?.paperSummary ?? {
    totalTracked: 0,
    resolvedCount: 0,
    wins: 0,
    losses: 0,
    pendingCount: 0,
    winRatePct: 0,
    eventNetUnits: 0,
    avgMovePct: 0,
  };
  const paperHistory = signalsData?.paperHistory ?? [];
  const latestPaperBySymbol = signalsData?.latestPaperBySymbol ?? {};

  return (
    <div className="flex flex-col h-full overflow-auto bg-background p-4 sm:p-6 space-y-5">
      {/* Top Header Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight flex items-center gap-2">
              <Compass className="w-6 h-6 text-cyan-400" />
              Binance Options &amp; Event Signals
            </h2>
            <Badge variant="outline" className="bg-emerald-500/15 text-emerald-300 border-emerald-500/40 font-mono text-[10px]">
              <ShieldCheck className="w-3 h-3 mr-1" /> MANUAL ADVISORY ONLY · NO AUTO-TRADE
            </Badge>
            <Badge variant="outline" className="bg-cyan-500/10 text-cyan-300 border-cyan-500/30 font-mono text-[10px]">
              BEST TF: 15m ENTRY → 1H / 2H
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Zero blind entries — signals tab hi aatay hain jab 15m Liquidity Sweep/Exhaustion + Higher-Timeframe + Taker Buyers/Sellers sab confirm hon.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Beginner Mode Selector */}
          <div className="flex items-center bg-zinc-900 p-1 rounded-md border border-zinc-800">
            <button
              type="button"
              onClick={() => setBinanceProductMode("EVENT")}
              className={cn(
                "px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors",
                binanceProductMode === "EVENT" ? "bg-emerald-600 text-white" : "text-zinc-400 hover:text-white"
              )}
            >
              Event (1H UP/DOWN)
            </button>
            <button
              type="button"
              onClick={() => setBinanceProductMode("OPTIONS")}
              className={cn(
                "px-2.5 py-1 rounded text-xs font-mono font-semibold transition-colors",
                binanceProductMode === "OPTIONS" ? "bg-indigo-600 text-white" : "text-zinc-400 hover:text-white"
              )}
            >
              Options (CALL/PUT)
            </button>
          </div>

          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-900 border border-zinc-800 font-mono text-xs">
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span className="text-zinc-400">Next 15m Close:</span>
            <strong className="text-amber-300">{mins}:{secs}</strong>
          </div>

          <Button size="sm" variant="outline" onClick={() => void handleForceRefresh()} disabled={signalsFetching} className="font-mono text-xs h-8">
            <RefreshCw className={cn("w-3.5 h-3.5 mr-1", signalsFetching && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      {/* BTC Market Leader Bar + Summary Counters */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <Card className="md:col-span-2 bg-zinc-900/70 border-zinc-800">
          <CardContent className="p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono uppercase text-zinc-400">BTC Market-Leader Filter (1H + 4H)</div>
              <div className="text-sm font-semibold text-white mt-0.5">{signalsData?.btcRegime?.label ?? "Checking BTCUSDT regime..."}</div>
            </div>
            <Badge
              variant="outline"
              className={cn(
                "font-mono text-xs px-2.5 py-1 shrink-0",
                signalsData?.btcRegime?.trend === "UP"
                  ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                  : signalsData?.btcRegime?.trend === "DOWN"
                  ? "bg-rose-500/15 text-rose-300 border-rose-500/40"
                  : "bg-amber-500/15 text-amber-300 border-amber-500/40"
              )}
            >
              BTC: {signalsData?.btcRegime?.trend ?? "..."} {signalsData?.btcRegime?.btcPrice ? `($${formatCryptoPrice(signalsData.btcRegime.btcPrice)})` : ""}
            </Badge>
          </CardContent>
        </Card>

        <Card className="bg-zinc-900/70 border-zinc-800">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase text-zinc-400">Active Clear Signals</div>
              <div className="text-lg font-mono font-bold mt-0.5 flex items-center gap-2">
                <span className="text-emerald-400">{signalsData?.summary?.upCount ?? 0} UP</span>
                <span className="text-zinc-600">/</span>
                <span className="text-rose-400">{signalsData?.summary?.downCount ?? 0} DOWN</span>
              </div>
            </div>
            <Sparkles className="w-5 h-5 text-emerald-400" />
          </CardContent>
        </Card>

        <Card className="bg-zinc-900/70 border-zinc-800">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase text-zinc-400">Live Paper Win/Loss</div>
              <div className="text-lg font-mono font-bold mt-0.5 flex items-center gap-1.5">
                {paperSummary.resolvedCount > 0 ? (
                  <>
                    <span className={paperSummary.winRatePct >= 56 ? "text-emerald-400" : "text-amber-300"}>
                      {paperSummary.winRatePct}%
                    </span>
                    <span className="text-xs font-normal text-zinc-400">
                      ({paperSummary.wins}W / {paperSummary.losses}L)
                    </span>
                  </>
                ) : (
                  <span className="text-amber-300 text-sm">
                    {paperSummary.pendingCount > 0 ? `${paperSummary.pendingCount} Tracking Live` : "0 Triggered (Waiting ≥75%)"}
                  </span>
                )}
              </div>
            </div>
            <Award className={cn("w-5 h-5", paperSummary.resolvedCount > 0 && paperSummary.winRatePct >= 56 ? "text-emerald-400" : "text-amber-400")} />
          </CardContent>
        </Card>
      </div>

      {/* Main Navigation Tabs: Live Signal Board vs Empirical Backtester */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "LIVE" | "BACKTEST")} className="space-y-4">
        <TabsList className="bg-zinc-900 border border-zinc-800">
          <TabsTrigger value="LIVE" className="font-mono text-xs data-[state=active]:bg-indigo-600 data-[state=active]:text-white">
            <Flame className="w-3.5 h-3.5 mr-1.5" /> Live Coins Board (UP / DOWN) + 15m Chart
          </TabsTrigger>
          <TabsTrigger value="BACKTEST" className="font-mono text-xs data-[state=active]:bg-indigo-600 data-[state=active]:text-white">
            <Play className="w-3.5 h-3.5 mr-1.5" /> Options Backtesting Proof (30–180 Days)
          </TabsTrigger>
        </TabsList>

        <TabsContent value="LIVE" className="space-y-5">
          {/* Hero Card: Abhi Kya Karna Hai? */}
          {signalsLoading && !signalsData ? (
            <Skeleton className="h-32 w-full" />
          ) : best ? (
            <Card
              className={cn(
                "border-2",
                best.action === "UP" ? "border-emerald-500/60 bg-emerald-950/20" : "border-rose-500/60 bg-rose-950/20"
              )}
            >
              <CardContent className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-2 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      className={cn(
                        "font-mono text-xs font-bold px-2.5 py-0.5",
                        best.action === "UP" ? "bg-emerald-500 text-black" : "bg-rose-500 text-white"
                      )}
                    >
                      BEST SETUP RIGHT NOW · {best.symbol}
                    </Badge>
                    <Badge variant="outline" className="font-mono text-[10px] border-zinc-700 text-zinc-200">
                      {best.grade} · {best.recommendedTimeframe}
                    </Badge>
                    <span className="font-mono text-xs text-zinc-400">Closed Signal: {best.signalBarPkt}</span>
                  </div>
                  <div className="text-xl sm:text-2xl font-bold font-mono flex items-center gap-2">
                    {best.action === "UP" ? (
                      <ArrowUpRight className="w-6 h-6 text-emerald-400" />
                    ) : (
                      <ArrowDownRight className="w-6 h-6 text-rose-400" />
                    )}
                    <span className={best.action === "UP" ? "text-emerald-300" : "text-rose-300"}>{best.headline}</span>
                  </div>
                  <p className="text-sm text-zinc-200">{best.reasonEasy}</p>
                  <div className="flex flex-wrap gap-3 text-xs font-mono pt-1">
                    <span>Entry Ref: <strong className="text-white">${formatCryptoPrice(best.livePrice)}</strong></span>
                    <span>Target Zone: <strong className="text-emerald-400">${formatCryptoPrice(best.targetPrice)} ({best.action === "UP" ? "+" : "-"}{best.targetMovePct}%)</strong></span>
                    <span>Cut / Invalidation: <strong className="text-rose-400">${formatCryptoPrice(best.invalidationPrice)}</strong></span>
                    {binanceProductMode === "OPTIONS" && best.suggestedContract && (
                      <span className="text-cyan-300">
                        Binance Pick: <strong>{best.suggestedContract.contractSymbol}</strong> (~${best.suggestedContract.estMinCostUsdt} min {best.suggestedContract.minQty})
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex sm:flex-row lg:flex-col gap-2 shrink-0">
                  <Button
                    size="sm"
                    onClick={() => setSelectedSymbol(best.symbol)}
                    className="bg-indigo-600 hover:bg-indigo-500 text-white font-mono text-xs"
                  >
                    Open {best.symbol} Chart
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleCopyCard(best)} className="font-mono text-xs">
                    <Copy className="w-3.5 h-3.5 mr-1" /> Copy Setup
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="border border-amber-500/40 bg-amber-950/15">
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-mono font-bold text-amber-300 text-sm flex items-center gap-2">
                    <Clock className="w-4 h-4" />
                    ABHI KOI HIGH-ACCURACY UP/DOWN SIGNAL NAHI HAI — WAIT KAREIN (NO BLIND TRADE)
                  </div>
                  <p className="text-xs sm:text-sm text-zinc-300">
                    Kisi bhi coin par abhi 15m Sweep + Order Flow + HTF confluence poori nahi hui. Sideways market mein option khareedne se time-decay loss hota hai —{" "}
                    <strong className="text-amber-300">{mins}:{secs}</strong> ke baad next 15m candle close par auto update ho ga.
                  </p>
                </div>
                <Badge variant="outline" className="font-mono text-xs border-amber-500/40 text-amber-300 shrink-0">
                  {signalsData?.summary?.watchCount ?? 0} Coins on Watchlist Lean
                </Badge>
              </CardContent>
            </Card>
          )}

          {/* Configured Coins Board + Custom Search */}
          <Card className="bg-card border-border border-t-2 border-t-cyan-500/70">
            <CardHeader className="pb-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm font-mono uppercase tracking-wider text-zinc-200">
                  Your Configured Coins — Clear UP (Call) / DOWN (Put) Scanner
                </CardTitle>
                <CardDescription className="text-xs">
                  Aap ke Crypto App ke configured Top 10 + Pinned + Favorite coins. Kisi bhi coin par click karein taake niche us ka 15m chart aur Binance contract open ho.
                </CardDescription>
              </div>
              <div className="w-full lg:w-80">
                <BinanceCoinSearch
                  selectedSymbol={selectedSymbol}
                  onSelectSymbol={(sym) => setSelectedSymbol(sym)}
                  favoriteSymbols={signalsData?.favoritePairs ?? []}
                  title=""
                />
              </div>
            </CardHeader>
            <CardContent>
              {signalsLoading && coins.length === 0 ? (
                <div className="space-y-2">
                  {[...Array(5)].map((_, i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-border">
                        <TableHead className="font-mono text-[11px]">COIN</TableHead>
                        <TableHead className="font-mono text-[11px] text-right">PRICE</TableHead>
                        <TableHead className="font-mono text-[11px] text-center">BINANCE DIRECTION</TableHead>
                        <TableHead className="font-mono text-[11px]">BEST HORIZON / EXPIRY</TableHead>
                        <TableHead className="font-mono text-[11px]">LIVE READINESS / FLOW</TableHead>
                        <TableHead className="font-mono text-[11px] text-center">LATEST RESULT (PAPER)</TableHead>
                        <TableHead className="font-mono text-[11px] text-right">TARGET / CUT</TableHead>
                        <TableHead className="font-mono text-[11px]">EASY EXPLANATION</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {coins.map((c) => {
                        const isSel = c.symbol === selectedSymbol;
                        const isUp = c.action === "UP";
                        const isDn = c.action === "DOWN";
                        const lp = latestPaperBySymbol[c.symbol];
                        return (
                          <TableRow
                            key={c.symbol}
                            onClick={() => setSelectedSymbol(c.symbol)}
                            className={cn(
                              "cursor-pointer border-border transition-colors",
                              isSel ? "bg-indigo-500/15 hover:bg-indigo-500/20" : "hover:bg-muted/30"
                            )}
                          >
                            <TableCell className="font-mono font-bold text-xs whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span>{c.symbol}</span>
                                {c.isPinned && (
                                  <Badge variant="outline" className="text-[9px] px-1 py-0 border-indigo-400/40 text-indigo-300">PIN</Badge>
                                )}
                                {c.isFavorite && <Star className="w-3 h-3 fill-amber-400 text-amber-400" />}
                                {c.hasLiveBinanceOptions && (
                                  <Badge variant="outline" className="text-[9px] px-1 py-0 border-cyan-500/30 text-cyan-300">C/P</Badge>
                                )}
                              </div>
                            </TableCell>
                            <TableCell className="font-mono text-xs text-right whitespace-nowrap">
                              <div className="text-white font-semibold">${formatCryptoPrice(c.livePrice)}</div>
                              <div className={cn("text-[10px]", c.changePct24h >= 0 ? "text-emerald-400" : "text-rose-400")}>
                                {c.changePct24h >= 0 ? "+" : ""}{c.changePct24h.toFixed(2)}% (24h)
                              </div>
                            </TableCell>
                            <TableCell className="text-center whitespace-nowrap">
                              <Badge
                                variant="outline"
                                className={cn(
                                  "font-mono text-[11px] font-bold px-2.5 py-1",
                                  isUp
                                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/50"
                                    : isDn
                                    ? "bg-rose-500/20 text-rose-300 border-rose-500/50"
                                    : c.lean === "LEAN_UP"
                                    ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                                    : c.lean === "LEAN_DOWN"
                                    ? "bg-orange-500/15 text-orange-300 border-orange-500/30"
                                    : "bg-zinc-900 text-zinc-400 border-zinc-700"
                                )}
                              >
                                {isUp
                                  ? "🟢 UP (CALL)"
                                  : isDn
                                  ? "🔴 DOWN (PUT)"
                                  : c.lean === "LEAN_UP"
                                  ? "🟡 LEAN UP (Watch)"
                                  : c.lean === "LEAN_DOWN"
                                  ? "🟡 LEAN DOWN (Watch)"
                                  : "⏳ WAIT (Chop)"}
                              </Badge>
                            </TableCell>
                            <TableCell className="font-mono text-xs whitespace-nowrap">
                              <div className="text-zinc-200">{c.recommendedTimeframe}</div>
                              {binanceProductMode === "OPTIONS" && c.suggestedContract && (
                                <div className="text-[10px] text-cyan-300">
                                  {c.suggestedContract.contractSymbol} (~${c.suggestedContract.estMinCostUsdt})
                                </div>
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-xs min-w-[155px]">
                              <div className="flex items-center justify-between text-[11px] mb-1">
                                <span className={c.confidence >= 75 ? "text-emerald-300 font-bold" : "text-zinc-200 font-semibold"}>
                                  {c.confidence}% {c.confidence >= 75 ? "✓" : "Ready"}
                                </span>
                                <span className={c.takerBuyPct >= 51.5 ? "text-emerald-400" : c.takerBuyPct <= 48.5 ? "text-rose-400" : "text-zinc-400"}>
                                  {c.takerBuyPct >= 50 ? `Buy ${c.takerBuyPct}%` : `Sell ${(100 - c.takerBuyPct).toFixed(1)}%`}
                                </span>
                              </div>
                              <Progress
                                value={c.confidence}
                                className={cn(
                                  "h-1.5 bg-zinc-800",
                                  isUp ? "[&>div]:bg-emerald-500" : isDn ? "[&>div]:bg-rose-500" : "[&>div]:bg-amber-500"
                                )}
                              />
                            </TableCell>
                            <TableCell className="font-mono text-[11px] text-center whitespace-nowrap">
                              {lp ? (
                                lp.status === "WIN" ? (
                                  <div className="inline-flex flex-col items-center">
                                    <Badge variant="outline" className="bg-emerald-500/20 text-emerald-300 border-emerald-500/50 text-[10px] font-bold">
                                      ✅ WIN {lp.movePct !== null ? `(${lp.movePct > 0 ? "+" : ""}${lp.movePct.toFixed(2)}%)` : ""}
                                    </Badge>
                                    <span className="text-[9px] text-zinc-400 mt-0.5">{lp.direction} · {lp.horizonMinutes}m</span>
                                  </div>
                                ) : lp.status === "LOSS" ? (
                                  <div className="inline-flex flex-col items-center">
                                    <Badge variant="outline" className="bg-rose-500/20 text-rose-300 border-rose-500/50 text-[10px] font-bold">
                                      ❌ LOSS {lp.movePct !== null ? `(${lp.movePct > 0 ? "+" : ""}${lp.movePct.toFixed(2)}%)` : ""}
                                    </Badge>
                                    <span className="text-[9px] text-zinc-400 mt-0.5">{lp.direction} · {lp.horizonMinutes}m</span>
                                  </div>
                                ) : (
                                  <div className="inline-flex flex-col items-center">
                                    <Badge variant="outline" className="bg-cyan-500/20 text-cyan-300 border-cyan-500/40 text-[10px] font-bold">
                                      ⏳ LIVE {lp.direction}
                                    </Badge>
                                    <span className="text-[9px] text-zinc-400 mt-0.5">
                                      {Math.ceil(lp.remainingSeconds / 60)}m left · ${formatCryptoPrice(lp.entryPrice)}
                                    </span>
                                  </div>
                                )
                              ) : (
                                <span className="text-[10px] text-zinc-500">— (Need ≥75%)</span>
                              )}
                            </TableCell>
                            <TableCell className="font-mono text-[11px] text-right whitespace-nowrap">
                              <div className="text-emerald-400">TGT: ${formatCryptoPrice(c.targetPrice)}</div>
                              <div className="text-rose-400">CUT: ${formatCryptoPrice(c.invalidationPrice)}</div>
                            </TableCell>
                            <TableCell className="text-xs text-zinc-300 min-w-[230px] max-w-[340px]">
                              {c.reasonEasy}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Bottom Split: Selected Coin 15m Interactive Chart + Guide/Gates + Live Binance Option Contracts */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-2">
              <OptionsSignalChart
                symbol={selectedSymbol}
                series={chartData?.chartSeries ?? []}
                livePrice={selectedAdvisory?.livePrice ?? 0}
                targetPrice={selectedAdvisory?.targetPrice ?? 0}
                invalidationPrice={selectedAdvisory?.invalidationPrice ?? 0}
                action={selectedAdvisory?.action ?? "WAIT"}
                lean={selectedAdvisory?.lean ?? "CHOP"}
                marketType={chartData?.marketType ?? "FUTURES"}
                loading={chartLoading}
              />
            </div>

            <div className="space-y-4">
              {/* 4-Gate Logic Checklist */}
              {selectedAdvisory && (
                <Card className="bg-card border-border">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs font-mono uppercase tracking-wider text-zinc-300 flex items-center justify-between">
                      <span>{selectedAdvisory.symbol} · Multi-Timeframe Proof Gates</span>
                      <Button size="sm" variant="ghost" className="h-6 px-2 text-[10px] font-mono" onClick={() => handleCopyCard(selectedAdvisory)}>
                        <Copy className="w-3 h-3 mr-1" /> Copy
                      </Button>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5 text-xs font-mono">
                    <div className="flex items-center justify-between p-2 rounded bg-zinc-950 border border-zinc-800">
                      <span className="text-zinc-400">1. 4H Main Trend</span>
                      <Badge variant="outline" className={cn("text-[10px]", selectedAdvisory.gates.h4Trend === "PASS_UP" ? "text-emerald-400 border-emerald-500/30" : selectedAdvisory.gates.h4Trend === "PASS_DOWN" ? "text-rose-400 border-rose-500/30" : "text-zinc-400")}>
                        {selectedAdvisory.gates.h4Trend}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between p-2 rounded bg-zinc-950 border border-zinc-800">
                      <span className="text-zinc-400">2. 1H Momentum</span>
                      <Badge variant="outline" className={cn("text-[10px]", selectedAdvisory.gates.h1Momentum === "PASS_UP" ? "text-emerald-400 border-emerald-500/30" : selectedAdvisory.gates.h1Momentum === "PASS_DOWN" ? "text-rose-400 border-rose-500/30" : "text-zinc-400")}>
                        {selectedAdvisory.gates.h1Momentum}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between p-2 rounded bg-zinc-950 border border-zinc-800">
                      <span className="text-zinc-400">3. BTC Regime Shield</span>
                      <Badge variant="outline" className={cn("text-[10px]", selectedAdvisory.gates.btcLeader === "PASS_UP" ? "text-emerald-400 border-emerald-500/30" : selectedAdvisory.gates.btcLeader === "PASS_DOWN" ? "text-rose-400 border-rose-500/30" : "text-amber-300 border-amber-500/30")}>
                        {selectedAdvisory.gates.btcLeader}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between p-2 rounded bg-zinc-950 border border-zinc-800">
                      <span className="text-zinc-400">4. 15m Sweep + Order Flow</span>
                      <Badge variant="outline" className={cn("text-[10px]", selectedAdvisory.gates.triggerFlow !== "WAITING" ? "text-emerald-400 border-emerald-500/40 bg-emerald-500/10" : "text-zinc-400")}>
                        {selectedAdvisory.gates.triggerFlow}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between p-2 rounded bg-zinc-950 border border-zinc-800">
                      <span className="text-zinc-400">5. Volatility Guard (ATR%)</span>
                      <span className={selectedAdvisory.gates.volatilityOk ? "text-emerald-400" : "text-rose-400"}>
                        {selectedAdvisory.atrPct.toFixed(2)}% ({selectedAdvisory.gates.volatilityOk ? "ACTIVE" : "TOO FLAT"})
                      </span>
                    </div>

                    {/* Step-by-Step Guide */}
                    <div className="pt-2 border-t border-zinc-800 space-y-1.5 font-sans">
                      <div className="text-[11px] font-mono uppercase text-cyan-300 font-bold">Manual Execution Guide ({selectedAdvisory.symbol})</div>
                      {selectedAdvisory.manualSteps.map((st, idx) => (
                        <div key={idx} className="text-xs text-zinc-300 flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                          <span>{st}</span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Live Binance European Option Chain (eapi.binance.com) */}
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-mono uppercase tracking-wider text-zinc-300">
                    Live Binance Options Chain ({selectedSymbol})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {!chartData?.chain || chartData.chain.length === 0 ? (
                    <div className="text-xs text-zinc-400 p-3 rounded border border-dashed border-zinc-800">
                      {selectedSymbol} par Binance European Call/Put contract listed nahi (sirf BTC, ETH, SOL, BNB, XRP, DOGE par hotay hain) — aap is coin ka signal{" "}
                      <strong className="text-zinc-200">Binance Event Contracts</strong> ya manual direction ke liye use kar saktay hain.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {chartData.chain.map((opt) => (
                        <div key={opt.contractSymbol} className="p-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] font-mono flex items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5">
                              <Badge variant="outline" className={cn("text-[9px] px-1 py-0", opt.side === "CALL" ? "text-emerald-400 border-emerald-500/30" : "text-rose-400 border-rose-500/30")}>
                                {opt.side}
                              </Badge>
                              <span className="text-white font-bold">{opt.contractSymbol}</span>
                            </div>
                            <div className="text-[10px] text-zinc-400 mt-0.5">
                              Strike ${formatCryptoPrice(opt.strikePrice)} · Exp: {opt.expiryPkt} ({opt.hoursToExpiry}h)
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-cyan-300 font-bold">~${opt.estMinCostUsdt} ({opt.minQty} lot)</div>
                            <div className="text-[10px] text-zinc-400">Δ {opt.delta} · IV {opt.markIvPct}%</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Live Auto-Tracked Paper Signal Proof Ledger (WIN / LOSS Verification Before Manual Trading) */}
          <Card className="bg-card border-border border-t-2 border-t-emerald-500/70">
            <CardHeader className="pb-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-sm font-mono uppercase tracking-wider text-zinc-200 flex items-center gap-2">
                  <Award className="w-4 h-4 text-emerald-400" />
                  Live Auto-Tracked Paper Trade History (WIN / LOSS Proof)
                </CardTitle>
                <CardDescription className="text-xs">
                  Jab bhi kisi asset par confidence ≥ 75% (UP / DOWN) poora hota hai, server khud paper trade log kar ke 1H / 2H expiry par real Binance price se WIN ya LOSS verify karta hai.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <Badge variant="outline" className="border-zinc-700 text-zinc-200">
                  Resolved: {paperSummary.wins}W / {paperSummary.losses}L ({paperSummary.winRatePct}% WR)
                </Badge>
                <Badge variant="outline" className="border-cyan-500/30 text-cyan-300">
                  Tracking: {paperSummary.pendingCount}
                </Badge>
                <Badge
                  variant="outline"
                  className={cn(
                    paperSummary.eventNetUnits >= 0
                      ? "border-emerald-500/40 text-emerald-300"
                      : "border-rose-500/40 text-rose-300"
                  )}
                >
                  Net Event Units (1.80x): {paperSummary.eventNetUnits > 0 ? "+" : ""}{paperSummary.eventNetUnits}u
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              {paperHistory.length === 0 ? (
                <div className="p-4 rounded border border-dashed border-zinc-800 text-xs text-zinc-400 font-mono text-center">
                  24/7 Server Tracker ACTIVE hai — abhi tak koi coin ≥ 75% confirmed UP/DOWN signal par nahi aaya (abhi market Wait / Watch phase mein hai). Jaise hi koi coin ≥ 75% poora karay ga, us ka LIVE trade aur expiry ke baad WIN / LOSS result yahan auto appear ho ga.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-72 overflow-y-auto border border-zinc-800 rounded">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-border">
                        <TableHead className="font-mono text-[11px]">COIN</TableHead>
                        <TableHead className="font-mono text-[11px]">DIRECTION</TableHead>
                        <TableHead className="font-mono text-[11px]">HORIZON</TableHead>
                        <TableHead className="font-mono text-[11px]">TRIGGER (PKT)</TableHead>
                        <TableHead className="font-mono text-[11px] text-right">ENTRY → EXPIRY PRICE</TableHead>
                        <TableHead className="font-mono text-[11px] text-right">MOVE %</TableHead>
                        <TableHead className="font-mono text-[11px] text-center">RESULT</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paperHistory.map((row) => (
                        <TableRow key={row.id} className="border-border font-mono text-xs">
                          <TableCell className="font-bold text-white">{row.symbol}</TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-[10px]",
                                row.direction === "UP"
                                  ? "text-emerald-400 border-emerald-500/30"
                                  : "text-rose-400 border-rose-500/30"
                              )}
                            >
                              {row.direction === "UP" ? "🟢 UP" : "🔴 DOWN"} ({row.confidence}%)
                            </Badge>
                          </TableCell>
                          <TableCell className="text-zinc-300">
                            {row.setupType === "1H_EXHAUSTION_SNAP" ? "1H Snap" : "2H Sweep"} · {row.horizonMinutes}m
                          </TableCell>
                          <TableCell className="text-zinc-400">{formatPktDateTime(row.signalBarIso)}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            <span className="text-zinc-200">${formatCryptoPrice(row.entryPrice)}</span>
                            <span className="text-zinc-500 mx-1">→</span>
                            <span className={row.exitPrice !== null ? "text-white font-semibold" : "text-zinc-500"}>
                              {row.exitPrice !== null ? `$${formatCryptoPrice(row.exitPrice)}` : "Waiting expiry"}
                            </span>
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right font-semibold",
                              row.movePct === null
                                ? "text-zinc-500"
                                : row.movePct >= 0
                                ? "text-emerald-400"
                                : "text-rose-400"
                            )}
                          >
                            {row.movePct !== null ? `${row.movePct > 0 ? "+" : ""}${row.movePct.toFixed(2)}%` : "—"}
                          </TableCell>
                          <TableCell className="text-center">
                            {row.status === "WIN" ? (
                              <Badge variant="outline" className="bg-emerald-500/20 text-emerald-300 border-emerald-500/50 text-[10px] font-bold">
                                ✅ WIN
                              </Badge>
                            ) : row.status === "LOSS" ? (
                              <Badge variant="outline" className="bg-rose-500/20 text-rose-300 border-rose-500/50 text-[10px] font-bold">
                                ❌ LOSS
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="bg-cyan-500/20 text-cyan-300 border-cyan-500/40 text-[10px] font-bold">
                                ⏳ PENDING ({Math.ceil(row.remainingSeconds / 60)}m)
                              </Badge>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Empirical Historical Backtester Tab */}
        <TabsContent value="BACKTEST" className="space-y-4">
          <Card className="bg-card border-border border-t-2 border-t-emerald-500/70">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <Award className="w-5 h-5 text-emerald-400" />
                Binance Options &amp; Event Contracts — Empirical Multi-Coin Backtester
              </CardTitle>
              <CardDescription className="text-xs">
                Real Binance 15m + 1H + 4H + BTC historical candles (including Taker Buy/Sell Order Flow) par causal backtest. Event Contract breakeven 55.6% hai (1.80x payout par).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                <div>
                  <label className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">Coin / Portfolio</label>
                  <select
                    value={btSymbol}
                    onChange={(e) => setBtSymbol(e.target.value)}
                    className="w-full h-9 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-mono text-white"
                  >
                    <option value="ALL">ALL 10 CONFIGURED COINS</option>
                    {Array.from(new Set([...TOP_10_CRYPTO_COINS, ...(signalsData?.favoritePairs ?? []), selectedSymbol])).map((sym) => (
                      <option key={sym} value={sym}>{sym}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">History Window</label>
                  <select
                    value={btDays}
                    onChange={(e) => setBtDays(e.target.value as "30" | "90" | "180")}
                    className="w-full h-9 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-mono text-white"
                  >
                    <option value="30">Last 30 Days</option>
                    <option value="90">Last 90 Days (3 Months)</option>
                    <option value="180">Last 180 Days (6 Months)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">Engine Mode</label>
                  <select
                    value={btMode}
                    onChange={(e) => setBtMode(e.target.value as "HYBRID" | "EXHAUST_SNAP" | "SMC_SWEEP")}
                    className="w-full h-9 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-mono text-white"
                  >
                    <option value="HYBRID">HYBRID (1H Snap + 2H Sweep)</option>
                    <option value="EXHAUST_SNAP">1H Exhaustion Snap Only</option>
                    <option value="SMC_SWEEP">2H SMC Sweep Trend Only</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-mono uppercase text-zinc-400 block mb-1">Volatility Floor</label>
                  <select
                    value={btAtrFloor}
                    onChange={(e) => setBtAtrFloor(e.target.value as "0.35" | "0.40")}
                    className="w-full h-9 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-xs font-mono text-white"
                  >
                    <option value="0.35">Balanced (ATR ≥ 0.35%)</option>
                    <option value="0.40">High Volatility Only (ATR ≥ 0.40%)</option>
                  </select>
                </div>
                <Button onClick={() => void handleRunBacktest()} disabled={btLoading} className="h-9 bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-bold">
                  <Play className="w-3.5 h-3.5 mr-1.5" />
                  {btLoading ? "Backtesting..." : "Run Backtest"}
                </Button>
              </div>

              {btResults && (
                <div className="space-y-4 pt-2 border-t border-zinc-800">
                  <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                    <Card className="bg-zinc-950 border-zinc-800">
                      <CardContent className="p-3">
                        <div className="text-[10px] font-mono text-zinc-400">WIN RATE ({btResults.wins}/{btResults.totalSignals})</div>
                        <div className={cn("text-xl font-mono font-bold mt-0.5", btResults.winRate >= 56 ? "text-emerald-400" : "text-amber-300")}>
                          {btResults.winRate}%
                        </div>
                      </CardContent>
                    </Card>
                    <Card className="bg-zinc-950 border-zinc-800">
                      <CardContent className="p-3">
                        <div className="text-[10px] font-mono text-zinc-400">1ST vs 2ND HALF</div>
                        <div className="text-sm font-mono font-bold mt-1 text-white">
                          {btResults.firstHalfWinRate}% <span className="text-zinc-500">/</span> {btResults.secondHalfWinRate}%
                        </div>
                      </CardContent>
                    </Card>
                    <Card className="bg-zinc-950 border-zinc-800">
                      <CardContent className="p-3">
                        <div className="text-[10px] font-mono text-zinc-400">EVENT ROI / TRADE</div>
                        <div className={cn("text-xl font-mono font-bold mt-0.5", btResults.eventContractRoiPerTradePct >= 0 ? "text-emerald-400" : "text-rose-400")}>
                          {btResults.eventContractRoiPerTradePct > 0 ? "+" : ""}{btResults.eventContractRoiPerTradePct}%
                        </div>
                      </CardContent>
                    </Card>
                    <Card className="bg-zinc-950 border-zinc-800">
                      <CardContent className="p-3">
                        <div className="text-[10px] font-mono text-zinc-400">CALL/PUT OPTION ROI</div>
                        <div className={cn("text-xl font-mono font-bold mt-0.5", btResults.avgOptionHoldRoiPct >= 0 ? "text-cyan-400" : "text-rose-400")}>
                          {btResults.avgOptionHoldRoiPct > 0 ? "+" : ""}{btResults.avgOptionHoldRoiPct}%
                        </div>
                      </CardContent>
                    </Card>
                    <Card className="bg-zinc-950 border-zinc-800">
                      <CardContent className="p-3">
                        <div className="text-[10px] font-mono text-zinc-400">OPTION PROFIT FACTOR</div>
                        <div className="text-xl font-mono font-bold mt-0.5 text-white">{btResults.optionProfitFactor}</div>
                      </CardContent>
                    </Card>
                    <Card className="bg-zinc-950 border-zinc-800">
                      <CardContent className="p-3">
                        <div className="text-[10px] font-mono text-zinc-400">1H SNAP / 2H SWEEP</div>
                        <div className="text-sm font-mono font-bold mt-1 text-zinc-200">
                          {btResults.snapWinRate}% ({btResults.snapCount}) · {btResults.sweepWinRate}% ({btResults.sweepCount})
                        </div>
                      </CardContent>
                    </Card>
                  </div>

                  {btResults.equityCurve.length > 2 && (
                    <div className="h-56 w-full bg-zinc-950 border border-zinc-800 rounded p-3">
                      <div className="text-[10px] font-mono text-zinc-400 mb-1">
                        Simulated $1,000 Options Bankroll (5% stake/signal at 1.80x Event Payout)
                      </div>
                      <ResponsiveContainer width="100%" height="90%">
                        <LineChart data={btResults.equityCurve}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                          <XAxis dataKey="time" hide />
                          <YAxis stroke="#64748b" fontSize={11} domain={["auto", "auto"]} />
                          <Tooltip
                            contentStyle={{ backgroundColor: "#090d16", borderColor: "#1e293b", fontSize: 12 }}
                            labelFormatter={(v) => formatPktDateTime(String(v))}
                          />
                          <Line type="monotone" dataKey="balance" stroke="#10b981" strokeWidth={2} dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}

                  {btResults.perCoin.length > 0 && (
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="border-border">
                            <TableHead className="font-mono text-xs">COIN</TableHead>
                            <TableHead className="font-mono text-xs text-right">SIGNALS</TableHead>
                            <TableHead className="font-mono text-xs text-right">WINS</TableHead>
                            <TableHead className="font-mono text-xs text-right">WIN RATE</TableHead>
                            <TableHead className="font-mono text-xs text-right">EVENT NET UNITS</TableHead>
                            <TableHead className="font-mono text-xs text-right">AVG CALL/PUT ROI</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {btResults.perCoin.map((row) => (
                            <TableRow key={row.symbol} className="border-border font-mono text-xs">
                              <TableCell className="font-bold">{row.symbol}</TableCell>
                              <TableCell className="text-right">{row.signals}</TableCell>
                              <TableCell className="text-right">{row.wins}</TableCell>
                              <TableCell className={cn("text-right font-bold", row.winRate >= 56 ? "text-emerald-400" : "text-rose-400")}>
                                {row.winRate}%
                              </TableCell>
                              <TableCell className={cn("text-right", row.eventNetUnits >= 0 ? "text-emerald-400" : "text-rose-400")}>
                                {row.eventNetUnits > 0 ? "+" : ""}{row.eventNetUnits}u
                              </TableCell>
                              <TableCell className={cn("text-right", row.avgOptionRoiPct >= 0 ? "text-cyan-400" : "text-rose-400")}>
                                {row.avgOptionRoiPct > 0 ? "+" : ""}{row.avgOptionRoiPct}%
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  )}

                  {btResults.trades.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-xs font-mono uppercase text-zinc-400">
                        Recent Historical Signals (Latest {Math.min(25, btResults.trades.length)} Shown)
                      </div>
                      <div className="overflow-x-auto max-h-72 overflow-y-auto border border-zinc-800 rounded">
                        <Table>
                          <TableHeader>
                            <TableRow className="border-border">
                              <TableHead className="font-mono text-[11px]">COIN</TableHead>
                              <TableHead className="font-mono text-[11px]">SIGNAL</TableHead>
                              <TableHead className="font-mono text-[11px]">STRATEGY / HORIZON</TableHead>
                              <TableHead className="font-mono text-[11px]">ENTRY (PKT)</TableHead>
                              <TableHead className="font-mono text-[11px] text-right">MOVE %</TableHead>
                              <TableHead className="font-mono text-[11px] text-right">OPTION ROI</TableHead>
                              <TableHead className="font-mono text-[11px] text-center">RESULT</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {btResults.trades.slice(0, 25).map((t, idx) => (
                              <TableRow key={`${t.symbol}-${t.entryTime}-${idx}`} className="border-border font-mono text-xs">
                                <TableCell className="font-bold">{t.symbol}</TableCell>
                                <TableCell>
                                  <Badge variant="outline" className={cn("text-[10px]", t.direction === "UP" ? "text-emerald-400 border-emerald-500/30" : "text-rose-400 border-rose-500/30")}>
                                    {t.direction === "UP" ? "🟢 UP" : "🔴 DOWN"} ({t.confidence}%)
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-zinc-300">
                                  {t.setupType === "1H_EXHAUSTION_SNAP" ? "1H Snap" : "2H Sweep"} · {t.horizonMinutes}m
                                </TableCell>
                                <TableCell className="text-zinc-400">{formatPktDateTime(t.entryTime)}</TableCell>
                                <TableCell className={cn("text-right", t.movePct >= 0 ? "text-emerald-400" : "text-rose-400")}>
                                  {t.movePct > 0 ? "+" : ""}{t.movePct}%
                                </TableCell>
                                <TableCell className={cn("text-right", t.optionHoldRoiPct >= 0 ? "text-cyan-400" : "text-rose-400")}>
                                  {t.optionHoldRoiPct > 0 ? "+" : ""}{t.optionHoldRoiPct}%
                                </TableCell>
                                <TableCell className="text-center">
                                  <Badge variant="outline" className={cn("text-[10px]", t.eventWin ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40" : "bg-rose-500/15 text-rose-300 border-rose-500/40")}>
                                    {t.eventWin ? "WIN" : "LOSS"}
                                  </Badge>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
