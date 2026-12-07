import { Router } from "express";
import { db } from "@workspace/db";
import { signalsTable, tradesTable, botStateTable } from "@workspace/db";
import { desc, eq, inArray } from "drizzle-orm";
import { GetSignalsQueryParams } from "@workspace/api-zod";

const router = Router();

router.get("/signals", async (req, res) => {
  try {
    const parsed = GetSignalsQueryParams.safeParse(req.query);
    const limit = parsed.success ? (parsed.data.limit ?? 30) : 30;
    const includeLegacy = req.query.all === "true";

    const [botRows, rows] = await Promise.all([
      db.select().from(botStateTable).where(eq(botStateTable.id, 1)).limit(1),
      db.select().from(signalsTable).orderBy(desc(signalsTable.timestamp)).limit(limit),
    ]);

    const resetAtMs =
      !includeLegacy && botRows[0]?.metricsResetAt ? new Date(botRows[0].metricsResetAt).getTime() : 0;

    const filteredRows = rows.filter((s) => {
      if (resetAtMs && s.timestamp && s.timestamp.getTime() < resetAtMs) return false;
      return true;
    });

    const signalIds = filteredRows.map((s) => s.id);
    const trades =
      signalIds.length > 0
        ? await db.select().from(tradesTable).where(inArray(tradesTable.signalId, signalIds))
        : [];

    return res.json(
      filteredRows.map((s) => {
        const tradesForSignal = trades.filter((t) => t.signalId === s.id);
        const totalLots = tradesForSignal.reduce((sum, t) => sum + Number(t.lots), 0);
        const hasProfitVal = tradesForSignal.some((t) => t.profit != null);
        const totalProfit = hasProfitVal
          ? tradesForSignal.reduce((sum, t) => sum + Number(t.profit ?? 0), 0)
          : null;

        const firstTrade = tradesForSignal[0];
        const entryP = Number(s.priceA ?? 0);
        const slVal = s.sl != null && Number(s.sl) > 0 ? Number(s.sl) : firstTrade?.sl != null ? Number(firstTrade.sl) : Number(s.beta ?? 0);
        const tp2Val = s.tp2 != null && Number(s.tp2) > 0 ? Number(s.tp2) : firstTrade?.tp != null ? Number(firstTrade.tp) : Number(s.priceB ?? 0);
        const tp1Val = s.tp1 != null && Number(s.tp1) > 0 ? Number(s.tp1) : firstTrade?.tp1 != null ? Number(firstTrade.tp1) : tp2Val;
        const execMode =
          s.executionMode && String(s.executionMode).trim()
            ? String(s.executionMode)
            : firstTrade?.comment?.includes("_M1_")
            ? "M1_LTF"
            : "M5_STRICT";
        const resolvedStatus =
          tradesForSignal.length > 0
            ? tradesForSignal.every((t) => t.status === "CLOSED")
              ? (totalProfit ?? 0) >= 0
                ? "CLOSED_WIN"
                : "CLOSED_LOSS"
              : "OPEN"
            : String(s.signalStatus ?? "SIGNAL_ONLY");

        return {
          id: s.id,
          timestamp: s.timestamp?.toISOString() ?? new Date().toISOString(),
          symbolA: s.symbolA,
          symbolB: s.symbolB,
          priceA: entryP,
          priceB: Number(s.priceB),
          beta: Number(s.beta),
          alpha: Number(s.alpha),
          zScore: Number(s.zScore),
          obi: Number(s.obi),
          action: s.action,
          sl: slVal > 0 ? slVal : undefined,
          tp: tp2Val > 0 ? tp2Val : undefined,
          tp1: tp1Val > 0 ? tp1Val : undefined,
          tp2: tp2Val > 0 ? tp2Val : undefined,
          executionMode: execMode,
          qualityScore: Number(s.qualityScore ?? 0),
          signalStatus: resolvedStatus,
          poiKind: s.poiKind ?? "FVG",
          retraceRatio: Number(s.retraceRatio ?? 0),
          leverage: Number(s.alpha || 5),
          marginPct: Number(s.obi || 0),
          signalLots: totalLots > 0 ? totalLots : Number(s.signalLots ?? 0) || undefined,
          totalLots: totalLots > 0 ? totalLots : Number(s.signalLots ?? 0) || undefined,
          totalProfit: totalProfit !== null ? totalProfit : undefined,
          trades: tradesForSignal.map((t) => ({
            ticket: Number(t.ticket),
            symbol: t.symbol,
            lots: Number(t.lots),
            status: t.status,
            profit: t.profit != null ? Number(t.profit) : null,
            sl: t.sl != null ? Number(t.sl) : null,
            tp: t.tp != null ? Number(t.tp) : null,
            tp1: (t as any).tp1 != null ? Number((t as any).tp1) : null,
            comment: t.comment,
          })),
        };
      })
    );
  } catch (err) {
    req.log.error({ err }, "Failed to get signals");
    return res.status(500).json({ error: "Failed to get signals" });
  }
});

export default router;
