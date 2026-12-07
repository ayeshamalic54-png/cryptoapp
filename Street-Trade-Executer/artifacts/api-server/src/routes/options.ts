import { Router } from "express";
import { db, botStateTable } from "@workspace/db";
import { desc } from "drizzle-orm";
import { fetchBinanceKlinesWithMeta, resolveLiveBinanceSymbol, TOP_10_CRYPTO_COINS } from "./binance";
import { fetchLivePriceMap } from "./prices";
import { parseFavoritePairs, resolveBinanceSymbol, type OhlcBar } from "../lib/smcEngine";
import {
  analyzeCoinOptions,
  computeIndicators,
  fetchPaginatedHistoricalKlines,
  getClosedBars,
  runOptionsBacktest,
  type CoinOptionsAdvisory,
  type OptionsBacktestResponse,
} from "../lib/optionsEngine";
import {
  getPaperTrackerSnapshot,
  resolveExpiredPaperSignals,
  syncPaperSignalsWithAdvisories,
} from "../lib/optionsPaperTracker";

const router = Router();

let signalsCache: { ts: number; payload: any } | null = null;
let inFlightSignals: Promise<any> | null = null;
const backtestCache = new Map<string, { ts: number; data: OptionsBacktestResponse }>();

function computeBtcRegimeSummary(btc1hClosed: OhlcBar[], btc4hClosed: OhlcBar[], btcLivePrice: number) {
  if (btc1hClosed.length < 25 || btc4hClosed.length < 52) {
    return { trend: "MIXED" as const, btcPrice: btcLivePrice, label: "Loading BTC Regime..." };
  }
  const ind1 = computeIndicators(btc1hClosed, 365 * 24);
  const ind4 = computeIndicators(btc4hClosed, 365 * 6);
  const i1 = btc1hClosed.length - 1;
  const i4 = btc4hClosed.length - 1;
  const bull = btc1hClosed[i1]!.close >= ind1.ema20[i1]! && btc4hClosed[i4]!.close >= ind4.ema20[i4]!;
  const bear = btc1hClosed[i1]!.close <= ind1.ema20[i1]! && btc4hClosed[i4]!.close <= ind4.ema20[i4]!;
  if (bull) {
    return {
      trend: "UP" as const,
      btcPrice: btcLivePrice || btc1hClosed[i1]!.close,
      label: "BTC 1H + 4H Bullish (Altcoin CALLs Supported)",
    };
  }
  if (bear) {
    return {
      trend: "DOWN" as const,
      btcPrice: btcLivePrice || btc1hClosed[i1]!.close,
      label: "BTC 1H + 4H Bearish (Altcoin PUTs Supported)",
    };
  }
  return {
    trend: "MIXED" as const,
    btcPrice: btcLivePrice || btc1hClosed[i1]!.close,
    label: "BTC 1H vs 4H Mixed (Only Exhaustion Snap Setups Active)",
  };
}

function calcChangePct24h(bars15m: OhlcBar[]): number {
  if (bars15m.length < 2) return 0;
  const latest = bars15m[bars15m.length - 1]!.close;
  const idx24h = Math.max(0, bars15m.length - 97);
  const refOpen = bars15m[idx24h]!.open;
  if (refOpen <= 0) return 0;
  return ((latest - refOpen) / refOpen) * 100;
}

