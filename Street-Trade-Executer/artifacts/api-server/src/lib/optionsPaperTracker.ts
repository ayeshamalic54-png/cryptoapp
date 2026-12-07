import { pool } from "@workspace/db";
import { logger } from "./logger";
import { fetchBinanceKlinesWithMeta } from "../routes/binance";
import {
  fetchPaginatedHistoricalKlines,
  type CoinOptionsAdvisory,
} from "./optionsEngine";

export interface OptionsPaperSignalRecord {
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

export interface OptionsPaperSummary {
  totalTracked: number;
  resolvedCount: number;
  wins: number;
  losses: number;
  pendingCount: number;
  winRatePct: number;
  eventNetUnits: number;
  avgMovePct: number;
}

export interface OptionsPaperSnapshot {
  summary: OptionsPaperSummary;
  history: OptionsPaperSignalRecord[];
  latestBySymbol: Record<string, OptionsPaperSignalRecord>;
}

let syncInFlight: Promise<void> | null = null;
let trackerTimer: NodeJS.Timeout | null = null;
let trackerStartupTimer: NodeJS.Timeout | null = null;

function mapDbRow(r: any, nowMs: number): OptionsPaperSignalRecord {
  const dir: "UP" | "DOWN" = String(r.direction).toUpperCase() === "DOWN" ? "DOWN" : "UP";
  const statusRaw = String(r.status || "PENDING").toUpperCase();
  const status: "PENDING" | "WIN" | "LOSS" =
    statusRaw === "WIN" ? "WIN" : statusRaw === "LOSS" ? "LOSS" : "PENDING";
  const sigMs = Number(r.signal_bar_time_ms);
  const expMs = Number(r.expiry_time_ms);
  const movePct = r.move_pct !== null && r.move_pct !== undefined ? Number(r.move_pct) : null;
  const eventUnitPnl =
    status === "WIN" ? 0.8 : status === "LOSS" ? -1.0 : null;

  return {
    id: Number(r.id),
    symbol: String(r.symbol),
    direction: dir,
    setupType: String(r.setup_type || ""),
    confidence: Number(r.confidence || 0),
    horizonMinutes: Number(r.horizon_minutes || 60),
    signalBarTimeMs: sigMs,
    signalBarIso: new Date(sigMs).toISOString(),
    expiryTimeMs: expMs,
    expiryIso: new Date(expMs).toISOString(),
    entryPrice: Number(r.entry_price || 0),
    exitPrice: r.exit_price !== null && r.exit_price !== undefined ? Number(r.exit_price) : null,
    targetPrice: Number(r.target_price || 0),
    invalidationPrice: Number(r.invalidation_price || 0),
    contractSymbol: r.contract_symbol ? String(r.contract_symbol) : null,
    movePct,
    eventUnitPnl,
    status,
    remainingSeconds: status === "PENDING" ? Math.max(0, Math.round((expMs - nowMs) / 1000)) : 0,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date(sigMs).toISOString(),
    resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
  };
}

export async function recordConfirmedPaperSignals(advisories: CoinOptionsAdvisory[]): Promise<void> {
  const triggered = advisories.filter(
    (a) => (a.action === "UP" || a.action === "DOWN") && a.bestHorizonMinutes > 0 && a.livePrice > 0 && a.signalBarTimeMs > 0
  );
  if (triggered.length === 0) return;

  for (const a of triggered) {
    const expiryTimeMs = a.signalBarTimeMs + a.bestHorizonMinutes * 60_000;
    try {
      await pool.query(
        `INSERT INTO options_paper_signals (
           symbol, direction, setup_type, confidence, horizon_minutes,
           signal_bar_time_ms, expiry_time_ms, entry_price, target_price,
           invalidation_price, contract_symbol, status
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'PENDING')
         ON CONFLICT (symbol, signal_bar_time_ms) DO NOTHING`,
        [
          a.symbol,
          a.action,
          a.setupType,
          a.confidence,
          a.bestHorizonMinutes,
          a.signalBarTimeMs,
          expiryTimeMs,
          a.livePrice,
          a.targetPrice,
          a.invalidationPrice,
          a.suggestedContract?.contractSymbol ?? null,
        ]
      );
    } catch (err) {
      logger.warn({ err, symbol: a.symbol }, "Failed to insert options_paper_signals row");
    }
  }
}

export async function resolveExpiredPaperSignals(): Promise<void> {
  const nowMs = Date.now();
  const res = await pool.query(
    `SELECT * FROM options_paper_signals
     WHERE status = 'PENDING' AND expiry_time_ms <= $1
     ORDER BY expiry_time_ms ASC
     LIMIT 25`,
    [nowMs]
  );
  if (res.rows.length === 0) return;

  const bySymbol = new Map<string, any[]>();
  for (const row of res.rows) {
    const sym = String(row.symbol);
    const list = bySymbol.get(sym) ?? [];
    list.push(row);
    bySymbol.set(sym, list);
  }

  for (const [sym, rows] of bySymbol.entries()) {
    try {
      const oldestExp = Math.min(...rows.map((r) => Number(r.expiry_time_ms)));
      const ageMs = nowMs - oldestExp;
      const interval: "5m" | "15m" = ageMs < 4 * 3_600_000 ? "5m" : "15m";
      const intervalMs = interval === "5m" ? 300_000 : 900_000;
      let bars = (await fetchBinanceKlinesWithMeta(sym, interval, 100)).bars;

      if (bars.length === 0 || bars[0]!.time > oldestExp) {
        bars = await fetchPaginatedHistoricalKlines(sym, "15m", oldestExp - 900_000, nowMs);
      }

      for (const row of rows) {
        const expMs = Number(row.expiry_time_ms);
        const entryPrice = Number(row.entry_price);
        if (entryPrice <= 0) continue;

        const barStep = ageMs < 4 * 3_600_000 && bars.length > 0 && bars[1] && bars[1].time - bars[0]!.time <= 360_000 ? 300_000 : 900_000;
        const exitBar =
          bars.find((b) => b.time + barStep >= expMs && b.time + barStep <= nowMs + 1500) ??
          (nowMs - expMs >= 60_000 && bars.length > 0 && bars[bars.length - 1]!.time + barStep <= nowMs + 1500
            ? bars[bars.length - 1]
            : null);

        if (!exitBar) continue;

        const exitPrice = Number(exitBar.close);
        const dir = String(row.direction).toUpperCase() === "DOWN" ? "DOWN" : "UP";
        const rawMovePct =
          dir === "UP"
            ? ((exitPrice - entryPrice) / entryPrice) * 100
            : ((entryPrice - exitPrice) / entryPrice) * 100;
        const movePct = Math.max(-99999, Math.min(99999, Number(rawMovePct.toFixed(4))));
        const isWin = dir === "UP" ? exitPrice > entryPrice : exitPrice < entryPrice;
        const newStatus = isWin ? "WIN" : "LOSS";

        await pool.query(
          `UPDATE options_paper_signals
           SET exit_price = $1,
               move_pct = $2,
               status = $3,
               resolved_at = CURRENT_TIMESTAMP
           WHERE id = $4 AND status = 'PENDING'`,
          [exitPrice, movePct, newStatus, Number(row.id)]
        );
      }
    } catch (err) {
      logger.warn({ err, symbol: sym }, "Failed to resolve pending options_paper_signals");
    }
  }
}

export async function syncPaperSignalsWithAdvisories(advisories: CoinOptionsAdvisory[]): Promise<void> {
  if (syncInFlight) {
    await syncInFlight;
    return;
  }
  syncInFlight = (async () => {
    await recordConfirmedPaperSignals(advisories);
    await resolveExpiredPaperSignals();
  })().finally(() => {
    syncInFlight = null;
  });
  await syncInFlight;
}

export async function getPaperTrackerSnapshot(limit = 40): Promise<OptionsPaperSnapshot> {
  const nowMs = Date.now();
  const [aggRes, histRes] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS total_tracked,
        COUNT(*) FILTER (WHERE status IN ('WIN', 'LOSS'))::int AS resolved_count,
        COUNT(*) FILTER (WHERE status = 'WIN')::int AS wins,
        COUNT(*) FILTER (WHERE status = 'LOSS')::int AS losses,
        COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending_count,
        COALESCE(AVG(move_pct) FILTER (WHERE status IN ('WIN', 'LOSS')), 0)::float AS avg_move_pct
      FROM options_paper_signals
    `),
    pool.query(
      `SELECT * FROM options_paper_signals ORDER BY signal_bar_time_ms DESC, id DESC LIMIT $1`,
      [Math.min(100, Math.max(10, limit))]
    ),
  ]);

  const agg = aggRes.rows[0] || {};
  const wins = Number(agg.wins || 0);
  const losses = Number(agg.losses || 0);
  const resolvedCount = Number(agg.resolved_count || 0);
  const winRatePct = resolvedCount > 0 ? Number(((wins / resolvedCount) * 100).toFixed(1)) : 0;
  const eventNetUnits = Number((wins * 0.8 - losses * 1.0).toFixed(2));
  const history = histRes.rows.map((r) => mapDbRow(r, nowMs));

  const latestBySymbol: Record<string, OptionsPaperSignalRecord> = {};
  for (const item of history) {
    if (!latestBySymbol[item.symbol]) {
      latestBySymbol[item.symbol] = item;
    }
  }

  return {
    summary: {
      totalTracked: Number(agg.total_tracked || 0),
      resolvedCount,
      wins,
      losses,
      pendingCount: Number(agg.pending_count || 0),
      winRatePct,
      eventNetUnits,
      avgMovePct: Number(Number(agg.avg_move_pct || 0).toFixed(2)),
    },
    history,
    latestBySymbol,
  };
}

export function startOptionsPaperTracker(refreshSignalsTick: () => Promise<void>): void {
  if (trackerTimer || trackerStartupTimer) return;
  const runTick = async () => {
    try {
      await resolveExpiredPaperSignals();
      await refreshSignalsTick();
    } catch (err) {
      logger.warn({ err }, "Options paper tracker tick failed");
    }
  };
  trackerStartupTimer = setTimeout(() => {
    void runTick();
    trackerTimer = setInterval(() => {
      void runTick();
    }, 90_000);
    if (typeof trackerTimer.unref === "function") trackerTimer.unref();
  }, 15_000);
  if (typeof trackerStartupTimer.unref === "function") trackerStartupTimer.unref();
}
