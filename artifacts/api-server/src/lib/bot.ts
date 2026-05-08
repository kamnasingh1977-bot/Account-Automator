import path from "node:path";
import { fileURLToPath } from "node:url";
import TelegramBot from "node-telegram-bot-api";
import { logger } from "./logger";
import {
  sendCode,
  verifyCode,
  getAuthStatus,
  logout,
  getJoinRequests,
  startBlast,
  resumeBlast,
  stopBlast,
  blastState,
} from "./telegram-service";
import { db, campaignsTable } from "@workspace/db";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const WELCOME_IMAGE = path.join(
  WORKSPACE_ROOT,
  "attached_assets",
  "photo_2026-05-08_22-03-59_1778258529001.jpg"
);

// ─── Premium Plans ────────────────────────────────────────────────────────────
// Edit the values below to match your actual plans, UPI ID, and QR image paths.
const PLANS = [
  {
    id: "basic",
    label: "⭐ Basic — ₹199/month",
    name: "Basic",
    price: "₹199 / month",
    features: "• 500 DMs per day\n• 1 account\n• Standard speed",
    upiId: "yourname@upi",          // ← replace with your UPI ID
    amount: "199",
    qrPath: null as string | null,  // ← set to absolute path of QR image if you have one
  },
  {
    id: "pro",
    label: "🚀 Pro — ₹499/month",
    name: "Pro",
    price: "₹499 / month",
    features: "• Unlimited DMs\n• 3 accounts\n• Fast speed\n• Priority support",
    upiId: "yourname@upi",
    amount: "499",
    qrPath: null as string | null,
  },
  {
    id: "ultra",
    label: "💎 Ultra — ₹999/month",
    name: "Ultra",
    price: "₹999 / month",
    features: "• Unlimited DMs\n• 10 accounts\n• Turbo speed\n• Dedicated support\n• Gift codes",
    upiId: "yourname@upi",
    amount: "999",
    qrPath: null as string | null,
  },
];

// ─── Session ──────────────────────────────────────────────────────────────────
interface UserSession {
  step:
    | "idle"
    | "waiting_phone"
    | "waiting_otp"
    | "waiting_2fa"
    | "waiting_channel"
    | "waiting_dm_message"
    | "logged_in";
  phone?: string;
  phoneCodeHash?: string;
  channelLink?: string;
  dmMessage?: string;
}

const sessions: Map<number, UserSession> = new Map();

function getSession(chatId: number): UserSession {
  if (!sessions.has(chatId)) sessions.set(chatId, { step: "idle" });
  return sessions.get(chatId)!;
}

// ─── Keyboards ────────────────────────────────────────────────────────────────
function mainKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "🎯 Set Target", callback_data: "action_set_target" },
        { text: "✉️ Set DM Message", callback_data: "action_set_message" },
      ],
      [
        { text: "⭐ Premium", callback_data: "action_premium" },
        { text: "🚀 Start Campaign", callback_data: "action_campaign" },
      ],
      [
        { text: "⏹️ Stop Campaign", callback_data: "action_stop" },
        { text: "▶️ Resume Campaign", callback_data: "action_resume" },
      ],
      [
        { text: "📊 Status", callback_data: "action_blaststatus" },
        { text: "💎 My Plan", callback_data: "action_myplan" },
      ],
      [
        { text: "🎁 Gift Code", callback_data: "action_giftcode" },
        { text: "➕ Add Account", callback_data: "action_login" },
      ],
      [{ text: "📞 Support", callback_data: "action_support" }],
    ],
  };
}

function premiumKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      ...PLANS.map((p) => [{ text: p.label, callback_data: `plan_${p.id}` }]),
      [{ text: "⬅️ Back", callback_data: "action_back" }],
    ],
  };
}

