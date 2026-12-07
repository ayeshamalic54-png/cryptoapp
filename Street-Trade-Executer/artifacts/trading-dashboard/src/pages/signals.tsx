import {
  useGetSignals,
  getGetSignalsQueryKey,
  useGetConfig,
  useExecuteTrade,
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { cn, formatCryptoPrice, formatUsdt, formatPktDateTime } from "@/lib/utils";
import { Zap, Copy, TrendingUp, Award, Layers, Activity } from "lucide-react";

export default function Signals() {
  const executeTrade = useExecuteTrade();
  const { toast } = useToast();
  const isReadOnly = localStorage.getItem("wasee_role")?.toLowerCase() === "user";

  const { data: signals, isLoading: isSignalsLoading } = useGetSignals(
    { limit: 100 },
    { query: { queryKey: getGetSignalsQueryKey({ limit: 100 }) } }
  );
  const { data: config, isLoading: isConfigLoading } = useGetConfig({
    query: { queryKey: ["config"] },
  });

  const isLoading = isSignalsLoading || isConfigLoading;

  const normalizeSignal = (sig: any) => {
    const isLong = String(sig.action || "").toUpperCase().includes("BUY");
    const entry = Number(sig.priceA ?? 0);
    const sl = Number(sig.sl ?? sig.beta ?? 0);
    const tp2 = Number(sig.tp2 ?? sig.tp ?? sig.priceB ?? 0);
    const tp1 = Number(sig.tp1 ?? tp2);
    const slDist = entry > 0 && sl > 0 ? Math.abs(entry - sl) : 0;
    const tp2Rrr =
      Number(sig.zScore ?? 0) > 0
        ? Number(sig.zScore)
        : slDist > 0 && tp2 > 0
        ? Number((Math.abs(tp2 - entry) / slDist).toFixed(2))
        : 0;
    const tp1Rrr = slDist > 0 && tp1 > 0 ? Number((Math.abs(tp1 - entry) / slDist).toFixed(2)) : tp2Rrr;
    const slPct = entry > 0 && slDist > 0 ? (slDist / entry) * 100 : 0;
    const marginPct = Number(sig.marginPct ?? sig.obi ?? 0);
    const lev = Number(sig.leverage ?? sig.alpha ?? (config as any)?.leverage ?? 5);
    const qty = Number(sig.signalLots ?? sig.totalLots ?? 0);
    const execMode = String(sig.executionMode ?? "M5_STRICT").toUpperCase();
    const isM1 = execMode === "M1_LTF";
    const qualityScore = Number(sig.qualityScore ?? 0);
    const poiKind = String(sig.poiKind ?? "FVG");
    const retraceRatio = Number(sig.retraceRatio ?? 0);
    const tradesList = Array.isArray(sig.trades) ? sig.trades : [];
    const status = String(
      sig.signalStatus ??
        (tradesList.length > 0
          ? tradesList.every((t: any) => t.status === "CLOSED")
            ? (sig.totalProfit ?? 0) >= 0
              ? "CLOSED_WIN"
              : "CLOSED_LOSS"
            : "OPEN"
          : "EXECUTED")
    ).toUpperCase();
    const pnlUsdt = sig.totalProfit != null ? Number(sig.totalProfit) : null;
    const hasDualTp = tp1 > 0 && tp2 > 0 && Math.abs(tp2 - tp1) > entry * 0.0002;
    return {
      isLong,
      entry,
      sl,
      tp1,
      tp2,
      tp1Rrr,
      tp2Rrr,
      slPct,
      marginPct,
      lev,
      qty,
      isM1,
      execMode,
      qualityScore,
      poiKind,
      retraceRatio,
      tradesList,
      status,
      pnlUsdt,
      hasDualTp,
    };
  };

  const handleExecuteSignal = (sig: any) => {
    const d = normalizeSignal(sig);
    const dir = d.isLong ? "BUY" : "SELL";
    const fallbackQty = d.qty > 0 ? d.qty : Number((config as any)?.defaultLots ?? 0.01) || 0.01;
    const slPct = d.slPct > 0.1 ? Number(d.slPct.toFixed(2)) : Number((config as any)?.maxSlPct ?? 1.2);
    const tpPct =
      d.entry > 0 && d.tp2 > 0
        ? Number(((Math.abs(d.tp2 - d.entry) / d.entry) * 100).toFixed(2))
        : Number((slPct * 2).toFixed(2));

    executeTrade.mutate(
      { data: { symbol: sig.symbolA, direction: dir, lots: fallbackQty, slPips: slPct, tpPips: tpPct, comment: `MANUAL_SIG_${sig.id}` } },
      {
        onSuccess: () => {
          toast({
            title: "🚀 Crypto Futures Order Queued",
            description: `${dir === "BUY" ? "LONG" : "SHORT"} ${sig.symbolA} (${fallbackQty} units · ${d.lev}x) sent to Binance engine.`,
          });
        },
        onError: () => {
          toast({ title: `Failed to queue ${dir} ${sig.symbolA}`, variant: "destructive" });
        },
      }
    );
  };

  const handleCopySignal = (sig: any) => {
    const d = normalizeSignal(sig);
    const modeTitle = d.isM1 ? "6-CONDITION M1 LTF ENGINE ⚡" : "7-CONDITION M5 SMC ENGINE 🟢";
    const actStr = d.isLong ? "MARKET LONG (BUY) 🟢" : "MARKET SHORT (SELL) 🔴";
    const tpBlock = d.hasDualTp
      ? `🎯 *TP1 (50% Partial Book):* \`$${formatCryptoPrice(d.tp1)} USDT\` *(${d.tp1Rrr.toFixed(2)}R)*\n🚀 *TP2 (50% Final Runner):* \`$${formatCryptoPrice(d.tp2)} USDT\` *(${d.tp2Rrr.toFixed(2)}R)*`
      : `🎯 *TAKE PROFIT (TP):* \`$${formatCryptoPrice(d.tp2)} USDT\` *(${d.tp2Rrr.toFixed(2)}R)*`;
    const pnlLine =
      d.pnlUsdt != null ? `\n💰 *REALIZED P&L:* \`${formatUsdt(d.pnlUsdt, true)}\`` : "";
    const text =
      `⚡ *[CRYPTO PURE SMC/ICT — BINANCE USDT-M]* ⚡\n` +
      `📊 *ENGINE:* \`${modeTitle}\`${d.qualityScore > 0 ? ` | *Quality:* \`${d.qualityScore.toFixed(1)}/100\`` : ""}\n` +
      `${d.isLong ? "🟢" : "🔴"} *ACTION:* \`${actStr}\` · **${sig.symbolA}** (${d.lev}x)\n` +
      `⏱ *TIME:* \`${formatPktDateTime(sig.timestamp)} PKT\`\n\n` +
      `📥 *ENTRY PRICE:* \`$${formatCryptoPrice(d.entry)} USDT\`\n` +
      `⛔ *STOP LOSS (SL):* \`$${formatCryptoPrice(d.sl)} USDT\` *(-${d.slPct.toFixed(2)}%)*\n` +
      `${tpBlock}\n` +
      `📦 *QTY / MARGIN:* \`${d.qty > 0 ? d.qty : "Auto"}\` units | \`${d.marginPct.toFixed(1)}% Margin\`` +
      pnlLine;

    navigator.clipboard
      .writeText(text)
      .then(() => {
        toast({
          title: "📋 Crypto Signal Copied (USDT)!",
          description: `${sig.symbolA} Dual-TP USDT card copied for Discord / Telegram / WhatsApp.`,
        });
      })
      .catch(() => {
        toast({ title: "Copy Failed", variant: "destructive" });
      });
  };

  const rows = Array.isArray(signals) ? signals : [];
  const closedSignals = rows.filter((s: any) => s.totalProfit != null);
  const winsCount = closedSignals.filter((s: any) => Number(s.totalProfit ?? 0) >= 0).length;
  const winRate = closedSignals.length > 0 ? (winsCount / closedSignals.length) * 100 : 0;
  const totalPnlUsdt = closedSignals.reduce((acc: number, s: any) => acc + Number(s.totalProfit ?? 0), 0);
  const avgRrr =
    rows.length > 0
      ? rows.reduce((acc: number, s: any) => acc + Number(s.zScore ?? 0), 0) / rows.length
      : 0;

  return (
    <div className="flex flex-col h-full overflow-auto bg-zinc-950 p-3 sm:p-6 space-y-5">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-gradient-to-r from-[#081519] via-[#0c1424] to-[#111827] px-4 py-3.5 shadow-lg">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Crypto Pure SMC / ICT Signal Terminal
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-zinc-300 mt-0.5">
            7-Condition M5 SMC (M15 Bias &amp; Targets) · Fib ≥50% OTE · OB/FVG POI · Dual M15 Targets (TP1 + TP2) · 100% USDT
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono text-xs px-3 py-1 bg-cyan-500/15 text-cyan-300 border-cyan-500/40">
            BINANCE USDT-M
          </Badge>
          <Badge variant="outline" className="font-mono text-xs px-3 py-1 bg-emerald-500/15 text-emerald-300 border-emerald-500/40 font-bold">
            {(config as any)?.accountMode === "PERSONAL" ? "💎 PERSONAL FUTURES" : "🛡️ BLUE GUARDIAN PROP"} ({Number((config as any)?.leverage ?? 5)}x)
          </Badge>
        </div>
      </div>

      {/* KPI Cards Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="bg-[#0b101b] border-zinc-800 border-t-2 border-t-cyan-400">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-mono uppercase text-zinc-400">Total SMC Signals</div>
              <div className="text-xl font-black font-mono text-white mt-0.5">{rows.length}</div>
            </div>
            <Layers className="w-5 h-5 text-cyan-400" />
          </CardContent>
        </Card>
        <Card className="bg-[#0b101b] border-zinc-800 border-t-2 border-t-emerald-400">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-mono uppercase text-zinc-400">Settled Win Rate</div>
              <div className="text-xl font-black font-mono text-emerald-400 mt-0.5">
                {closedSignals.length > 0 ? `${winRate.toFixed(1)}%` : "—"}
              </div>
            </div>
            <Award className="w-5 h-5 text-emerald-400" />
          </CardContent>
        </Card>
        <Card className="bg-[#0b101b] border-zinc-800 border-t-2 border-t-amber-400">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-mono uppercase text-zinc-400">Realized Signal P&amp;L</div>
              <div className={cn("text-xl font-black font-mono mt-0.5", totalPnlUsdt >= 0 ? "text-emerald-400" : "text-rose-400")}>
                {closedSignals.length > 0 ? formatUsdt(totalPnlUsdt, true) : "$0.00 USDT"}
              </div>
            </div>
            <TrendingUp className="w-5 h-5 text-amber-400" />
          </CardContent>
        </Card>
        <Card className="bg-[#0b101b] border-zinc-800 border-t-2 border-t-violet-400">
          <CardContent className="p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-mono uppercase text-zinc-400">Avg Runner Target</div>
              <div className="text-xl font-black font-mono text-violet-300 mt-0.5">
                {avgRrr > 0 ? `1 : ${avgRrr.toFixed(2)} R` : "—"}
              </div>
            </div>
            <Activity className="w-5 h-5 text-violet-400" />
          </CardContent>
        </Card>
      </div>

      {/* Main Signal Table Card */}
      <Card className="bg-[#0b101b] border-zinc-800 shadow-2xl">
        <CardContent className="p-0 overflow-x-auto">
          {isLoading ? (
            <div className="p-6 space-y-4">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : rows.length === 0 ? (
            <div className="text-sm text-zinc-400 py-14 text-center font-mono">
              Clean post-SMC slate active — awaiting next verified 6/7-Condition Futures USDT signal.
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-[#090d16] border-b border-zinc-800">
                <TableRow className="border-zinc-800 hover:bg-transparent">
                  <TableHead className="font-mono text-[11px] text-zinc-400">TIME (PKT)</TableHead>
                  <TableHead className="font-mono text-[11px] text-zinc-400">ACTION</TableHead>
                  <TableHead className="font-mono text-[11px] text-zinc-400">COIN (USDT-M)</TableHead>
                  <TableHead className="font-mono text-[11px] text-zinc-400 text-right">ENTRY ($)</TableHead>
                  <TableHead className="font-mono text-[11px] text-rose-400 text-right">SL ($)</TableHead>
                  <TableHead className="font-mono text-[11px] text-emerald-400 text-right">TP1 / TP2 TARGETS</TableHead>
                  <TableHead className="font-mono text-[11px] text-zinc-400 text-center">STATUS</TableHead>
                  <TableHead className="font-mono text-[11px] text-zinc-400 text-right">QTY / MARGIN</TableHead>
                  <TableHead className="font-mono text-[11px] text-zinc-400 text-right">P&amp;L (USDT)</TableHead>
                  <TableHead className="font-mono text-[11px] text-zinc-400 text-right">SMC ENGINE</TableHead>
                  <TableHead className="font-mono text-[11px] text-zinc-400 text-center">ACTIONS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((sig: any) => {
                  const d = normalizeSignal(sig);
                  return (
                    <TableRow key={sig.id} className="border-zinc-800/80 hover:bg-slate-900/60 transition-colors">
                      <TableCell className="font-mono text-xs text-zinc-400 whitespace-nowrap">
                        {formatPktDateTime(sig.timestamp)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px] font-mono font-bold whitespace-nowrap",
                            d.isLong
                              ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                              : "bg-rose-500/15 text-rose-300 border-rose-500/40"
                          )}
                        >
                          {d.isLong ? "🟢 LONG" : "🔴 SHORT"}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-black text-white">{sig.symbolA}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                            {d.lev}x
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-right font-bold text-sky-300">
                        ${formatCryptoPrice(d.entry)}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-right">
                        <div className="text-rose-400 font-bold">${formatCryptoPrice(d.sl)}</div>
                        {d.slPct > 0 && <div className="text-[10px] text-rose-300/70">-{d.slPct.toFixed(2)}%</div>}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-right whitespace-nowrap">
                        {d.hasDualTp ? (
                          <div className="space-y-0.5">
                            <div className="text-emerald-300 font-bold">
                              🎯 ${formatCryptoPrice(d.tp1)} <span className="text-[10px] text-emerald-400/80">({d.tp1Rrr.toFixed(2)}R)</span>
                            </div>
                            <div className="text-cyan-300 font-bold">
                              🚀 ${formatCryptoPrice(d.tp2)} <span className="text-[10px] text-cyan-400/80">({d.tp2Rrr.toFixed(2)}R)</span>
                            </div>
                          </div>
                        ) : (
                          <div className="text-emerald-400 font-bold">
                            🎯 ${formatCryptoPrice(d.tp2)} <span className="text-[10px] text-sky-400">({d.tp2Rrr.toFixed(2)}R)</span>
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-[10px] font-mono font-bold whitespace-nowrap",
                            d.status === "CLOSED_WIN"
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-400"
                              : d.status === "CLOSED_LOSS"
                              ? "bg-rose-500/20 text-rose-300 border-rose-400"
                              : d.status === "OPEN" || d.status === "EXECUTED"
                              ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/40"
                              : d.status === "DISCARDED"
                              ? "bg-zinc-800 text-zinc-400 border-zinc-700"
                              : "bg-amber-500/15 text-amber-300 border-amber-500/40"
                          )}
                        >
                          {d.status === "CLOSED_WIN"
                            ? "CLOSED WIN 🟢"
                            : d.status === "CLOSED_LOSS"
                            ? "CLOSED LOSS 🔴"
                            : d.status === "SIGNAL_ONLY"
                            ? "SIGNAL ONLY 📢"
                            : d.status === "DISCARDED"
                            ? "GUARDED 🚫"
                            : d.hasDualTp
                            ? "TP1+TP2 ACTIVE"
                            : d.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-right whitespace-nowrap">
                        <div className="text-white font-semibold">{d.qty > 0 ? d.qty : "—"}</div>
                        <div className="text-[10px] text-zinc-400">{d.marginPct.toFixed(1)}% Mgn</div>
                      </TableCell>
                      <TableCell
                        className={cn(
                          "font-mono text-xs text-right font-black whitespace-nowrap",
                          d.pnlUsdt != null ? (d.pnlUsdt >= 0 ? "text-emerald-400" : "text-rose-400") : "text-zinc-500"
                        )}
                      >
                        {d.pnlUsdt != null ? formatUsdt(d.pnlUsdt, true) : "—"}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="flex flex-col items-end gap-0.5">
                          <Badge
                            variant="outline"
                            className={cn(
                              "font-mono text-[10px] font-bold",
                              d.isM1
                                ? "bg-violet-500/15 text-violet-300 border-violet-500/40"
                                : "bg-emerald-500/15 text-emerald-300 border-emerald-500/40"
                            )}
                          >
                            {d.isM1 ? "M1 LTF 6-Cond ⚡" : "M5 SMC 7-Cond 🟢"}
                          </Badge>
                          {(d.qualityScore > 0 || d.poiKind) && (
                            <span className="text-[10px] font-mono text-zinc-400">
                              {d.poiKind}
                              {d.qualityScore > 0 ? ` · Q:${d.qualityScore.toFixed(0)}` : ""}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <Button
                            onClick={() => handleExecuteSignal(sig)}
                            size="sm"
                            disabled={executeTrade.isPending || isReadOnly}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-[10px] font-bold h-7 px-2"
                          >
                            <Zap className="w-3 h-3 mr-0.5" /> EXEC
                          </Button>
                          <Button
                            onClick={() => handleCopySignal(sig)}
                            size="sm"
                            className="bg-zinc-800 hover:bg-zinc-700 text-cyan-300 border border-cyan-500/30 font-mono text-[10px] font-bold h-7 px-2"
                          >
                            <Copy className="w-3 h-3 mr-0.5" /> COPY
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