async function computeConfiguredCoinSignals() {
  const [botRows, livePrices] = await Promise.all([
    db.select().from(botStateTable).orderBy(desc(botStateTable.id)).limit(1),
    fetchLivePriceMap().catch(() => ({} as Record<string, number>)),
  ]);
  const botRow = botRows[0] as any;
  const activePair = await resolveLiveBinanceSymbol(String(botRow?.activePair || "BTCUSDT"));
  const favPairs = parseFavoritePairs(botRow?.favoritePairs);
  const topSet = new Set(TOP_10_CRYPTO_COINS);
  const favSet = new Set(favPairs);

  const orderedSet = new Set<string>(TOP_10_CRYPTO_COINS);
  if (activePair) orderedSet.add(activePair);
  for (const f of favPairs) {
    orderedSet.add(await resolveLiveBinanceSymbol(f));
  }
  const coinList = Array.from(orderedSet);

  // Fetch BTC 1H + 4H once and reuse for every altcoin's Market-Leader gate
  const [btc15Res, btc1hRes, btc4hRes] = await Promise.all([
    fetchBinanceKlinesWithMeta("BTCUSDT", "15m", 120),
    fetchBinanceKlinesWithMeta("BTCUSDT", "1h", 90),
    fetchBinanceKlinesWithMeta("BTCUSDT", "4h", 90),
  ]);
  const nowMs = Date.now();
  const btc1hClosed = getClosedBars(btc1hRes.bars, 3_600_000, nowMs);
  const btc4hClosed = getClosedBars(btc4hRes.bars, 14_400_000, nowMs);
  const btcLivePrice = livePrices["BTCUSDT"] || btc15Res.bars[btc15Res.bars.length - 1]?.close || 0;
  const btcRegime = computeBtcRegimeSummary(btc1hClosed, btc4hClosed, btcLivePrice);

  const advisories: CoinOptionsAdvisory[] = [];
  const batchSize = 5;
  for (let b = 0; b < coinList.length; b += batchSize) {
    const batch = coinList.slice(b, b + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (sym) => {
        const [m15Res, h1Res, h4Res] =
          sym === "BTCUSDT"
            ? [btc15Res, btc1hRes, btc4hRes]
            : await Promise.all([
                fetchBinanceKlinesWithMeta(sym, "15m", 120),
                fetchBinanceKlinesWithMeta(sym, "1h", 90),
                fetchBinanceKlinesWithMeta(sym, "4h", 90),
              ]);
        const resSym = m15Res.resolvedSymbol || sym;
        const { advisory } = await analyzeCoinOptions({
          symbol: resSym,
          raw15m: m15Res.bars,
          raw1h: h1Res.bars,
          raw4h: h4Res.bars,
          btc1hClosed,
          btc4hClosed,
          livePriceFallback: livePrices[resSym] || livePrices[sym] || 0,
          changePct24h: calcChangePct24h(m15Res.bars),
          isTop10: topSet.has(sym) || topSet.has(resSym),
          isPinned: sym === activePair || resSym === activePair,
          isFavorite: favSet.has(sym) || favSet.has(resSym),
          includeContract: true,
        });
        return advisory;
      })
    );
    for (const s of settled) {
      if (s.status === "fulfilled") advisories.push(s.value);
    }
  }

  const rankCoin = (a: CoinOptionsAdvisory) => {
    const actionScore = a.action === "UP" || a.action === "DOWN" ? 1000 : a.lean !== "CHOP" ? 300 : 0;
    const pinnedBoost = a.isPinned ? 40 : a.isFavorite ? 20 : 0;
    return actionScore + a.confidence + pinnedBoost;
  };
  advisories.sort((a, b) => rankCoin(b) - rankCoin(a));

  const activeSetups = advisories.filter((a) => a.action === "UP" || a.action === "DOWN");
  const upCount = activeSetups.filter((a) => a.action === "UP").length;
  const downCount = activeSetups.filter((a) => a.action === "DOWN").length;
  const watchCount = advisories.filter((a) => a.action === "WAIT" && a.lean !== "CHOP").length;
  const waitCount = advisories.length - upCount - downCount - watchCount;

  // Automatically record newly confirmed >=75% UP/DOWN signals and resolve expired 1H/2H paper trades
  await syncPaperSignalsWithAdvisories(advisories).catch(() => {});
  const paper = await getPaperTrackerSnapshot(40).catch(() => ({
    summary: {
      totalTracked: 0,
      resolvedCount: 0,
      wins: 0,
      losses: 0,
      pendingCount: 0,
      winRatePct: 0,
      eventNetUnits: 0,
      avgMovePct: 0,
    },
    history: [],
    latestBySymbol: {},
  }));

  const next15mCloseMs = Math.ceil(nowMs / 900_000) * 900_000;

  return {
    updatedAt: new Date(nowMs).toISOString(),
    next15mCloseMs,
    secondsToNextClose: Math.max(0, Math.round((next15mCloseMs - nowMs) / 1000)),
    recommendedTimeframe: "15m Analysis -> 1H Event (UP/DOWN) & 2H Call/Put Swing",
    autoExecute: false,
    activePair,
    favoritePairs: favPairs,
    btcRegime,
    bestSetup: activeSetups[0] ?? null,
    summary: {
      totalCoins: advisories.length,
      upCount,
      downCount,
      watchCount,
      waitCount,
    },
    paperSummary: paper.summary,
    paperHistory: paper.history,
    latestPaperBySymbol: paper.latestBySymbol,
    coins: advisories,
  };
}

