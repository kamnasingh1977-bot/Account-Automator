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
  blastState,
} from "./telegram-service";
import { db, campaignsTable } from "@workspace/db";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, "..", "..", "..", "..");
const WELCOME_IMAGE = path.join(WORKSPACE_ROOT, "attached_assets", "photo_2026-05-08_22-03-59_1778258529001.jpg");

interface UserSession {
  step:
    | "idle"
    | "waiting_phone"
    | "waiting_otp"
    | "waiting_2fa"
    | "waiting_channel"
    | "waiting_message"
    | "logged_in";
  phone?: string;
  phoneCodeHash?: string;
  channelLink?: string;
}

const sessions: Map<number, UserSession> = new Map();

function getSession(chatId: number): UserSession {
  if (!sessions.has(chatId)) {
    sessions.set(chatId, { step: "idle" });
  }
  return sessions.get(chatId)!;
}

function mainKeyboard(loggedIn: boolean): TelegramBot.InlineKeyboardMarkup {
  const buttons: TelegramBot.InlineKeyboardButton[][] = [
    [
      { text: "🚀 DM Blast", callback_data: "action_campaign" },
      { text: "📊 History", callback_data: "action_history" },
    ],
  ];

  if (loggedIn) {
    buttons.push([
      { text: "📋 Blast Status", callback_data: "action_blaststatus" },
      { text: "🚪 Logout", callback_data: "action_logout" },
    ]);
  } else {
    buttons.push([
      { text: "🔐 Login to Account", callback_data: "action_login" },
    ]);
  }

  return { inline_keyboard: buttons };
}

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

