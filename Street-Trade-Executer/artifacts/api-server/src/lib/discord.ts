import { formatCryptoPrice } from "./smcEngine";

function getPktNowStr(dateInput?: Date): string {
  const d = dateInput || new Date();
  const datePart = d.toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const timePart = d.toLocaleTimeString("en-US", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  return `${datePart} ${timePart} PKT`;
}

export function getCryptoDiscordWebhookUrl(): string {
  return (process.env.CRYPTO_DISCORD_WEBHOOK_URL || process.env.DISCORD_WEBHOOK_URL || "").trim();
}

export async function postDiscordPayload(
  content: string,
  embeds?: any[]
): Promise<{ ok: boolean; status: number; detail?: string }> {
  const url = getCryptoDiscordWebhookUrl();
  if (!url || !url.startsWith("http")) {
    return { ok: false, status: 0, detail: "CRYPTO_DISCORD_WEBHOOK_URL is not configured" };
  }
  try {
    const body: Record<string, any> = { content };
    if (embeds && embeds.length > 0) body.embeds = embeds;
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(6000),
    });
    if (resp.status === 200 || resp.status === 204) {
      return { ok: true, status: resp.status };
    }
    const errText = await resp.text().catch(() => "");
    return { ok: false, status: resp.status, detail: errText.slice(0, 200) };
  } catch (err: any) {
    return { ok: false, status: 0, detail: err?.message || "Discord request failed" };
  }
}

export interface CryptoSignalAlertInput {
  action: "BUY" | "SELL";
  symbol: string;
  entryPrice: number;
  slPrice: number;
  tpPrice: number;
  tp1Price?: number;
  tp1Rrr?: number;
  tp2Price?: number;
  tp2Rrr?: number;
  rrr: number;
  qty: number;
  leverage: number;
  accountMode: string;
  riskUsdt: number;
  marginPct: number;
  maxMarginPct: number;
  executionMode?: "M1_LTF" | "M5_STRICT";
  qualityScore?: number;
  poiKind?: string;
  retraceRatio?: number;
  ticketId?: number;
  isSignalOnly?: boolean;
  isTestPreview?: boolean;
}

function getCryptoEngineLabels(executionMode?: string): { banner: string; strat: string; badge: string } {
  if (executionMode === "M1_LTF") {
    return {
      banner: "6-CONDITION M1 LTF ENGINE",
      badge: "M1 LTF ⚡",
      strat: "H1 EMA200 + M15 Bias + M5 Sweep + M1 CHoCH + M1 POI (FVG/OB) + Fib >=50% OTE + Closed M1 Reject 🟢",
    };
  }
  return {
    banner: "7-CONDITION M5 SMC ENGINE",
    badge: "M5 STRICT 🟢",
    strat: "H1 EMA200 + M15 Bias + M5 Sweep + CHoCH + Displacement FVG + Fib >=50% OTE + Closed Reject + M15 Target 🟢",
  };
}