export async function refreshOptionsSignalsSnapshot(): Promise<void> {
  if (!inFlightSignals) {
    inFlightSignals = computeConfiguredCoinSignals()
      .then((payload) => {
        signalsCache = { ts: Date.now(), payload };
        return payload;
      })
      .finally(() => {
        inFlightSignals = null;
      });
  }
  await inFlightSignals;
}

router.get("/options/paper-history", async (_req, res) => {
  try {
    await resolveExpiredPaperSignals().catch(() => {});
    const snapshot = await getPaperTrackerSnapshot(60);
    return res.json(snapshot);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Failed to load paper signal history" });
  }
});

router.get("/options/signals", async (req, res) => {
  try {
    const force = String(req.query.refresh || "") === "1";
    if (!force && signalsCache && Date.now() - signalsCache.ts < 20_000) {
      return res.json(signalsCache.payload);
    }
    if (!inFlightSignals) {
      inFlightSignals = computeConfiguredCoinSignals()
        .then((payload) => {
          signalsCache = { ts: Date.now(), payload };
          return payload;
        })
        .finally(() => {
          inFlightSignals = null;
        });
    }
    const payload = await inFlightSignals;
    return res.json(payload);
  } catch (err: any) {
    req.log.error({ err }, "Failed to compute Binance Options advisory signals");
    return res.status(500).json({ error: err?.message || "Failed to load Binance Options signals" });
  }
});

router.get("/options/chart", async (req, res) => {
  try {
    const rawSym = String(req.query.symbol ?? "BTCUSDT").trim().toUpperCase();
    const sym = await resolveLiveBinanceSymbol(resolveBinanceSymbol(rawSym));
    const [botRows, livePrices, m15Res, h1Res, h4Res, btc1hRes, btc4hRes] = await Promise.all([
      db.select().from(botStateTable).orderBy(desc(botStateTable.id)).limit(1),
      fetchLivePriceMap().catch(() => ({} as Record<string, number>)),
      fetchBinanceKlinesWithMeta(sym, "15m", 120),
      fetchBinanceKlinesWithMeta(sym, "1h", 90),
      fetchBinanceKlinesWithMeta(sym, "4h", 90),
      fetchBinanceKlinesWithMeta("BTCUSDT", "1h", 90),
      fetchBinanceKlinesWithMeta("BTCUSDT", "4h", 90),
    ]);

    const botRow = botRows[0] as any;
    const activePair = await resolveLiveBinanceSymbol(String(botRow?.activePair || "BTCUSDT"));
    const favPairs = parseFavoritePairs(botRow?.favoritePairs);
    const nowMs = Date.now();
    const btc1hClosed = getClosedBars(btc1hRes.bars, 3_600_000, nowMs);
    const btc4hClosed = getClosedBars(btc4hRes.bars, 14_400_000, nowMs);
    const resSym = m15Res.resolvedSymbol || sym;

    const { advisory, chartSeries, chain } = await analyzeCoinOptions({
      symbol: resSym,
      raw15m: m15Res.bars,
      raw1h: h1Res.bars,
      raw4h: h4Res.bars,
      btc1hClosed,
      btc4hClosed,
      livePriceFallback: livePrices[resSym] || livePrices[sym] || 0,
      changePct24h: calcChangePct24h(m15Res.bars),
      isTop10: TOP_10_CRYPTO_COINS.includes(resSym),
      isPinned: resSym === activePair,
      isFavorite: favPairs.includes(resSym),
      includeContract: true,
    });

    const next15mCloseMs = Math.ceil(nowMs / 900_000) * 900_000;
    return res.json({
      advisory,
      chartSeries,
      chain,
      marketType: m15Res.marketType,
      next15mCloseMs,
      secondsToNextClose: Math.max(0, Math.round((next15mCloseMs - nowMs) / 1000)),
    });
  } catch (err: any) {
    req.log.error({ err }, "Failed to compute Options chart");
    return res.status(500).json({ error: err?.message || "Failed to load Options chart" });
  }
});