// ─── Welcome caption ──────────────────────────────────────────────────────────
function buildWelcomeCaption(username: string, chatId: number): string {
  return (
    `🌙 *Midnight Auto DM & Networking Hub*\n\n` +
    `Welcome to the most powerful automated network engine on Telegram. ` +
    `Designed for seamless mass direct messaging, rapid pending request approvals, ` +
    `and highly efficient message forwarding.\n\n` +
    `👤 Account: *${username}*\n` +
    `🆔 ID: \`${chatId}\``
  );
}

// ─── Bot ──────────────────────────────────────────────────────────────────────
export function startBot(): TelegramBot {
  if (!BOT_TOKEN) {
    logger.warn("TELEGRAM_BOT_TOKEN not set — bot will not start");
    return null as unknown as TelegramBot;
  }

  const bot = new TelegramBot(BOT_TOKEN, { polling: true });
  const send = (chatId: number, text: string, extra?: TelegramBot.SendMessageOptions) =>
    bot.sendMessage(chatId, text, { parse_mode: "Markdown", ...extra });

  // /start
  bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    session.step = "idle";

    const fromUser = msg.from;
    const displayName = fromUser?.username
      ? `@${fromUser.username}`
      : fromUser?.first_name ?? "User";

    const caption = buildWelcomeCaption(displayName, chatId);

    try {
      await bot.sendPhoto(chatId, WELCOME_IMAGE, {
        caption,
        parse_mode: "Markdown",
        reply_markup: mainKeyboard(),
      });
    } catch (err) {
      logger.error({ err }, "Failed to send welcome photo, falling back to text");
      await send(chatId, caption, { reply_markup: mainKeyboard() });
    }
  });

  // ─── Inline button callbacks ────────────────────────────────────────────────
  bot.on("callback_query", async (query) => {
    const chatId = query.message?.chat.id;
    if (!chatId) return;
    await bot.answerCallbackQuery(query.id);

    const session = getSession(chatId);
    const data = query.data ?? "";

    // ── Back to main menu ──
    if (data === "action_back") {
      session.step = "idle";
      await send(chatId, "🏠 *Main Menu*", { reply_markup: mainKeyboard() });
      return;
    }

    // ── Add Account / Login ──
    if (data === "action_login") {
      const status = getAuthStatus();
      if (status.loggedIn) {
        await send(chatId, `✅ Already logged in as *${status.firstName ?? status.username}* (${status.phone}).`);
        return;
      }
      session.step = "waiting_phone";
      await send(chatId, "📱 Send your phone number in international format:\n_(e.g. +91 9876543210)_");
      return;
    }

    // ── Set Target ──
    if (data === "action_set_target") {
      const status = getAuthStatus();
      if (!status.loggedIn) {
        await send(chatId, "❌ You must log in first. Tap ➕ Add Account.");
        return;
      }
      session.step = "waiting_channel";
      await send(
        chatId,
        `🎯 *Set Target Channel*\n\nSend the channel link or username:\n_(e.g. @mychannel or https://t.me/mychannel)_\n\n` +
        (session.channelLink ? `Current target: \`${session.channelLink}\`` : "No target set yet.")
      );
      return;
    }

    // ── Set DM Message ──
    if (data === "action_set_message") {
      const status = getAuthStatus();
      if (!status.loggedIn) {
        await send(chatId, "❌ You must log in first. Tap ➕ Add Account.");
        return;
      }
      session.step = "waiting_dm_message";
      await send(
        chatId,
        `✉️ *Set DM Message*\n\nType the message that will be sent to each join-request member:\n\n` +
        (session.dmMessage ? `Current message:\n_"${session.dmMessage}"_` : "No message set yet.")
      );
      return;
    }

    // ── Start Campaign ──
    if (data === "action_campaign") {
      const status = getAuthStatus();
      if (!status.loggedIn) {
        await send(chatId, "❌ You must log in first. Tap ➕ Add Account.");
        return;
      }
      if (!session.channelLink) {
        await send(chatId, "❌ No target set. Tap 🎯 Set Target first.");
        return;
      }
      if (!session.dmMessage) {
        await send(chatId, "❌ No message set. Tap ✉️ Set DM Message first.");
        return;
      }
      if (blastState.running) {
        await send(chatId, `⚡ A campaign is already running.\nSent: ${blastState.sent} | Failed: ${blastState.failed} | Remaining: ${blastState.total - blastState.sent - blastState.failed}`);
        return;
      }

      await send(chatId, `🔍 Fetching join requests for \`${session.channelLink}\`...`);

      let members: Awaited<ReturnType<typeof getJoinRequests>>;
      try {
        members = await getJoinRequests(session.channelLink);
      } catch (err: unknown) {
        const e = err as { message?: string };
        await send(chatId, `❌ Failed to fetch join requests: ${e.message ?? "Unknown error"}`);
        return;
      }

      if (members.length === 0) {
        await send(chatId, "📭 No join requests found for that channel.");
        return;
      }

      await send(
        chatId,
        `✅ Found *${members.length}* join requests.\n🚀 Starting DM blast...\n\nUse 📊 Status to check progress or ⏹️ Stop Campaign to halt.`
      );

      const channelLink = session.channelLink;
      const message = session.dmMessage;

      await startBlast(channelLink, message, members, 1500, async (sent, failed) => {
        try {
          await db.insert(campaignsTable).values({ channelLink, message, totalSent: sent, totalFailed: failed });
          bot
            .sendMessage(
              chatId,
              `🎉 *Campaign Complete!*\n\n✅ Sent: *${sent}*\n❌ Failed: *${failed}*\n👥 Total: *${members.length}*`,
              { parse_mode: "Markdown", reply_markup: mainKeyboard() }
            )
            .catch(() => {});
        } catch (dbErr) {
          logger.error({ dbErr }, "Failed to save campaign");
        }
      });
      return;
    }

    // ── Stop Campaign ──
    if (data === "action_stop") {
      if (!blastState.running) {
        await send(chatId, "⚠️ No campaign is currently running.");
        return;
      }
      stopBlast();
      await send(
        chatId,
        `⏹️ *Campaign Stopped*\n\nProgress saved:\n✅ Sent: ${blastState.sent}\n❌ Failed: ${blastState.failed}\n⏳ Remaining: ${blastState.total - blastState.sent - blastState.failed}\n\nTap ▶️ Resume Campaign to continue.`
      );
      return;
    }

    // ── Resume Campaign ──
    if (data === "action_resume") {
      if (blastState.running) {
        await send(chatId, "⚡ Campaign is already running.");
        return;
      }
      if (blastState.members.length === 0) {
        await send(chatId, "❌ Nothing to resume. Start a new campaign with 🚀 Start Campaign.");
        return;
      }
      const remaining = blastState.total - blastState.sent - blastState.failed;
      if (remaining <= 0) {
        await send(chatId, "✅ Campaign already completed. Start a new one with 🚀 Start Campaign.");
        return;
      }

      await send(chatId, `▶️ *Resuming Campaign*\n\nContinuing from where we left off...\n⏳ Remaining: ${remaining}`);

      const channelLink = blastState.channelLink ?? "unknown";
      const message = blastState.message ?? "";

      await resumeBlast(1500, async (sent, failed) => {
        try {
          await db.insert(campaignsTable).values({ channelLink, message, totalSent: sent, totalFailed: failed });
          bot
            .sendMessage(
              chatId,
              `🎉 *Campaign Complete!*\n\n✅ Sent: *${sent}*\n❌ Failed: *${failed}*\n👥 Total: *${blastState.total}*`,
              { parse_mode: "Markdown", reply_markup: mainKeyboard() }
            )
            .catch(() => {});
        } catch (dbErr) {
          logger.error({ dbErr }, "Failed to save campaign");
        }
      });
      return;
    }

    // ── Status ──
    if (data === "action_blaststatus") {
      const remaining = blastState.total - blastState.sent - blastState.failed;
      const pct = blastState.total > 0 ? Math.round((blastState.sent / blastState.total) * 100) : 0;
      const bar = "█".repeat(Math.floor(pct / 10)) + "░".repeat(10 - Math.floor(pct / 10));

      if (blastState.total === 0) {
        await send(chatId, "📊 *Status*\n\nNo campaign has been run yet.");
        return;
      }

      await send(
        chatId,
        `📊 *Campaign Status*\n\n` +
        `🎯 Channel: \`${blastState.channelLink ?? "—"}\`\n\n` +
        `[${bar}] ${pct}%\n\n` +
        `✅ Sent: *${blastState.sent}*\n` +
        `❌ Failed: *${blastState.failed}*\n` +
        `⏳ Remaining: *${remaining}*\n` +
        `👥 Total: *${blastState.total}*\n\n` +
        `${blastState.running ? `⚡ *Running* — Current: ${blastState.currentUser ?? "..."}` : remaining > 0 ? "⏸️ *Paused* — Tap ▶️ Resume Campaign" : "🏁 *Completed*"}`
      );
      return;
    }

    // ── Premium ──
    if (data === "action_premium") {
      await send(
        chatId,
        `⭐ *Premium Plans*\n\nChoose a plan to see details and payment info:`,
        { reply_markup: premiumKeyboard() }
      );
      return;
    }

    // ── Individual Plan Details ──
    for (const plan of PLANS) {
      if (data === `plan_${plan.id}`) {
        const text =
          `${plan.label}\n\n` +
          `*Features:*\n${plan.features}\n\n` +
          `*Payment:*\n` +
          `💳 UPI ID: \`${plan.upiId}\`\n` +
          `💰 Amount: *${plan.amount}*\n\n` +
          `After payment, send the screenshot to 📞 Support for activation.`;

        if (plan.qrPath) {
          try {
            await bot.sendPhoto(chatId, plan.qrPath, {
              caption: text,
              parse_mode: "Markdown",
              reply_markup: premiumKeyboard(),
            });
            return;
          } catch {
            // fall through to text
          }
        }

        await send(chatId, text, { reply_markup: premiumKeyboard() });
        return;
      }
    }

    // ── My Plan ──
    if (data === "action_myplan") {
      await send(chatId, "💎 *My Plan: Free Tier*\n\nYou are on the free plan.\nTap ⭐ Premium to upgrade.");
      return;
    }

    // ── Gift Code ──
    if (data === "action_giftcode") {
      await send(chatId, "🎁 *Gift Code*\n\nType and send your gift code to redeem Premium access:");
      return;
    }

    // ── Support ──
    if (data === "action_support") {
      await send(chatId, "📞 *Support*\n\nFor help, payment issues, or feature requests, reach out to our team.\n\nDM: @MidnightSupport");
      return;
    }
  });

  // ─── Text message handler ────────────────────────────────────────────────────
  bot.onText(/\/login/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    const status = getAuthStatus();
    if (status.loggedIn) {
      await send(chatId, `✅ Already logged in as *${status.firstName ?? status.username}* (${status.phone}).`);
      return;
    }
    session.step = "waiting_phone";
    await send(chatId, "📱 Send your phone number in international format (e.g. +91 9876543210):");
  });

  bot.onText(/\/status/, async (msg) => {
    const chatId = msg.chat.id;
    const status = getAuthStatus();
    if (status.loggedIn) {
      await send(chatId, `✅ Logged in as *${status.firstName ?? status.username}* (${status.phone})`);
    } else {
      await send(chatId, "❌ Not logged in. Use /login to log in.");
    }
  });

  bot.onText(/\/logout/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    await logout();
    session.step = "idle";
    await send(chatId, "👋 Logged out successfully.");
  });

  bot.onText(/\/campaign/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    const status = getAuthStatus();
    if (!status.loggedIn) {
      await send(chatId, "❌ You need to log in first. Use /login.");
      return;
    }
    session.step = "waiting_channel";
    await send(chatId, "🎯 Send the channel link or username (e.g. @mychannel or https://t.me/mychannel):");
  });

  bot.onText(/\/history/, async (msg) => {
    const chatId = msg.chat.id;
    const campaigns = await db
      .select()
      .from(campaignsTable)
      .orderBy(campaignsTable.createdAt)
      .limit(10);

    if (campaigns.length === 0) {
      await send(chatId, "📭 No campaigns yet.");
      return;
    }
    const lines = campaigns.map(
      (c, i) =>
        `*${i + 1}.* \`${c.channelLink}\`\n✅ ${c.totalSent} sent | ❌ ${c.totalFailed} failed\n🕐 ${new Date(c.createdAt).toLocaleString()}`
    );
    await send(chatId, `📋 *Recent Campaigns:*\n\n${lines.join("\n\n")}`);
  });

  bot.on("message", async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text ?? "";
    if (text.startsWith("/")) return;

    const session = getSession(chatId);

    // ── Login flow ──
    if (session.step === "waiting_phone") {
      session.phone = text.trim();
      session.step = "waiting_otp";
      try {
        const hash = await sendCode(session.phone);
        session.phoneCodeHash = hash;
        await send(chatId, "✅ OTP sent! Please enter the code you received:");
      } catch (err: unknown) {
        const e = err as { message?: string };
        session.step = "idle";
        await send(chatId, `❌ Error sending code: ${e.message ?? "Unknown error"}`);
      }
      return;
    }

    if (session.step === "waiting_otp") {
      try {
        await verifyCode(session.phone!, session.phoneCodeHash!, text.trim());
        session.step = "logged_in";
        const status = getAuthStatus();
        await send(
          chatId,
          `🎉 Logged in as *${status.firstName ?? status.username}*!\n\nUse 🎯 Set Target to begin.`,
          { reply_markup: mainKeyboard() }
        );
      } catch (err: unknown) {
        const e = err as { message?: string };
        if (e.message === "2FA_REQUIRED") {
          session.step = "waiting_2fa";
          await send(chatId, "🔐 2FA enabled. Enter your password:");
        } else {
          session.step = "idle";
          await send(chatId, `❌ Login failed: ${e.message ?? "Invalid code"}`);
        }
      }
      return;
    }

    if (session.step === "waiting_2fa") {
      try {
        await verifyCode(session.phone!, session.phoneCodeHash!, "", text.trim());
        session.step = "logged_in";
        const status = getAuthStatus();
        await send(
          chatId,
          `🎉 Logged in as *${status.firstName ?? status.username}*!\n\nUse 🎯 Set Target to begin.`,
          { reply_markup: mainKeyboard() }
        );
      } catch (err: unknown) {
        const e = err as { message?: string };
        session.step = "idle";
        await send(chatId, `❌ 2FA failed: ${e.message ?? "Wrong password"}`);
      }
      return;
    }

    // ── Set Target flow ──
    if (session.step === "waiting_channel") {
      session.channelLink = text.trim();
      session.step = "logged_in";
      await send(
        chatId,
        `✅ *Target set!*\n\nChannel: \`${session.channelLink}\`\n\nNow tap ✉️ Set DM Message to write your message, or tap 🚀 Start Campaign if you already have one.`,
        { reply_markup: mainKeyboard() }
      );
      return;
    }

    // ── Set DM Message flow ──
    if (session.step === "waiting_dm_message") {
      session.dmMessage = text.trim();
      session.step = "logged_in";
      await send(
        chatId,
        `✅ *Message saved!*\n\n_"${session.dmMessage}"_\n\nTap 🚀 Start Campaign when ready.`,
        { reply_markup: mainKeyboard() }
      );
      return;
    }
  });

  bot.on("polling_error", (err) => {
    logger.error({ err }, "Bot polling error");
  });

  logger.info("Telegram bot started");
  return bot;
}