export async function sendDiscordCryptoSignalAlert(input: CryptoSignalAlertInput) {
  const isLong = input.action === "BUY";
  const sideEmoji = isLong ? "🟢" : "🔴";
  const actStr = isLong ? "MARKET LONG (BUY)" : "MARKET SHORT (SELL)";
  const slDist = Math.abs(input.entryPrice - input.slPrice);
  const slPct = input.entryPrice > 0 ? (slDist / input.entryPrice) * 100 : 0;

  const tp2Val = input.tp2Price && input.tp2Price > 0 ? input.tp2Price : input.tpPrice;
  const tp1Val = input.tp1Price && input.tp1Price > 0 ? input.tp1Price : tp2Val;
  const tp2R =
    input.tp2Rrr && input.tp2Rrr > 0
      ? input.tp2Rrr
      : slDist > 0
      ? Math.abs(tp2Val - input.entryPrice) / slDist
      : input.rrr;
  const tp1R =
    input.tp1Rrr && input.tp1Rrr > 0
      ? input.tp1Rrr
      : slDist > 0
      ? Math.abs(tp1Val - input.entryPrice) / slDist
      : tp2R;
  const tp1Pct = input.entryPrice > 0 ? (Math.abs(tp1Val - input.entryPrice) / input.entryPrice) * 100 : 0;
  const tp2Pct = input.entryPrice > 0 ? (Math.abs(tp2Val - input.entryPrice) / input.entryPrice) * 100 : 0;

  const entryS = formatCryptoPrice(input.entryPrice);
  const slS = formatCryptoPrice(input.slPrice);
  const tp1S = formatCryptoPrice(tp1Val);
  const tp2S = formatCryptoPrice(tp2Val);
  const hasDualTp = Math.abs(tp2Val - tp1Val) > 1e-8 && tp1Val > 0;
  const { banner, badge, strat } = getCryptoEngineLabels(input.executionMode);
  const nowStr = getPktNowStr();
  const notionalUsdt = input.qty * input.entryPrice;
  const marginUsdt = input.leverage > 0 ? notionalUsdt / input.leverage : notionalUsdt;

  const title = input.isTestPreview
    ? `🧪 [TEST PREVIEW] CRYPTO PURE SMC/ICT · ${input.symbol}`
    : input.isSignalOnly
    ? `📢 PURE SMC CRYPTO SIGNAL · ${input.symbol} (${input.leverage}x USDT-M)`
    : `🚀 CRYPTO POSITION OPENED · ${input.symbol} (#${input.ticketId || 0})`;

  const pushPrefix = input.isTestPreview
    ? "🧪 **[TEST CRYPTO SIGNAL PREVIEW]**"
    : input.isSignalOnly
    ? "📢 **[NEW CRYPTO SMC SIGNAL — SIGNALS ONLY]**"
    : "🚀 **[NEW CRYPTO FUTURES TRADE OPENED]**";

  const tpPushStr = hasDualTp
    ? `🎯 **TP1 (50%):** \`$${tp1S} USDT\` (\`${tp1R.toFixed(2)}R\`) | 🚀 **TP2 (50%):** \`$${tp2S} USDT\` (\`${tp2R.toFixed(2)}R\`)`
    : `🎯 **TP:** \`$${tp2S} USDT\` (\`+${tp2Pct.toFixed(2)}%\` · \`${tp2R.toFixed(2)}R\`)`;

  const pushContent =
    `@everyone\n` +
    `${pushPrefix} ${sideEmoji} **${actStr}** · \`${input.symbol}\` (\`${badge}\` · \`${input.leverage}x\`)\n` +
    `📥 **Entry:** \`$${entryS} USDT\` | ⛔ **SL:** \`$${slS} USDT\` (\`-${slPct.toFixed(2)}%\`) | ${tpPushStr}`;

  const qLine =
    input.qualityScore && input.qualityScore > 0
      ? `**Quality Score:** \`${input.qualityScore.toFixed(1)}/100\` | **POI:** \`${input.poiKind || "FVG"}\`${
          input.retraceRatio && input.retraceRatio > 0 ? ` (\`${(input.retraceRatio * 100).toFixed(0)}% Fib OTE\`)` : ""
        }\n`
      : "";

  const tpFields = hasDualTp
    ? [
        {
          name: "🎯 TP1 (50% Partial Book)",
          value: `\`$${tp1S} USDT\`\n*(+${tp1Pct.toFixed(2)}% | ${tp1R.toFixed(2)}R · Locks +0.12% Fee-Safe BE)*`,
          inline: true,
        },
        {
          name: "🚀 TP2 (50% Final Runner)",
          value: `\`$${tp2S} USDT\`\n*(+${tp2Pct.toFixed(2)}% | ${tp2R.toFixed(2)}R · M15 Liquidity)*`,
          inline: true,
        },
      ]
    : [
        {
          name: "🎯 Take Profit (TP)",
          value: `\`$${tp2S} USDT\`\n*(+${tp2Pct.toFixed(2)}% | ${tp2R.toFixed(2)}R · M15 Liquidity)*`,
          inline: true,
        },
      ];

  const embeds = [
    {
      title,
      description:
        `⚡ **CRYPTO ${banner}** · Binance USDT-M Perpetual\n` +
        `**Strategy:** \`${strat}\`\n` +
        `${qLine}` +
        `⏱ **Time (PKT):** \`${nowStr}\``,
      color: isLong ? 0x10b981 : 0xf43f5e,
      fields: [
        { name: "🪙 Coin / Venue", value: `\`${input.symbol}\` (**${input.leverage}x** Cross/Iso)`, inline: true },
        { name: `${sideEmoji} Direction`, value: `\`${actStr}\``, inline: true },
        { name: "💼 Account Mode", value: `\`${input.accountMode}\``, inline: true },
        { name: "📥 Entry Price", value: `\`$${entryS} USDT\``, inline: true },
        {
          name: "⛔ Stop Loss (SL)",
          value: `\`$${slS} USDT\`\n*(-${slPct.toFixed(2)}% | Sweep ${isLong ? "-" : "+"} Tight Buf)*`,
          inline: true,
        },
        ...tpFields,
        {
          name: "📦 Size & Notional",
          value: `\`${input.qty}\` units\n*(\`$${notionalUsdt.toFixed(2)} USDT\` Notional)*`,
          inline: true,
        },
        {
          name: "🛡️ Risk & Margin (USDT)",
          value: `Risk: \`$${input.riskUsdt.toFixed(2)} USDT\`\nMargin: \`$${marginUsdt.toFixed(2)} USDT\` (\`${input.marginPct.toFixed(1)}%\` / \`≤${input.maxMarginPct.toFixed(0)}%\`)`,
          inline: true,
        },
      ],
      footer: {
        text: "Binance USDT-M Cloud SMC/ICT Terminal · Direct 6/7-Cond Engine · 100% USDT Settlement",
      },
    },
  ];

  return postDiscordPayload(pushContent, embeds);
}