export function startBot(): TelegramBot {
  if (!BOT_TOKEN) {
    logger.warn("TELEGRAM_BOT_TOKEN not set — bot will not start");
    return null as unknown as TelegramBot;
  }

  const bot = new TelegramBot(BOT_TOKEN, { polling: true });

  const send = (chatId: number, text: string) =>
    bot.sendMessage(chatId, text, { parse_mode: "Markdown" });

  // /start — send image + welcome text + inline buttons
  bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    session.step = "idle";

    const fromUser = msg.from;
    const displayName =
      fromUser?.username
        ? `@${fromUser.username}`
        : fromUser?.first_name ?? "User";

    const caption = buildWelcomeCaption(displayName, chatId);
    const keyboard = mainKeyboard(getAuthStatus().loggedIn);

    try {
      await bot.sendPhoto(chatId, WELCOME_IMAGE, {
        caption,
        parse_mode: "Markdown",
        reply_markup: keyboard,
      });
    } catch (err) {
      logger.error({ err }, "Failed to send welcome photo, falling back to text");
      await bot.sendMessage(chatId, caption, {
        parse_mode: "Markdown",
        reply_markup: keyboard,
      });
    }
  });

  // Inline button callbacks
  bot.on("callback_query", async (query) => {
    const chatId = query.message?.chat.id;
    if (!chatId) return;

    await bot.answerCallbackQuery(query.id);

    const session = getSession(chatId);
    const data = query.data ?? "";

    if (data === "action_login") {
      const status = getAuthStatus();
      if (status.loggedIn) {
        await send(chatId, `Already logged in as *${status.firstName ?? status.username}* (${status.phone}).`);
        return;
      }
      session.step = "waiting_phone";
      await send(chatId, "Please send your phone number in international format (e.g. +1234567890):");
      return;
    }

    if (data === "action_logout") {
      await logout();
      session.step = "idle";
      await send(chatId, "Logged out successfully. Use /start to restart.");
      return;
    }

    if (data === "action_campaign") {
      const status = getAuthStatus();
      if (!status.loggedIn) {
        await send(chatId, "You need to log in first. Tap 🔐 Login or use /login.");
        return;
      }
      if (blastState.running) {
        await send(chatId, `A blast is already running: ${blastState.sent}/${blastState.total} sent.\nCurrent: ${blastState.currentUser ?? "..."}`);
        return;
      }
      session.step = "waiting_channel";
      await send(chatId, "Send the channel link or username (e.g. @mychannel or https://t.me/mychannel):");
      return;
    }

    if (data === "action_history") {
      const campaigns = await db
        .select()
        .from(campaignsTable)
        .orderBy(campaignsTable.createdAt)
        .limit(10);

      if (campaigns.length === 0) {
        await send(chatId, "No campaigns yet. Start your first blast with 🚀 DM Blast.");
        return;
      }
      const lines = campaigns.map(
        (c, i) =>
          `*${i + 1}.* ${c.channelLink}\nSent: ${c.totalSent} | Failed: ${c.totalFailed}\n${new Date(c.createdAt).toLocaleString()}`
      );
      await send(chatId, `*Recent Campaigns:*\n\n${lines.join("\n\n")}`);
      return;
    }

    if (data === "action_blaststatus") {
      if (!blastState.running) {
        await send(chatId, "No blast is currently running.");
        return;
      }
      await send(
        chatId,
        `*Blast in progress:*\nSent: ${blastState.sent}/${blastState.total}\nFailed: ${blastState.failed}\nCurrent: ${blastState.currentUser ?? "..."}`
      );
      return;
    }
  });

  bot.onText(/\/login/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    const status = getAuthStatus();
    if (status.loggedIn) {
      await send(chatId, `Already logged in as *${status.firstName ?? status.username}* (${status.phone}).`);
      return;
    }
    session.step = "waiting_phone";
    await send(chatId, "Please send your phone number in international format (e.g. +1234567890):");
  });

  bot.onText(/\/status/, async (msg) => {
    const chatId = msg.chat.id;
    const status = getAuthStatus();
    if (status.loggedIn) {
      await send(chatId, `Logged in as *${status.firstName ?? status.username}* (${status.phone})`);
    } else {
      await send(chatId, "Not logged in. Use /login to log in.");
    }
  });

  bot.onText(/\/logout/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    await logout();
    session.step = "idle";
    await send(chatId, "Logged out successfully.");
  });

  bot.onText(/\/campaign/, async (msg) => {
    const chatId = msg.chat.id;
    const session = getSession(chatId);
    const status = getAuthStatus();
    if (!status.loggedIn) {
      await send(chatId, "You need to log in first. Use /login.");
      return;
    }
    if (blastState.running) {
      await send(chatId, `A blast is already running: ${blastState.sent}/${blastState.total} sent.\nCurrent: ${blastState.currentUser ?? "..."}`);
      return;
    }
    session.step = "waiting_channel";
    await send(chatId, "Send the channel link or username (e.g. @mychannel or https://t.me/mychannel):");
  });

  bot.onText(/\/history/, async (msg) => {
    const chatId = msg.chat.id;
    const campaigns = await db
      .select()
      .from(campaignsTable)
      .orderBy(campaignsTable.createdAt)
      .limit(10);

    if (campaigns.length === 0) {
      await send(chatId, "No campaigns yet.");
      return;
    }
    const lines = campaigns.map(
      (c, i) =>
        `*${i + 1}.* ${c.channelLink}\nSent: ${c.totalSent} | Failed: ${c.totalFailed}\n${new Date(c.createdAt).toLocaleString()}`
    );
    await send(chatId, `*Recent Campaigns:*\n\n${lines.join("\n\n")}`);
  });

  bot.onText(/\/blaststatus/, async (msg) => {
    const chatId = msg.chat.id;
    if (!blastState.running) {
      await send(chatId, "No blast is currently running.");
      return;
    }
    await send(
      chatId,
      `*Blast in progress:*\nSent: ${blastState.sent}/${blastState.total}\nFailed: ${blastState.failed}\nCurrent: ${blastState.currentUser ?? "..."}`
    );
  });

  bot.on("message", async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text ?? "";
    if (text.startsWith("/")) return;

    const session = getSession(chatId);

    if (session.step === "waiting_phone") {
      session.phone = text.trim();
      session.step = "waiting_otp";
      try {
        const hash = await sendCode(session.phone);
        session.phoneCodeHash = hash;
        await send(chatId, "OTP sent! Please enter the code you received:");
      } catch (err: unknown) {
        const e = err as { message?: string };
        session.step = "idle";
        await send(chatId, `Error sending code: ${e.message ?? "Unknown error"}`);
      }
      return;
    }

    if (session.step === "waiting_otp") {
      const code = text.trim();
      try {
        await verifyCode(session.phone!, session.phoneCodeHash!, code);
        session.step = "logged_in";
        const status = getAuthStatus();
        await send(chatId, `Successfully logged in as *${status.firstName ?? status.username}*!\n\nUse /campaign or tap 🚀 DM Blast to start.`);
      } catch (err: unknown) {
        const e = err as { message?: string };
        if (e.message === "2FA_REQUIRED") {
          session.step = "waiting_2fa";
          await send(chatId, "Two-factor authentication is enabled. Please enter your 2FA password:");
        } else {
          session.step = "idle";
          await send(chatId, `Login failed: ${e.message ?? "Invalid code"}`);
        }
      }
      return;
    }

    if (session.step === "waiting_2fa") {
      const password = text.trim();
      try {
        await verifyCode(session.phone!, session.phoneCodeHash!, "", password);
        session.step = "logged_in";
        const status = getAuthStatus();
        await send(chatId, `Successfully logged in as *${status.firstName ?? status.username}*!\n\nUse /campaign or tap 🚀 DM Blast to start.`);
      } catch (err: unknown) {
        const e = err as { message?: string };
        session.step = "idle";
        await send(chatId, `2FA failed: ${e.message ?? "Wrong password"}`);
      }
      return;
    }

    if (session.step === "waiting_channel") {
      session.channelLink = text.trim();
      session.step = "waiting_message";
      await send(chatId, `Channel set to: \`${session.channelLink}\`\n\nNow send the message you want to send to all join request members:`);
      return;
    }

    if (session.step === "waiting_message") {
      const message = text.trim();
      const channelLink = session.channelLink!;
      session.step = "logged_in";

      await send(chatId, "Fetching join requests...");

      let members: Awaited<ReturnType<typeof getJoinRequests>>;
      try {
        members = await getJoinRequests(channelLink);
      } catch (err: unknown) {
        const e = err as { message?: string };
        await send(chatId, `Failed to fetch join requests: ${e.message ?? "Unknown error"}`);
        return;
      }

      if (members.length === 0) {
        await send(chatId, "No join requests found for that channel.");
        return;
      }

      await send(chatId, `Found *${members.length}* join requests. Starting blast...\n\nUse /blaststatus to check progress.`);

      await startBlast(channelLink, message, members, 1500, async (sent, failed) => {
        try {
          await db.insert(campaignsTable).values({ channelLink, message, totalSent: sent, totalFailed: failed });
          bot.sendMessage(chatId, `Blast complete!\nSent: *${sent}*\nFailed: *${failed}*\nTotal: *${members.length}*`, { parse_mode: "Markdown" }).catch(() => {});
        } catch (dbErr) {
          logger.error({ dbErr }, "Failed to save campaign");
        }
      });
      return;
    }
  });

  bot.on("polling_error", (err) => {
    logger.error({ err }, "Bot polling error");
  });

  logger.info("Telegram bot started");
  return bot;
}
