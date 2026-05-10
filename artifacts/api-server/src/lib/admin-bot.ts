import TelegramBot from "node-telegram-bot-api";
import { eq, desc } from "drizzle-orm";
import { logger } from "./logger";
import {
  db,
  botUsersTable,
  userPlansTable,
  paymentRequestsTable,
  giftCodesTable,
} from "@workspace/db";

const ADMIN_BOT_TOKEN = process.env.ADMIN_BOT_TOKEN ?? "";
const ADMIN_CHAT_ID = 5260253836;

// ─── Helpers ──────────────────────────────────────────────────────────────────
function randomCode(len = 10): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: len }, () =>
    chars[Math.floor(Math.random() * chars.length)]
  ).join("");
}

function durationLabel(days: number | null): string {
  if (days === null) return "♾️ Unlimited";
  if (days === 1) return "1 Day";
  if (days === 3) return "3 Days";
  if (days === 7) return "7 Days";
  if (days === 30) return "1 Month";
  return `${days} Days`;
}

function isAdmin(chatId: number): boolean {
  return chatId === ADMIN_CHAT_ID;
}

// ─── Session ──────────────────────────────────────────────────────────────────
interface AdminSession {
  step:
    | "idle"
    | "waiting_ban_id"
    | "waiting_unban_id"
    | "waiting_broadcast";
}

const sessions = new Map<number, AdminSession>();
function getSession(chatId: number): AdminSession {
  if (!sessions.has(chatId)) sessions.set(chatId, { step: "idle" });
  return sessions.get(chatId)!;
}

// ─── Keyboards ────────────────────────────────────────────────────────────────
function adminKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "👥 Users", callback_data: "admin_users" },
        { text: "💳 Payments", callback_data: "admin_payments" },
      ],
      [
        { text: "⏳ Payment Pending", callback_data: "admin_pending" },
        { text: "🚫 Ban User", callback_data: "admin_ban" },
      ],
      [
        { text: "🎁 Gift Code", callback_data: "admin_giftcode" },
        { text: "📢 Broadcast", callback_data: "admin_broadcast" },
      ],
    ],
  };
}

function giftDurationKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "1 Day", callback_data: "gc_1" },
        { text: "3 Days", callback_data: "gc_3" },
        { text: "7 Days", callback_data: "gc_7" },
      ],
      [
        { text: "1 Month", callback_data: "gc_30" },
        { text: "♾️ Unlimited", callback_data: "gc_0" },
      ],
      [{ text: "⬅️ Back", callback_data: "admin_back" }],
    ],
  };
}

function backKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [[{ text: "⬅️ Back to Panel", callback_data: "admin_back" }]],
  };
}

// ─── Main export ──────────────────────────────────────────────────────────────
let adminBotInstance: TelegramBot | null = null;

export function getAdminBot(): TelegramBot | null {
  return adminBotInstance;
}