export async function sendDiscordCryptoPartialBeAlert(input: {
  ticket: number;
  symbol: string;
  side: "BUY" | "SELL";
  triggerReason: string;
  entryPrice: number;
  beSl: number;
  tp1Price: number;
  tp2Price: number;
  floatingUsdt: number;
}) {
  const isLong = input.side === "BUY";
  const nowStr = getPktNowStr();
  const embeds = [
    {
      title: `🛡️ TP1 PARTIAL BOOKED + BREAKEVEN LOCKED · ${input.symbol} (#${input.ticket})`,
      description:
        `**Runner Capital 100% Protected (Fee-Safe +0.12% BE @ 1.40R)**\n` +
        `⏱ **Time (PKT):** \`${nowStr}\``,
      color: 0x06b6d4,
      fields: [
        { name: "🪙 Coin / Side", value: `\`${input.symbol}\` (${isLong ? "LONG 🟢" : "SHORT 🔴"})`, inline: true },
        { name: "📥 Original Entry", value: `\`$${formatCryptoPrice(input.entryPrice)} USDT\``, inline: true },
        { name: "🔒 Trigger", value: `\`${input.triggerReason}\``, inline: true },
        { name: "🛡️ Runner BE SL", value: `\`$${formatCryptoPrice(input.beSl)} USDT\` *(+0.12% · 1.40R)*`, inline: true },
        { name: "🎯 TP1 Level", value: `\`$${formatCryptoPrice(input.tp1Price)} USDT\``, inline: true },
        { name: "🚀 Active TP2 Runner", value: `\`$${formatCryptoPrice(input.tp2Price)} USDT\``, inline: true },
        { name: "💰 Peak / Float", value: `\`+$${input.floatingUsdt.toFixed(2)} USDT\``, inline: true },
      ],
      footer: {
        text: "Binance USDT-M Cloud SMC/ICT Terminal · Structural Runner Guard",
      },
    },
  ];
  return postDiscordPayload(
    `🛡️ **[TP1 + FEE-NEUTRAL BE LOCKED]** \`${input.symbol}\` (#${input.ticket}) | Runner SL -> \`$${formatCryptoPrice(input.beSl)} USDT\` | TP2: \`$${formatCryptoPrice(input.tp2Price)} USDT\``,
    embeds
  );
}

const _cryptoDiscardThrottle = new Map<string, number>();

