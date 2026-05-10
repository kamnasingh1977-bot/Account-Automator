import path from "node:path";
import { fileURLToPath } from "node:url";
import TelegramBot from "node-telegram-bot-api";
import { eq } from "drizzle-orm";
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
import { db, campaignsTable, userPlansTable, giftCodesTable, giftCodeUsesTable, botUsersTable, paymentRequestsTable } from "@workspace/db";
import { sharedState } from "./shared-state";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const SUPPORT_CHAT_ID = 5260253836;
const SUPPORT_USERNAME = "SHUBHxSELLER";

// Admin IDs who can run /gencode  — add more as needed
const ADMIN_IDS: number[] = [SUPPORT_CHAT_ID];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const WELCOME_IMAGE = path.join(
  WORKSPACE_ROOT,
  "attached_assets",
  "photo_2026-05-08_22-03-59_1778258529001.jpg"
);

// ─── Premium Plans ────────────────────────────────────────────────────────────
const UPI_ID = "Shubhang-is-nxt@fam";

const PLANS = [
  {
    id: "1day",
    label: "🌟 1 Day — ₹49",
    name: "1 Day",
    features: "• Full bot access for 1 day\n• Unlimited DMs\n• All features unlocked",
    upiId: UPI_ID,
    amount: "49",
    qrPath: null as string | null,
  },
  {
    id: "3day",
    label: "⚡ 3 Days — ₹99",
    name: "3 Days",
    features: "• Full bot access for 3 days\n• Unlimited DMs\n• All features unlocked",
    upiId: UPI_ID,
    amount: "99",
    qrPath: null as string | null,
  },
  {
    id: "7day",
    label: "🚀 7 Days — ₹199",
    name: "7 Days",
    features: "• Full bot access for 7 days\n• Unlimited DMs\n• All features unlocked\n• Priority support",
    upiId: UPI_ID,
    amount: "199",
    qrPath: null as string | null,
  },
  {
    id: "30day",
    label: "💎 30 Days — ₹499",
    name: "30 Days",
    features: "• Full bot access for 30 days\n• Unlimited DMs\n• All features unlocked\n• Priority support\n• Best value!",
    upiId: UPI_ID,
    amount: "499",
    qrPath: null as string | null,
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────
function randomCode(len = 10): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

function formatPlanRow(row: { plan: string; expiresAt: Date | null; activatedAt: Date } | null): string {
  if (!row || row.plan === "free") {
    return "📦 *Plan: Free*\n\nTap ⭐ Premium to upgrade your account.";
  }
  const planLabel = PLANS.find((p) => p.id === row.plan)?.label ?? row.plan;
  if (!row.expiresAt) {
    return `✨ *Plan: ${planLabel}*\n\n♾️ Duration: Unlimited\n📅 Activated: ${row.activatedAt.toLocaleDateString()}`;
  }
  const now = Date.now();
  const exp = row.expiresAt.getTime();
  const daysLeft = Math.max(0, Math.ceil((exp - now) / 86_400_000));
  const expired = exp < now;
  return (
    `${expired ? "❌" : "✨"} *Plan: ${planLabel}*\n\n` +
    `📅 Activated: ${row.activatedAt.toLocaleDateString()}\n` +
    `⏳ Expires: ${row.expiresAt.toLocaleDateString()}\n` +
    `${expired ? "🚫 *EXPIRED* — tap ⭐ Premium to renew" : `🗓️ Days left: *${daysLeft}*`}`
  );
}

function durationLabel(days: number | null): string {
  if (days === null) return "Unlimited";
  if (days === 1) return "1 Day";
  if (days === 3) return "3 Days";
  if (days === 7) return "7 Days";
  if (days === 30) return "1 Month";
  return `${days} Days`;
}

// ─── Session ──────────────────────────────────────────────────────────────────
interface UserSession {
  step:
    | "idle"
    | "waiting_phone"
    | "waiting_otp"
    | "waiting_2fa"
    | "waiting_channel"
    | "waiting_dm_message"
    | "waiting_gift_code"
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
      [{ text: "⬅️ Back to Menu", callback_data: "action_back" }],
    ],
  };
}

function gencodeKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "1 Day", callback_data: "gencode_1" },
        { text: "3 Days", callback_data: "gencode_3" },
        { text: "7 Days", callback_data: "gencode_7" },
      ],
      [
        { text: "1 Month", callback_data: "gencode_30" },
        { text: "♾️ Unlimited", callback_data: "gencode_0" },
      ],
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

  // ─── /start ────────────────────────────────────────────────────────────────
  bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;
    const fromUser = msg.from;

    // Register or update user in DB
    const existing = await db.select().from(botUsersTable).where(eq(botUsersTable.chatId, chatId));
    if (existing.length === 0) {
      await db.insert(botUsersTable).values({
        chatId,
        username: fromUser?.username ?? null,
        firstName: fromUser?.first_name ?? null,
      });
    } else {
      await db
        .update(botUsersTable)
        .set({ username: fromUser?.username ?? null, firstName: fromUser?.first_name ?? null })
        .where(eq(botUsersTable.chatId, chatId));

      // Block banned users
      if (existing[0].banned) {
        await send(chatId, "🚫 You have been banned from using this bot.\n\nContact @SHUBHxSELLER if you believe this is an error.");
        return;
      }
    }

    // Maintenance mode — block non-admins
    if (sharedState.maintenanceMode && !ADMIN_IDS.includes(chatId)) {
      await send(chatId, "🔧 *Bot Under Maintenance*\n\nWe're currently performing maintenance. Please try again soon.\n\nContact @SHUBHxSELLER for updates.");
      return;
    }

    const session = getSession(chatId);
    session.step = "idle";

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

  // ─── Admin: /gencode ────────────────────────────────────────────────────────
  bot.onText(/\/gencode/, async (msg) => {
    const chatId = msg.chat.id;
    if (!ADMIN_IDS.includes(chatId)) {
      await send(chatId, "❌ You are not authorised to use this command.");
      return;
    }
    await send(
      chatId,
      "🎟️ *Generate Gift Code*\n\nSelect the duration for this code:",
      { reply_markup: gencodeKeyboard() }
    );
  });

  // ─── /login, /logout, /status, /campaign, /history ─────────────────────────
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
    await send(chatId, "🎯 Send the channel link or username (e.g. @mychannel):");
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

  // ─── Inline button callbacks ────────────────────────────────────────────────
  bot.on("callback_query", async (query) => {
    const chatId = query.message?.chat.id;
    if (!chatId) return;
    await bot.answerCallbackQuery(query.id);

    // Maintenance mode — block non-admins from all button actions
    if (sharedState.maintenanceMode && !ADMIN_IDS.includes(chatId)) {
      await send(chatId, "🔧 *Bot Under Maintenance*\n\nPlease try again soon. Contact @SHUBHxSELLER for updates.");
      return;
    }

    const session = getSession(chatId);
    const data = query.data ?? "";

    // ── Admin: generate gift code by duration ──
    if (data.startsWith("gencode_")) {
      if (!ADMIN_IDS.includes(chatId)) return;
      const raw = data.replace("gencode_", "");
      const durationDays = raw === "0" ? null : parseInt(raw, 10);
      const code = randomCode();

      await db.insert(giftCodesTable).values({ code, durationDays, planName: "premium" });

      await send(
        chatId,
        `✅ *Gift Code Generated!*\n\n` +
        `🎟️ Code: \`${code}\`\n` +
        `⏳ Duration: *${durationLabel(durationDays)}*\n\n` +
        `Share this with the user. They tap 🎁 Gift Code and enter it.`,
        { reply_markup: gencodeKeyboard() }
      );
      return;
    }

    // ── Back to main menu ──
    if (data === "action_back") {
      session.step = "idle";
      await send(chatId, "🏠 *Main Menu*", { reply_markup: mainKeyboard() });
      return;
    }

    // ── Add Account ──
    if (data === "action_login") {
      const status = getAuthStatus();
      if (status.loggedIn) {
        await send(chatId, `✅ Already logged in as *${status.firstName ?? status.username}* (${status.phone}).`);
        return;
      }
      session.step = "waiting_phone";
      await send(chatId, "📱 *Add Account*\n\nSend your Telegram phone number:\n_(e.g. +91 9876543210)_");
      return;
    }

    // ── Set Target ──
    if (data === "action_set_target") {
      if (!getAuthStatus().loggedIn) {
        await send(chatId, "❌ Log in first. Tap ➕ Add Account.");
        return;
      }
      session.step = "waiting_channel";
      await send(
        chatId,
        `🎯 *Set Target Channel*\n\nSend the channel link or username:\n_(e.g. @mychannel or https://t.me/mychannel)_\n\n` +
        (session.channelLink ? `📌 Current: \`${session.channelLink}\`` : "No target set yet.")
      );
      return;
    }

    // ── Set DM Message ──
    if (data === "action_set_message") {
      if (!getAuthStatus().loggedIn) {
        await send(chatId, "❌ Log in first. Tap ➕ Add Account.");
        return;
      }
      session.step = "waiting_dm_message";
      await send(
        chatId,
        `✉️ *Set DM Message*\n\nType the message that will be sent to each join-request member:\n\n` +
        (session.dmMessage ? `📌 Current:\n_"${session.dmMessage}"_` : "No message set yet.")
      );
      return;
    }

    // ── Start Campaign ──
    if (data === "action_campaign") {
      const status = getAuthStatus();
      if (!status.loggedIn) {
        await send(chatId, "❌ Log in first. Tap ➕ Add Account.");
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
        const rem = blastState.total - blastState.sent - blastState.failed;
        await send(chatId, `⚡ Campaign already running.\n✅ Sent: ${blastState.sent} | ❌ Failed: ${blastState.failed} | ⏳ Remaining: ${rem}`);
        return;
      }

      await send(chatId, `🔍 Fetching join requests for \`${session.channelLink}\`...`);

      let members: Awaited<ReturnType<typeof getJoinRequests>>;
      try {
        members = await getJoinRequests(session.channelLink);
      } catch (err: unknown) {
        const e = err as { message?: string };
        await send(chatId, `❌ Failed: ${e.message ?? "Unknown error"}`);
        return;
      }

      if (members.length === 0) {
        await send(chatId, "📭 No join requests found for that channel.");
        return;
      }

      await send(chatId, `✅ Found *${members.length}* join requests.\n🚀 Starting DM blast...\n\nTap 📊 Status to monitor or ⏹️ Stop Campaign to halt.`);

      const channelLink = session.channelLink;
      const message = session.dmMessage;

      await startBlast(channelLink, message, members, 1500, async (sent, failed) => {
        try {
          await db.insert(campaignsTable).values({ channelLink, message, totalSent: sent, totalFailed: failed });
          bot
            .sendMessage(chatId, `🎉 *Campaign Complete!*\n\n✅ Sent: *${sent}*\n❌ Failed: *${failed}*\n👥 Total: *${members.length}*`, {
              parse_mode: "Markdown",
              reply_markup: mainKeyboard(),
            })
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
        await send(chatId, "✅ Campaign already completed. Start a new one.");
        return;
      }

      await send(chatId, `▶️ *Resuming Campaign*\n\nContinuing from where we left off...\n⏳ Remaining: ${remaining}`);

      const channelLink = blastState.channelLink ?? "unknown";
      const message = blastState.message ?? "";

      await resumeBlast(1500, async (sent, failed) => {
        try {
          await db.insert(campaignsTable).values({ channelLink, message, totalSent: sent, totalFailed: failed });
          bot
            .sendMessage(chatId, `🎉 *Campaign Complete!*\n\n✅ Sent: *${sent}*\n❌ Failed: *${failed}*\n👥 Total: *${blastState.total}*`, {
              parse_mode: "Markdown",
              reply_markup: mainKeyboard(),
            })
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
        await send(chatId, "📊 *Status*\n\nNo campaign has been run yet.\nSet a target and message, then tap 🚀 Start Campaign.");
        return;
      }

      await send(
        chatId,
        `📊 *Campaign Status*\n\n` +
        `🎯 Target: \`${blastState.channelLink ?? "—"}\`\n\n` +
        `[${bar}] ${pct}%\n\n` +
        `✅ Sent: *${blastState.sent}*\n` +
        `❌ Failed: *${blastState.failed}*\n` +
        `⏳ Remaining: *${remaining}*\n` +
        `👥 Total: *${blastState.total}*\n\n` +
        (blastState.running
          ? `⚡ *Running* — now: @${blastState.currentUser ?? "..."}`
          : remaining > 0
          ? "⏸️ *Paused* — tap ▶️ Resume Campaign"
          : "🏁 *Completed*")
      );
      return;
    }

    // ── Premium ──
    if (data === "action_premium") {
      await send(chatId, `⭐ *Premium Plans*\n\nChoose a plan to see details and payment info:`, {
        reply_markup: premiumKeyboard(),
      });
      return;
    }

    // ── Individual Plan Details ──
    for (const plan of PLANS) {
      if (data === `plan_${plan.id}`) {
        const details =
          `${plan.label}\n\n` +
          `*Features:*\n${plan.features}\n\n` +
          `*Payment Details:*\n` +
          `💳 UPI ID: \`${plan.upiId}\`\n` +
          `💰 Amount: *₹${plan.amount}*\n\n` +
          `1️⃣ Pay via UPI to the ID above\n` +
          `2️⃣ Tap *Submit Payment Request* below\n` +
          `3️⃣ Admin will verify and activate your plan`;

        const planKeyboard: TelegramBot.InlineKeyboardMarkup = {
          inline_keyboard: [
            [{ text: "💳 Submit Payment Request", callback_data: `submit_pay_${plan.id}` }],
            ...premiumKeyboard().inline_keyboard,
          ],
        };

        if (plan.qrPath) {
          try {
            await bot.sendPhoto(chatId, plan.qrPath, {
              caption: details,
              parse_mode: "Markdown",
              reply_markup: planKeyboard,
            });
            return;
          } catch {
            // fall through to text
          }
        }

        await send(chatId, details, { reply_markup: planKeyboard });
        return;
      }

      // ── Submit payment request ──
      if (data === `submit_pay_${plan.id}`) {
        // Check if already has pending request
        const pending = await db
          .select()
          .from(paymentRequestsTable)
          .where(eq(paymentRequestsTable.chatId, chatId));
        const hasPending = pending.some((r) => r.status === "pending");

        if (hasPending) {
          await send(chatId, "⏳ You already have a pending payment request. Please wait for admin approval.\n\nContact 📞 Support if needed.");
          return;
        }

        const fromUser = query.from;
        await db.insert(paymentRequestsTable).values({
          chatId,
          username: fromUser?.username ?? null,
          firstName: fromUser?.first_name ?? null,
          planId: plan.id,
          planName: plan.name,
          amount: plan.amount,
          status: "pending",
        });

        await send(
          chatId,
          `✅ *Payment Request Submitted!*\n\n` +
          `📦 Plan: *${plan.name}*\n` +
          `💰 Amount: *₹${plan.amount}*\n\n` +
          `The admin will verify your payment and activate your plan shortly.\n\nYou'll receive a notification here once it's approved.`,
          { reply_markup: mainKeyboard() }
        );
        return;
      }
    }

    // ── My Plan ──
    if (data === "action_myplan") {
      const rows = await db.select().from(userPlansTable).where(eq(userPlansTable.chatId, chatId));
      const row = rows[0] ?? null;
      await send(chatId, `💎 *My Plan*\n\n${formatPlanRow(row)}`);
      return;
    }

    // ── Gift Code ──
    if (data === "action_giftcode") {
      session.step = "waiting_gift_code";
      await send(
        chatId,
        `🎁 *Redeem Gift Code*\n\nSend your gift code below to activate Premium access:\n_(Codes are case-sensitive, exactly as given)_`
      );
      return;
    }

    // ── Support ──
    if (data === "action_support") {
      await send(
        chatId,
        `📞 *Support*\n\nFor help with payments, plan activation, or any issues — contact us directly:`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: "💬 Chat with Support", url: `https://t.me/${SUPPORT_USERNAME}` }],
              [{ text: "⬅️ Back to Menu", callback_data: "action_back" }],
            ],
          },
        }
      );
      return;
    }
  });

  // ─── Text message handler ────────────────────────────────────────────────────
  bot.on("message", async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text ?? "";
    if (text.startsWith("/")) return;

    const session = getSession(chatId);

    // ── Login: phone ──
    if (session.step === "waiting_phone") {
      session.phone = text.trim();
      session.step = "waiting_otp";
      try {
        const hash = await sendCode(session.phone);
        session.phoneCodeHash = hash;
        await send(chatId, "✅ OTP sent! Enter the code you received in Telegram:");
      } catch (err: unknown) {
        const e = err as { message?: string };
        session.step = "idle";
        await send(chatId, `❌ Error: ${e.message ?? "Unknown error"}`);
      }
      return;
    }

    // ── Login: OTP ──
    if (session.step === "waiting_otp") {
      try {
        await verifyCode(session.phone!, session.phoneCodeHash!, text.trim());
        session.step = "logged_in";
        const status = getAuthStatus();
        await send(
          chatId,
          `🎉 Logged in as *${status.firstName ?? status.username}*!\n\nTap 🎯 Set Target to begin.`,
          { reply_markup: mainKeyboard() }
        );
      } catch (err: unknown) {
        const e = err as { message?: string };
        if (e.message === "2FA_REQUIRED") {
          session.step = "waiting_2fa";
          await send(chatId, "🔐 2FA is enabled. Enter your Telegram password:");
        } else {
          session.step = "idle";
          await send(chatId, `❌ Login failed: ${e.message ?? "Invalid code"}`);
        }
      }
      return;
    }

    // ── Login: 2FA ──
    if (session.step === "waiting_2fa") {
      try {
        await verifyCode(session.phone!, session.phoneCodeHash!, "", text.trim());
        session.step = "logged_in";
        const status = getAuthStatus();
        await send(
          chatId,
          `🎉 Logged in as *${status.firstName ?? status.username}*!\n\nTap 🎯 Set Target to begin.`,
          { reply_markup: mainKeyboard() }
        );
      } catch (err: unknown) {
        const e = err as { message?: string };
        session.step = "idle";
        await send(chatId, `❌ 2FA failed: ${e.message ?? "Wrong password"}`);
      }
      return;
    }

    // ── Set Target ──
    if (session.step === "waiting_channel") {
      session.channelLink = text.trim();
      session.step = "logged_in";
      await send(
        chatId,
        `✅ *Target set!*\n\nChannel: \`${session.channelLink}\`\n\nNow tap ✉️ Set DM Message to write your message, or 🚀 Start Campaign if you already have one.`,
        { reply_markup: mainKeyboard() }
      );
      return;
    }

    // ── Set DM Message ──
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

    // ── Gift Code redemption ──
    if (session.step === "waiting_gift_code") {
      const code = text.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      session.step = "idle";

      const rows = await db.select().from(giftCodesTable).where(eq(giftCodesTable.code, code));
      const gift = rows[0];

      if (!gift) {
        await send(chatId, `❌ *Invalid code.* No gift code found for \`${code}\`.\n\nDouble-check and tap 🎁 Gift Code to try again.`);
        return;
      }

      // Check if this user already redeemed this code
      const alreadyUsed = await db
        .select()
        .from(giftCodeUsesTable)
        .where(eq(giftCodeUsesTable.code, code))
        .then((r) => r.some((u) => u.chatId === chatId));

      if (alreadyUsed) {
        await send(chatId, "❌ *You have already redeemed this code.* Each code can only be used once per user.\n\nContact 📞 Support if you need help.");
        return;
      }

      // Check max uses
      if (gift.maxUses !== null && gift.usedCount >= gift.maxUses) {
        await send(chatId, "❌ *This code has reached its maximum uses.* It is no longer valid.\n\nContact 📞 Support to get a new code.");
        return;
      }

      // Record use and increment counter
      const now = new Date();
      await db.insert(giftCodeUsesTable).values({ code, chatId, usedAt: now });
      await db
        .update(giftCodesTable)
        .set({ usedCount: gift.usedCount + 1 })
        .where(eq(giftCodesTable.code, code));

      // Compute expiry
      const expiresAt = gift.durationDays
        ? new Date(now.getTime() + gift.durationDays * 86_400_000)
        : null;

      // Upsert user plan
      const existing = await db.select().from(userPlansTable).where(eq(userPlansTable.chatId, chatId));
      if (existing.length > 0) {
        await db
          .update(userPlansTable)
          .set({ plan: gift.planName, expiresAt, activatedAt: now })
          .where(eq(userPlansTable.chatId, chatId));
      } else {
        await db.insert(userPlansTable).values({ chatId, plan: gift.planName, expiresAt, activatedAt: now });
      }

      await send(
        chatId,
        `🎉 *Gift Code Activated!*\n\n` +
        `✅ Plan: *${gift.planName}*\n` +
        `⏳ Duration: *${durationLabel(gift.durationDays)}*\n` +
        (expiresAt ? `📅 Expires: *${expiresAt.toLocaleDateString()}*` : `♾️ *Unlimited access activated!*`),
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