export function startAdminBot(): TelegramBot {
  if (!ADMIN_BOT_TOKEN) {
    logger.warn("ADMIN_BOT_TOKEN not set — admin bot will not start");
    return null as unknown as TelegramBot;
  }

  const bot = new TelegramBot(ADMIN_BOT_TOKEN, { polling: true });
  adminBotInstance = bot;

  const send = (chatId: number, text: string, extra?: TelegramBot.SendMessageOptions) =>
    bot.sendMessage(chatId, text, { parse_mode: "Markdown", ...extra });

  const guard = (chatId: number) => {
    if (!isAdmin(chatId)) {
      send(chatId, "❌ Unauthorised.").catch(() => {});
      return false;
    }
    return true;
  };

  // /start — admin panel
  bot.onText(/\/start/, async (msg) => {
    const chatId = msg.chat.id;
    if (!guard(chatId)) return;

    const totalUsers = await db.select().from(botUsersTable);
    const totalPremium = await db
      .select()
      .from(userPlansTable)
      .then((rows) => rows.filter((r) => r.plan !== "free").length);
    const pending = await db
      .select()
      .from(paymentRequestsTable)
      .then((rows) => rows.filter((r) => r.status === "pending").length);

    await send(
      chatId,
      `🛡️ *Admin Panel — Midnight Auto DM*\n\n` +
        `👥 Total Users: *${totalUsers.length}*\n` +
        `💎 Premium Active: *${totalPremium}*\n` +
        `⏳ Pending Payments: *${pending}*\n\n` +
        `Select an option below:`,
      { reply_markup: adminKeyboard() }
    );
  });

  // Callback query handler
  bot.on("callback_query", async (query) => {
    const chatId = query.message?.chat.id;
    if (!chatId || !guard(chatId)) return;
    await bot.answerCallbackQuery(query.id);

    const session = getSession(chatId);
    const data = query.data ?? "";

    // ── Back ──
    if (data === "admin_back") {
      session.step = "idle";
      const totalUsers = await db.select().from(botUsersTable);
      const totalPremium = await db
        .select()
        .from(userPlansTable)
        .then((rows) => rows.filter((r) => r.plan !== "free").length);
      const pending = await db
        .select()
        .from(paymentRequestsTable)
        .then((rows) => rows.filter((r) => r.status === "pending").length);

      await send(
        chatId,
        `🛡️ *Admin Panel*\n\n👥 Total Users: *${totalUsers.length}*\n💎 Premium Active: *${totalPremium}*\n⏳ Pending Payments: *${pending}*`,
        { reply_markup: adminKeyboard() }
      );
      return;
    }

    // ── 👥 Users ──
    if (data === "admin_users") {
      const users = await db
        .select()
        .from(botUsersTable)
        .orderBy(desc(botUsersTable.joinedAt));

      if (users.length === 0) {
        await send(chatId, "👥 *Users*\n\nNo users yet.", { reply_markup: backKeyboard() });
        return;
      }

      const planRows = await db.select().from(userPlansTable);
      const planMap = new Map(planRows.map((p) => [p.chatId, p.plan]));

      const chunks: string[] = [];
      let block = `👥 *All Users (${users.length})*\n\n`;
      for (const u of users) {
        const plan = planMap.get(u.chatId) ?? "free";
        const line =
          `${u.banned ? "🚫" : "✅"} *${u.firstName ?? "Unknown"}* ` +
          `(@${u.username ?? "—"}) | \`${u.chatId}\`\n` +
          `   Plan: ${plan} | Joined: ${new Date(u.joinedAt).toLocaleDateString()}\n`;

        if ((block + line).length > 3800) {
          chunks.push(block);
          block = line;
        } else {
          block += line;
        }
      }
      chunks.push(block);

      for (let i = 0; i < chunks.length; i++) {
        await send(chatId, chunks[i], i === chunks.length - 1 ? { reply_markup: backKeyboard() } : undefined);
      }
      return;
    }

    // ── 💳 Payments (approved premium users) ──
    if (data === "admin_payments") {
      const premiumRows = await db
        .select()
        .from(userPlansTable)
        .orderBy(desc(userPlansTable.activatedAt));

      const active = premiumRows.filter((r) => r.plan !== "free");

      if (active.length === 0) {
        await send(chatId, "💳 *Payments*\n\nNo premium users yet.", { reply_markup: backKeyboard() });
        return;
      }

      const userRows = await db.select().from(botUsersTable);
      const userMap = new Map(userRows.map((u) => [u.chatId, u]));

      let msg = `💳 *Premium Users (${active.length})*\n\n`;
      for (const row of active) {
        const u = userMap.get(row.chatId);
        const exp = row.expiresAt
          ? `Expires: ${new Date(row.expiresAt).toLocaleDateString()}`
          : "Unlimited";
        msg +=
          `👤 *${u?.firstName ?? "Unknown"}* (@${u?.username ?? "—"})\n` +
          `   ID: \`${row.chatId}\` | Plan: *${row.plan}*\n` +
          `   ${exp}\n\n`;
      }

      await send(chatId, msg, { reply_markup: backKeyboard() });
      return;
    }

    // ── ⏳ Payment Pending ──
    if (data === "admin_pending") {
      const pending = await db
        .select()
        .from(paymentRequestsTable)
        .where(eq(paymentRequestsTable.status, "pending"))
        .orderBy(desc(paymentRequestsTable.createdAt));

      if (pending.length === 0) {
        await send(chatId, "⏳ *Payment Pending*\n\nNo pending requests. ✅", { reply_markup: backKeyboard() });
        return;
      }

      await send(chatId, `⏳ *Payment Pending (${pending.length})*\n\nReview each request below:`, {
        reply_markup: backKeyboard(),
      });

      for (const req of pending) {
        const text =
          `📋 *Request #${req.id}*\n` +
          `👤 ${req.firstName ?? "Unknown"} (@${req.username ?? "—"})\n` +
          `🆔 Chat ID: \`${req.chatId}\`\n` +
          `📦 Plan: *${req.planName}*\n` +
          `💰 Amount: *₹${req.amount}*\n` +
          `🕐 Submitted: ${new Date(req.createdAt).toLocaleString()}`;

        await bot.sendMessage(chatId, text, {
          parse_mode: "Markdown",
          reply_markup: {
            inline_keyboard: [
              [
                { text: "✅ Approve", callback_data: `approve_${req.id}` },
                { text: "❌ Reject", callback_data: `reject_${req.id}` },
              ],
            ],
          },
        });
      }
      return;
    }

    // ── Approve payment ──
    if (data.startsWith("approve_")) {
      const reqId = parseInt(data.replace("approve_", ""), 10);
      const rows = await db
        .select()
        .from(paymentRequestsTable)
        .where(eq(paymentRequestsTable.id, reqId));
      const req = rows[0];
      if (!req) {
        await send(chatId, "❌ Request not found.");
        return;
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 86_400_000); // 1 month default

      await db
        .update(paymentRequestsTable)
        .set({ status: "approved", reviewedAt: now })
        .where(eq(paymentRequestsTable.id, reqId));

      // Upsert plan
      const existing = await db
        .select()
        .from(userPlansTable)
        .where(eq(userPlansTable.chatId, req.chatId));
      if (existing.length > 0) {
        await db
          .update(userPlansTable)
          .set({ plan: req.planId, expiresAt, activatedAt: now })
          .where(eq(userPlansTable.chatId, req.chatId));
      } else {
        await db
          .insert(userPlansTable)
          .values({ chatId: req.chatId, plan: req.planId, expiresAt, activatedAt: now });
      }

      // Notify user
      bot
        .sendMessage(
          req.chatId,
          `🎉 *Payment Approved!*\n\nYour *${req.planName}* plan is now active.\n📅 Expires: ${expiresAt.toLocaleDateString()}\n\nThank you for your purchase! 🙏`,
          { parse_mode: "Markdown" }
        )
        .catch(() => {});

      await send(chatId, `✅ Approved #${reqId} — ${req.firstName ?? req.chatId} activated *${req.planName}*.`);
      return;
    }

    // ── Reject payment ──
    if (data.startsWith("reject_")) {
      const reqId = parseInt(data.replace("reject_", ""), 10);
      const rows = await db
        .select()
        .from(paymentRequestsTable)
        .where(eq(paymentRequestsTable.id, reqId));
      const req = rows[0];
      if (!req) {
        await send(chatId, "❌ Request not found.");
        return;
      }

      await db
        .update(paymentRequestsTable)
        .set({ status: "rejected", reviewedAt: new Date() })
        .where(eq(paymentRequestsTable.id, reqId));

      // Notify user
      bot
        .sendMessage(
          req.chatId,
          `❌ *Payment Rejected*\n\nYour payment request for *${req.planName}* could not be verified.\n\nIf you believe this is a mistake, contact 📞 @SHUBHxSELLER with your payment screenshot.`,
          { parse_mode: "Markdown" }
        )
        .catch(() => {});

      await send(chatId, `❌ Rejected #${reqId} — user has been notified.`);
      return;
    }

    // ── 🚫 Ban User ──
    if (data === "admin_ban") {
      const banned = await db
        .select()
        .from(botUsersTable)
        .then((rows) => rows.filter((r) => r.banned));

      let msg = `🚫 *Ban User*\n\nSend a user's Chat ID to ban them.\n\n`;

      if (banned.length > 0) {
        msg += `*Currently Banned (${banned.length}):*\n`;
        const buttons: TelegramBot.InlineKeyboardButton[][] = banned.map((u) => [
          {
            text: `🔓 Unban ${u.firstName ?? u.chatId}`,
            callback_data: `unban_${u.chatId}`,
          },
        ]);
        buttons.push([{ text: "⬅️ Back", callback_data: "admin_back" }]);

        session.step = "waiting_ban_id";
        await send(chatId, msg + banned.map((u) => `• \`${u.chatId}\` @${u.username ?? "—"}`).join("\n"), {
          reply_markup: { inline_keyboard: buttons },
        });
      } else {
        msg += "No users are currently banned.";
        session.step = "waiting_ban_id";
        await send(chatId, msg, { reply_markup: backKeyboard() });
      }
      return;
    }

    // ── Unban ──
    if (data.startsWith("unban_")) {
      const targetId = parseInt(data.replace("unban_", ""), 10);
      await db
        .update(botUsersTable)
        .set({ banned: false, bannedAt: null })
        .where(eq(botUsersTable.chatId, targetId));

      bot.sendMessage(targetId, "✅ You have been *unbanned*. You can now use the bot again.", { parse_mode: "Markdown" }).catch(() => {});
      session.step = "idle";
      await send(chatId, `✅ User \`${targetId}\` has been unbanned.`, { reply_markup: adminKeyboard() });
      return;
    }

    // ── 🎁 Gift Code ──
    if (data === "admin_giftcode") {
      session.step = "idle";
      await send(chatId, "🎁 *Generate Gift Code*\n\nSelect the duration for this code:", {
        reply_markup: giftDurationKeyboard(),
      });
      return;
    }

    // ── Gift code duration selected ──
    if (data.startsWith("gc_")) {
      const raw = data.replace("gc_", "");
      const durationDays = raw === "0" ? null : parseInt(raw, 10);
      const code = randomCode();

      await db.insert(giftCodesTable).values({ code, durationDays, planName: "premium" });

      await send(
        chatId,
        `✅ *Gift Code Generated!*\n\n🎟️ Code: \`${code}\`\n⏳ Duration: *${durationLabel(durationDays)}*\n\nShare this with the user. They tap 🎁 Gift Code in the main bot and enter it.`,
        { reply_markup: giftDurationKeyboard() }
      );
      return;
    }

    // ── 📢 Broadcast ──
    if (data === "admin_broadcast") {
      session.step = "waiting_broadcast";
      await send(chatId, "📢 *Broadcast*\n\nSend the message you want to broadcast to all users:\n_(This will be sent to every registered user)_", {
        reply_markup: backKeyboard(),
      });
      return;
    }
  });

  // ─── Text messages ──────────────────────────────────────────────────────────
  bot.on("message", async (msg) => {
    const chatId = msg.chat.id;
    if (!isAdmin(chatId)) return;
    const text = msg.text ?? "";
    if (text.startsWith("/")) return;

    const session = getSession(chatId);

    // ── Ban flow ──
    if (session.step === "waiting_ban_id") {
      const targetId = parseInt(text.trim(), 10);
      if (isNaN(targetId)) {
        await bot.sendMessage(chatId, "❌ Invalid Chat ID. Send a numeric chat ID.", { parse_mode: "Markdown" });
        return;
      }

      const now = new Date();
      const existing = await db
        .select()
        .from(botUsersTable)
        .where(eq(botUsersTable.chatId, targetId));

      if (existing.length > 0) {
        await db
          .update(botUsersTable)
          .set({ banned: true, bannedAt: now })
          .where(eq(botUsersTable.chatId, targetId));
      } else {
        await db
          .insert(botUsersTable)
          .values({ chatId: targetId, banned: true, bannedAt: now });
      }

      bot
        .sendMessage(targetId, "🚫 You have been *banned* from using this bot. Contact @SHUBHxSELLER if you believe this is an error.", {
          parse_mode: "Markdown",
        })
        .catch(() => {});

      session.step = "idle";
      await bot.sendMessage(
        chatId,
        `✅ User \`${targetId}\` has been banned.`,
        { parse_mode: "Markdown", reply_markup: adminKeyboard() }
      );
      return;
    }

    // ── Broadcast flow ──
    if (session.step === "waiting_broadcast") {
      session.step = "idle";

      const allUsers = await db.select().from(botUsersTable).then((rows) => rows.filter((r) => !r.banned));

      await bot.sendMessage(chatId, `📢 Broadcasting to *${allUsers.length}* users...`, { parse_mode: "Markdown" });

      let sent = 0;
      let failed = 0;
      for (const user of allUsers) {
        try {
          await bot.sendMessage(user.chatId, text, { parse_mode: "Markdown" });
          sent++;
        } catch {
          failed++;
        }
        await new Promise((r) => setTimeout(r, 300));
      }

      await bot.sendMessage(
        chatId,
        `📢 *Broadcast Complete!*\n\n✅ Delivered: *${sent}*\n❌ Failed: *${failed}*`,
        { parse_mode: "Markdown", reply_markup: adminKeyboard() }
      );
      return;
    }
  });

  bot.on("polling_error", (err) => {
    logger.error({ err }, "Admin bot polling error");
  });

  logger.info("Admin bot started");
  return bot;
}