export async function sendDiscordCryptoBlockedAlert(input: {
  action: "BUY" | "SELL";
  symbol: string;
  reason: string;
  entryPrice: number;
  slPrice: number;
  tp1Price?: number;
  tp2Price?: number;
  rrr?: number;
  qty: number;
  leverage: number;
  accountMode: string;
  riskUsdt: number;
  marginPct: number;
  executionMode?: "M1_LTF" | "M5_STRICT";
}) {
  const cleanKey = `${input.symbol}|${input.reason.split("(")[0]!.trim()}`;
  const lastSent = _cryptoDiscardThrottle.get(cleanKey) || 0;
  if (Date.now() - lastSent < 30 * 60_000) {
    return { ok: true, status: 204, detail: "Throttled duplicate crypto blocked alert" };
  }
  _cryptoDiscardThrottle.set(cleanKey, Date.now());

  const isLong = input.action === "BUY";
  const { banner } = getCryptoEngineLabels(input.executionMode);
  const slS = input.slPrice > 0 ? `$${formatCryptoPrice(input.slPrice)} USDT` : "N/A";
  const tp2Val = input.tp2Price || 0;
  const tp1Val = input.tp1Price || tp2Val;
  const tpS =
    tp1Val > 0 && tp2Val > 0 && Math.abs(tp2Val - tp1Val) > 1e-8
      ? `TP1: \`$${formatCryptoPrice(tp1Val)} USDT\` | TP2: \`$${formatCryptoPrice(tp2Val)} USDT\``
      : tp2Val > 0
      ? `\`$${formatCryptoPrice(tp2Val)} USDT\``
      : "`N/A`";

  const embeds = [
    {
      title: `🚫 [SIGNAL SKIPPED / GUARD ACTIVE] ${input.symbol} · ${isLong ? "LONG 🟢" : "SHORT 🔴"}`,
      description:
        `⚡ **CRYPTO ${banner}** · Setup verified structurally but guarded by Risk Protection.\n` +
        `⏱ **Time (PKT):** \`${getPktNowStr()}\``,
      color: 0xf59e0b,
      fields: [
        { name: "🛑 Guard Reason", value: `\`${input.reason}\``, inline: false },
        { name: "📥 Setup Price", value: `\`$${formatCryptoPrice(input.entryPrice)} USDT\``, inline: true },
        { name: "⛔ Estimated SL", value: `\`${slS}\``, inline: true },
        { name: "🎯 Estimated TPs", value: tpS, inline: true },
        {
          name: "📦 Target Qty & Risk",
          value: `\`${input.qty}\` units | Risk: \`$${input.riskUsdt.toFixed(2)} USDT\` (${input.marginPct.toFixed(1)}% Margin · ${input.leverage}x)`,
          inline: false,
        },
      ],
      footer: {
        text: `Binance USDT-M Cloud SMC/ICT Terminal · Mode: ${input.accountMode}`,
      },
    },
  ];
  return postDiscordPayload(
    `🚫 **[CRYPTO SMC SIGNAL GUARDED]** \`${input.symbol}\` ${isLong ? "LONG 🟢" : "SHORT 🔴"} — \`${input.reason}\` (Est. Risk: \`$${input.riskUsdt.toFixed(2)} USDT\`)`,
    embeds
  );
}

export async function sendDiscordCryptoCloseAlert(
  ticket: number,
  symbol: string,
  orderType: string,
  qty: number,
  closePrice: number,
  profitUsdt: number,
  reason = "Target / SL Hit",
  extra?: { entryPrice?: number; executionMode?: string; isSignalOnly?: boolean }
) {
  const isWin = profitUsdt >= 0;
  const sideLabel = orderType.toUpperCase() === "BUY" ? "LONG 🟢" : "SHORT 🔴";
  const sign = isWin ? "+" : "";
  const { banner } = getCryptoEngineLabels(extra?.executionMode);
  const nowStr = getPktNowStr();
  const entryStr = extra?.entryPrice && extra.entryPrice > 0 ? `$${formatCryptoPrice(extra.entryPrice)} USDT` : "Live Fill";

  const embeds = [
    {
      title: `🏁 CRYPTO FUTURES POSITION CLOSED · ${symbol} (#${ticket})`,
      description:
        `⚡ **CRYPTO ${banner}** · ${extra?.isSignalOnly ? "Signals Only Result" : "Binance USDT-M Settlement"}\n` +
        `⏱ **Close Time (PKT):** \`${nowStr}\``,
      color: isWin ? 0x10b981 : 0xef4444,
      fields: [
        { name: "🪙 Coin / Side", value: `\`${symbol}\` (${sideLabel})`, inline: true },
        { name: "📦 Size", value: `\`${qty}\` units`, inline: true },
        { name: "📝 Exit Reason", value: `\`${reason}\``, inline: true },
        { name: "📥 Entry Price", value: `\`${entryStr}\``, inline: true },
        { name: "📤 Exit Price", value: `\`$${formatCryptoPrice(closePrice)} USDT\``, inline: true },
        {
          name: "💰 Realized P&L (USDT)",
          value: `${isWin ? "🟢 PROFIT" : "🔴 LOSS"} **${sign}$${profitUsdt.toFixed(2)} USDT**`,
          inline: true,
        },
      ],
      footer: {
        text: "Binance USDT-M Cloud SMC/ICT Terminal · Realized USDT P&L Reconciled",
      },
    },
  ];
  return postDiscordPayload(
    `🏁 **[CRYPTO POSITION CLOSED]** \`${symbol}\` (#${ticket}) | **${sign}$${profitUsdt.toFixed(2)} USDT** ${isWin ? "🟢" : "🔴"} | \`${reason}\``,
    embeds
  );
}
