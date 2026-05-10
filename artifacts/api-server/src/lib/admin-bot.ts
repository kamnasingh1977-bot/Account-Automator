import TelegramBot from "node-telegram-bot-api";
import { eq, desc } from "drizzle-orm";
import { logger } from "./logger";
import { sharedState } from "./shared-state";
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

function usesLabel(uses: number | null): string {
  if (uses === null) return "♾️ Unlimited";
  return `${uses} user${uses === 1 ? "" : "s"}`;
}

function isAdmin(chatId: number): boolean {
  return chatId === ADMIN_CHAT_ID;
}

// ─── Session ──────────────────────────────────────────────────────────────────
interface AdminSession {
  step:
    | "idle"
    | "waiting_ban_id"
    | "waiting_broadcast"
    | "waiting_custom_code";
  pendingGc?: {
    code: string;
    durationDays?: number | null;
  };
}

const sessions = new Map<number, AdminSession>();
function getSession(chatId: number): AdminSession {
  if (!sessions.has(chatId)) sessions.set(chatId, { step: "idle" });
  return sessions.get(chatId)!;
}

// ─── Keyboards ────────────────────────────────────────────────────────────────
function adminKeyboard(): TelegramBot.InlineKeyboardMarkup {
  const mainLabel = sharedState.maintenanceMode
    ? "🟢 Maintenance: ON — Tap to Disable"
    : "🔧 Maintenance Mode: OFF — Tap to Enable";
  return {
    inline_keyboard: [
      [
        { text: "👥 Users", callback_data: "admin_users" },
        { text: "💳 Payments", callback_data: "admin_payments" },
      ],
      [
        { text: "⏳ Payments Pending", callback_data: "admin_pending" },
      ],
      [
        { text: "🚫 Ban User", callback_data: "admin_ban" },
        { text: "✅ Unban User", callback_data: "admin_unban" },
      ],
      [
        { text: "🎁 Gift Codes", callback_data: "admin_giftcode" },
        { text: "📢 Broadcast", callback_data: "admin_broadcast" },
      ],
      [
        { text: mainLabel, callback_data: "admin_maintenance" },
      ],
    ],
  };
}

function giftTypeKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "✏️ Custom Code", callback_data: "gc_type_custom" },
        { text: "🎲 Random Code", callback_data: "gc_type_random" },
      ],
      [{ text: "⬅️ Back", callback_data: "admin_back" }],
    ],
  };
}

function giftDurationKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "1 Day", callback_data: "gc_dur_1" },
        { text: "3 Days", callback_data: "gc_dur_3" },
        { text: "7 Days", callback_data: "gc_dur_7" },
      ],
      [
        { text: "1 Month", callback_data: "gc_dur_30" },
        { text: "♾️ Unlimited", callback_data: "gc_dur_0" },
      ],
      [{ text: "⬅️ Back", callback_data: "admin_giftcode" }],
    ],
  };
}

function giftUsesKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: "1 Use", callback_data: "gc_uses_1" },
        { text: "3 Uses", callback_data: "gc_uses_3" },
        { text: "5 Uses", callback_data: "gc_uses_5" },
      ],
      [
        { text: "10 Uses", callback_data: "gc_uses_10" },
        { text: "25 Uses", callback_data: "gc_uses_25" },
        { text: "♾️ Unlimited", callback_data: "gc_uses_0" },
      ],
      [{ text: "⬅️ Back", callback_data: "admin_giftcode" }],
    ],
  };
}

function backKeyboard(): TelegramBot.InlineKeyboardMarkup {
  return {
    inline_keyboard: [[{ text: "⬅️ Back to Panel", callback_data: "admin_back" }]],
  };
}