router.post("/options/backtest", async (req, res) => {
  try {
    const body = req.body || {};
    const rawSym = String(body.symbol || "ALL").trim().toUpperCase();
    const days = Math.min(180, Math.max(14, Number(body.days ?? 90) || 90));
    const rawMode = String(body.mode || "HYBRID").toUpperCase();
    const mode: "HYBRID" | "EXHAUST_SNAP" | "SMC_SWEEP" =
      rawMode === "EXHAUST_SNAP" || rawMode === "SMC_SWEEP" ? rawMode : "HYBRID";
    const minAtrPct = Math.min(1.0, Math.max(0, Number(body.minAtrPct ?? 0.35)));

    const cacheKey = `${rawSym}|${days}|${mode}|${minAtrPct}`;
    const cached = backtestCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 60_000) {
      return res.json(cached.data);
    }

    const endMs = Date.now();
    const startMs = endMs - days * 86_400_000;
    const m15WarmStart = startMs - 4 * 86_400_000;
    const h1WarmStart = startMs - 10 * 86_400_000;
    const h4WarmStart = startMs - 30 * 86_400_000;

    let symbolsToRun: string[] = [];
    if (rawSym === "ALL" || rawSym === "TOP10" || rawSym === "PORTFOLIO") {
      symbolsToRun = [...TOP_10_CRYPTO_COINS];
    } else {
      symbolsToRun = [await resolveLiveBinanceSymbol(resolveBinanceSymbol(rawSym))];
    }

    const [btc1h, btc4h] = await Promise.all([
      fetchPaginatedHistoricalKlines("BTCUSDT", "1h", h1WarmStart, endMs),
      fetchPaginatedHistoricalKlines("BTCUSDT", "4h", h4WarmStart, endMs),
    ]);

    const datasets: Array<{ symbol: string; bars15: OhlcBar[]; bars1h: OhlcBar[]; bars4h: OhlcBar[] }> = [];
    const batchSize = 5;
    for (let i = 0; i < symbolsToRun.length; i += batchSize) {
      const slice = symbolsToRun.slice(i, i + batchSize);
      const batchRes = await Promise.all(
        slice.map(async (sym) => {
          const [bars15, bars1h, bars4h] =
            sym === "BTCUSDT"
              ? [await fetchPaginatedHistoricalKlines("BTCUSDT", "15m", m15WarmStart, endMs), btc1h, btc4h]
              : await Promise.all([
                  fetchPaginatedHistoricalKlines(sym, "15m", m15WarmStart, endMs),
                  fetchPaginatedHistoricalKlines(sym, "1h", h1WarmStart, endMs),
                  fetchPaginatedHistoricalKlines(sym, "4h", h4WarmStart, endMs),
                ]);
          return { symbol: sym, bars15, bars1h, bars4h };
        })
      );
      datasets.push(...batchRes);
    }

    const results = runOptionsBacktest({
      labelSymbol: symbolsToRun.length > 1 ? `ALL (${symbolsToRun.length} Configured Coins)` : symbolsToRun[0]!,
      datasets,
      btc1h,
      btc4h,
      startTimeMs: startMs,
      days,
      mode,
      minAtrPct,
    });

    backtestCache.set(cacheKey, { ts: Date.now(), data: results });
    if (backtestCache.size > 30) {
      const oldest = backtestCache.keys().next().value;
      if (oldest) backtestCache.delete(oldest);
    }

    return res.json(results);
  } catch (err: any) {
    req.log.error({ err }, "Binance Options backtest failed");
    return res.status(500).json({ error: err?.message || "Failed to run Options backtest" });
  }
});

export default router;