async function sendPanel(send: (chatId: number, text: string, extra?: TelegramBot.SendMessageOptions) => Promise<TelegramBot.Message>, chatId: number) {
  const totalUsers = await db.select().from(botUsersTable);
  const totalPremium = await db
    .select()
    .from(userPlansTable)
    .then((rows) => rows.filter((r) => r.plan !== "free").length);
  const pending = await db
    .select()
    .from(paymentRequestsTable)
    .then((rows) => rows.filter((r) => r.status === "pending").length);

  const modeStatus = sharedState.maintenanceMode
    ? "🟡 *Maintenance: ON*"
    : "🟢 *Bot: Live*";

  await send(
    chatId,
    `🛡️ *Admin Panel — Midnight Auto DM*\n\n` +
      `👥 Total Users: *${totalUsers.length}*\n` +
      `💎 Premium Active: *${totalPremium}*\n` +
      `⏳ Pending Payments: *${pending}*\n` +
      `Status: ${modeStatus}\n\n` +
      `Select an option below:`,
    { reply_markup: adminKeyboard() }
  );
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
    await sendPanel(send, chatId);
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
      session.pendingGc = undefined;
      await sendPanel(send, chatId);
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

    // ── 💳 Payments ──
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
      if (!req) { await send(chatId, "❌ Request not found."); return; }

      const now = new Date();
      const durationDays = parseInt(req.planId?.replace(/\D/g, "") || "30", 10) || 30;
      const expiresAt = new Date(now.getTime() + durationDays * 86_400_000);

      await db
        .update(paymentRequestsTable)
        .set({ status: "approved", reviewedAt: now })
        .where(eq(paymentRequestsTable.id, reqId));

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

      bot.sendMessage(
        req.chatId,
        `🎉 *Payment Approved!*\n\nYour *${req.planName}* plan is now active.\n📅 Expires: ${expiresAt.toLocaleDateString()}\n\nThank you! 🙏`,
        { parse_mode: "Markdown" }
      ).catch(() => {});

      await send(chatId, `✅ Approved #${reqId} — *${req.planName}* activated for \`${req.chatId}\`.`);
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
      if (!req) { await send(chatId, "❌ Request not found."); return; }

      await db
        .update(paymentRequestsTable)
        .set({ status: "rejected", reviewedAt: new Date() })
        .where(eq(paymentRequestsTable.id, reqId));

      bot.sendMessage(
        req.chatId,
        `❌ *Payment Rejected*\n\nYour payment for *${req.planName}* could not be verified.\n\nContact @SHUBHxSELLER with your payment screenshot if you believe this is a mistake.`,
        { parse_mode: "Markdown" }
      ).catch(() => {});

      await send(chatId, `❌ Rejected #${reqId} — user notified.`);
      return;
    }

    // ── 🚫 Ban User ──
    if (data === "admin_ban") {
      session.step = "waiting_ban_id";
      await send(
        chatId,
        `🚫 *Ban User*\n\nSend the *Chat ID* of the user you want to ban:\n_(You can find user IDs in the 👥 Users list)_`,
        { reply_markup: backKeyboard() }
      );
      return;
    }

    // ── ✅ Unban User ──
    if (data === "admin_unban") {
      const banned = await db
        .select()
        .from(botUsersTable)
        .then((rows) => rows.filter((r) => r.banned));

      if (banned.length === 0) {
        await send(chatId, "✅ *Unban User*\n\nNo users are currently banned.", { reply_markup: backKeyboard() });
        return;
      }

      const buttons: TelegramBot.InlineKeyboardButton[][] = banned.map((u) => [
        {
          text: `🔓 Unban: ${u.firstName ?? "Unknown"} (@${u.username ?? "—"}) | ${u.chatId}`,
          callback_data: `unban_${u.chatId}`,
        },
      ]);
      buttons.push([{ text: "⬅️ Back to Panel", callback_data: "admin_back" }]);

      await send(
        chatId,
        `✅ *Unban User*\n\n*Currently Banned (${banned.length}):*\nTap a user to unban them:`,
        { reply_markup: { inline_keyboard: buttons } }
      );
      return;
    }

    // ── Unban (individual) ──
    if (data.startsWith("unban_")) {
      const targetId = parseInt(data.replace("unban_", ""), 10);
      await db
        .update(botUsersTable)
        .set({ banned: false, bannedAt: null })
        .where(eq(botUsersTable.chatId, targetId));

      bot.sendMessage(targetId, "✅ You have been *unbanned*. You can now use the bot again.", { parse_mode: "Markdown" }).catch(() => {});
      session.step = "idle";
      await send(chatId, `✅ User \`${targetId}\` has been unbanned and notified.`, { reply_markup: adminKeyboard() });
      return;
    }

    // ── 🎁 Gift Codes ──
    if (data === "admin_giftcode") {
      session.step = "idle";
      session.pendingGc = undefined;

      const codes = await db
        .select()
        .from(giftCodesTable)
        .orderBy(desc(giftCodesTable.createdAt));

      let summary = "";
      if (codes.length > 0) {
        const recent = codes.slice(0, 5);
        summary = `\n\n*Recent codes (${codes.length} total):*\n` +
          recent.map((c) => {
            const uses = c.maxUses === null ? "∞" : `${c.usedCount}/${c.maxUses}`;
            return `• \`${c.code}\` — ${durationLabel(c.durationDays)} — ${uses} uses`;
          }).join("\n");
      }

      await send(
        chatId,
        `🎁 *Gift Code Creator*\n\nChoose how to set the code:${summary}`,
        { reply_markup: giftTypeKeyboard() }
      );
      return;
    }

    // ── Gift Code — custom code ──
    if (data === "gc_type_custom") {
      session.step = "waiting_custom_code";
      session.pendingGc = { code: "" };
      await send(chatId, `✏️ *Custom Code*\n\nType your desired gift code below:\n_(Letters and numbers only, min 3 chars — e.g. VIP7DAY)_`);
      return;
    }

    // ── Gift Code — random ──
    if (data === "gc_type_random") {
      const code = randomCode();
      session.pendingGc = { code };
      await send(
        chatId,
        `🎲 *Random code:* \`${code}\`\n\nNow select the *duration*:`,
        { reply_markup: giftDurationKeyboard() }
      );
      return;
    }

    // ── Gift Code — duration ──
    if (data.startsWith("gc_dur_")) {
      const raw = data.replace("gc_dur_", "");
      const durationDays = raw === "0" ? null : parseInt(raw, 10);

      if (!session.pendingGc?.code) {
        await send(chatId, "❌ Session expired. Tap 🎁 Gift Codes to start again.", { reply_markup: adminKeyboard() });
        return;
      }

      session.pendingGc.durationDays = durationDays;
      await send(
        chatId,
        `📦 Code: \`${session.pendingGc.code}\`\n⏳ Duration: *${durationLabel(durationDays)}*\n\nNow select *how many users* can redeem this code:`,
        { reply_markup: giftUsesKeyboard() }
      );
      return;
    }

    // ── Gift Code — max uses (final step) ──
    if (data.startsWith("gc_uses_")) {
      const raw = data.replace("gc_uses_", "");
      const maxUses = raw === "0" ? null : parseInt(raw, 10);

      if (!session.pendingGc?.code || session.pendingGc.durationDays === undefined) {
        await send(chatId, "❌ Session expired. Tap 🎁 Gift Codes to start again.", { reply_markup: adminKeyboard() });
        return;
      }

      const { code, durationDays } = session.pendingGc;
      session.pendingGc = undefined;

      const existing = await db
        .select()
        .from(giftCodesTable)
        .where(eq(giftCodesTable.code, code));

      if (existing.length > 0) {
        await send(chatId, `❌ Code \`${code}\` already exists. Tap 🎁 Gift Codes to create a new one.`, { reply_markup: adminKeyboard() });
        return;
      }

      await db.insert(giftCodesTable).values({ code, durationDays, planName: "premium", maxUses, usedCount: 0 });

      await send(
        chatId,
        `✅ *Gift Code Created!*\n\n` +
        `🎟️ Code: \`${code}\`\n` +
        `⏳ Duration: *${durationLabel(durationDays)}*\n` +
        `👥 Max Uses: *${usesLabel(maxUses)}*\n\n` +
        `Share this with users — they tap 🎁 Gift Code in the bot and enter it.`,
        { reply_markup: giftTypeKeyboard() }
      );
      return;
    }

    // ── 📢 Broadcast ──
    if (data === "admin_broadcast") {
      session.step = "waiting_broadcast";
      await send(chatId, "📢 *Broadcast*\n\nType the message to send to ALL users in the DMs bot:\n_(Supports Markdown: *bold*, _italic_, `code`)_", {
        reply_markup: backKeyboard(),
      });
      return;
    }

    // ── 🔧 Maintenance Mode ──
    if (data === "admin_maintenance") {
      sharedState.maintenanceMode = !sharedState.maintenanceMode;
      const status = sharedState.maintenanceMode;

      await send(
        chatId,
        status
          ? `🟡 *Maintenance Mode: ON*\n\nThe DMs bot is now in maintenance mode.\nAll users will see a maintenance message until you turn this off.`
          : `🟢 *Maintenance Mode: OFF*\n\nThe DMs bot is now live again. Users can use it normally.`,
        { reply_markup: adminKeyboard() }
      );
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

    // ── Custom gift code input ──
    if (session.step === "waiting_custom_code") {
      const code = text.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (code.length < 3) {
        await bot.sendMessage(chatId, "❌ Code must be at least 3 characters. Try again:", { parse_mode: "Markdown" });
        return;
      }
      session.step = "idle";
      session.pendingGc = { code };
      await bot.sendMessage(
        chatId,
        `✅ Code set: \`${code}\`\n\nNow select the *duration*:`,
        { parse_mode: "Markdown", reply_markup: giftDurationKeyboard() }
      );
      return;
    }

    // ── Ban input ──
    if (session.step === "waiting_ban_id") {
      const targetId = parseInt(text.trim(), 10);
      if (isNaN(targetId)) {
        await bot.sendMessage(chatId, "❌ Invalid Chat ID. Send a numeric chat ID only.", { parse_mode: "Markdown" });
        return;
      }

      const now = new Date();
      const existing = await db.select().from(botUsersTable).where(eq(botUsersTable.chatId, targetId));

      if (existing.length > 0) {
        await db.update(botUsersTable).set({ banned: true, bannedAt: now }).where(eq(botUsersTable.chatId, targetId));
      } else {
        await db.insert(botUsersTable).values({ chatId: targetId, banned: true, bannedAt: now });
      }

      bot.sendMessage(
        targetId,
        "🚫 You have been *banned* from using this bot.\n\nContact @SHUBHxSELLER if you believe this is an error.",
        { parse_mode: "Markdown" }
      ).catch(() => {});

      session.step = "idle";
      await bot.sendMessage(chatId, `✅ User \`${targetId}\` has been banned.`, {
        parse_mode: "Markdown",
        reply_markup: adminKeyboard(),
      });
      return;
    }

    // ── Broadcast ──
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
