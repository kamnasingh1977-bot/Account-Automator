import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { eq } from "drizzle-orm";
import { db, telegramSessionsTable } from "@workspace/db";
import { logger } from "./logger";

const API_ID = parseInt(process.env.TELEGRAM_API_ID ?? "0", 10);
const API_HASH = process.env.TELEGRAM_API_HASH ?? "";

interface SessionState {
  client: TelegramClient | null;
  session: string;
  loggedIn: boolean;
  username: string | null;
  firstName: string | null;
  phone: string | null;
  phoneCodeHash: string | null;
  pendingPhone: string | null;
  pendingTwoFa: boolean;
}

export interface BlastState {
  running: boolean;
  total: number;
  sent: number;
  failed: number;
  currentUser: string | null;
  channelLink: string | null;
  message: string | null;
  members: JoinRequestMember[];
  currentIndex: number;
}

const state: SessionState = {
  client: null,
  session: "",
  loggedIn: false,
  username: null,
  firstName: null,
  phone: null,
  phoneCodeHash: null,
  pendingPhone: null,
  pendingTwoFa: false,
};

export const blastState: BlastState = {
  running: false,
  total: 0,
  sent: 0,
  failed: 0,
  currentUser: null,
  channelLink: null,
  message: null,
  members: [],
  currentIndex: 0,
};

// ─── Session persistence ───────────────────────────────────────────────────

export async function initSession(): Promise<void> {
  try {
    const rows = await db.select().from(telegramSessionsTable);
    const saved = rows[0];
    if (!saved) {
      logger.info("No saved Telegram session found — user must log in");
      return;
    }

    state.session = saved.session;
    state.phone = saved.phone;
    state.username = saved.username ?? null;
    state.firstName = saved.firstName ?? null;

    // Try to restore connection with saved session
    const stringSession = new StringSession(saved.session);
    const client = new TelegramClient(stringSession, API_ID, API_HASH, {
      connectionRetries: 5,
    });

    try {
      await client.connect();
      // Verify the session is still valid
      const me = await client.getMe();
      const user = me as { username?: string; firstName?: string; phone?: string };

      state.client = client;
      state.loggedIn = true;
      state.username = user.username ?? saved.username ?? null;
      state.firstName = user.firstName ?? saved.firstName ?? null;
      state.phone = user.phone ?? saved.phone;

      logger.info({ username: state.username }, "Session restored from DB — user is logged in");
    } catch (err) {
      logger.warn({ err }, "Saved session is expired or invalid — user must log in again");
      // Clear the stale session from DB
      await db.delete(telegramSessionsTable).where(eq(telegramSessionsTable.phone, saved.phone));
      state.session = "";
      state.phone = null;
      state.username = null;
      state.firstName = null;
      try { await client.disconnect(); } catch { /* ignore */ }
    }
  } catch (err) {
    logger.error({ err }, "Failed to load session from DB");
  }
}

async function saveSessionToDB(): Promise<void> {
  if (!state.phone || !state.session) return;
  try {
    await db
      .insert(telegramSessionsTable)
      .values({
        phone: state.phone,
        session: state.session,
        username: state.username ?? null,
        firstName: state.firstName ?? null,
      })
      .onConflictDoUpdate({
        target: telegramSessionsTable.phone,
        set: {
          session: state.session,
          username: state.username ?? null,
          firstName: state.firstName ?? null,
          savedAt: new Date(),
        },
      });
    logger.info({ phone: state.phone }, "Session saved to DB");
  } catch (err) {
    logger.error({ err }, "Failed to save session to DB");
  }
}

async function clearSessionFromDB(): Promise<void> {
  if (!state.phone) return;
  try {
    await db.delete(telegramSessionsTable).where(eq(telegramSessionsTable.phone, state.phone));
    logger.info("Session cleared from DB");
  } catch (err) {
    logger.error({ err }, "Failed to clear session from DB");
  }
}

// ──────────────────────────────────────────────────────────────────────────────

async function getClient(): Promise<TelegramClient> {
  if (!state.client) {
    const stringSession = new StringSession(state.session);
    const client = new TelegramClient(stringSession, API_ID, API_HASH, {
      connectionRetries: 5,
    });
    await client.connect();
    state.client = client;
  } else if (!state.client.connected) {
    // Reconnect if client dropped
    try {
      await state.client.connect();
    } catch {
      // If reconnect fails, create a fresh client
      state.client = null;
      return getClient();
    }
  }
  return state.client;
}

export async function sendCode(phone: string): Promise<string> {
  // Reset any stale 2FA state
  state.pendingTwoFa = false;

  // Force fresh client to avoid stale session issues
  if (state.client) {
    try { await state.client.disconnect(); } catch { /* ignore */ }
    state.client = null;
  }

  const client = await getClient();

  let result: { phoneCodeHash: string };
  try {
    result = await client.sendCode({ apiId: API_ID, apiHash: API_HASH }, phone);
  } catch (err: unknown) {
    const e = err as { message?: string };
    logger.error({ err, phone }, "sendCode failed");
    throw new Error(e.message ?? "Failed to send code");
  }

  state.pendingPhone = phone;
  state.phoneCodeHash = result.phoneCodeHash;
  logger.info({ phone }, "OTP code sent");
  return result.phoneCodeHash;
}

export async function verifyCode(
  phone: string,
  phoneCodeHash: string,
  code: string,
  password?: string
): Promise<{ success: boolean; username: string | null; firstName: string | null }> {
  const client = await getClient();

  // ── Stage 2: complete 2FA (called after 2FA_REQUIRED was returned) ──
  if (state.pendingTwoFa) {
    if (!password) {
      throw new Error("2FA_REQUIRED");
    }
    try {
      await client.signInWithPassword(
        { apiId: API_ID, apiHash: API_HASH },
        {
          password: () => Promise.resolve(password),
          onError: (err: Error) => {
            logger.error({ err }, "signInWithPassword error");
            return false;
          },
        }
      );
    } catch (err: unknown) {
      const e = err as { message?: string };
      logger.error({ err }, "2FA password incorrect");
      throw new Error(e.message ?? "Incorrect 2FA password");
    }

    state.pendingTwoFa = false;
    return await finalizeLogin(client, phone);
  }

  // ── Stage 1: verify OTP ──
  try {
    await client.signIn(
      { apiId: API_ID, apiHash: API_HASH },
      {
        phoneNumber: phone,
        phoneCodeHash,
        phoneCode: () => Promise.resolve(code),
        onError: (err: Error) => {
          logger.error({ err }, "signIn error");
          return false;
        },
      }
    );
  } catch (err: unknown) {
    const e = err as { message?: string };

    if (e?.message?.includes("SESSION_PASSWORD_NEEDED")) {
      if (password) {
        // User already provided password — complete 2FA immediately
        try {
          await client.signInWithPassword(
            { apiId: API_ID, apiHash: API_HASH },
            {
              password: () => Promise.resolve(password),
              onError: (err2: Error) => {
                logger.error({ err: err2 }, "signInWithPassword error");
                return false;
              },
            }
          );
        } catch (err2: unknown) {
          const e2 = err2 as { message?: string };
          throw new Error(e2.message ?? "Incorrect 2FA password");
        }
        return await finalizeLogin(client, phone);
      } else {
        // Signal frontend to ask for 2FA password
        state.pendingTwoFa = true;
        throw new Error("2FA_REQUIRED");
      }
    }

    // Wrong OTP or other error
    if (e?.message?.includes("PHONE_CODE_INVALID")) {
      throw new Error("The OTP code is incorrect. Please check and try again.");
    }
    if (e?.message?.includes("PHONE_CODE_EXPIRED")) {
      throw new Error("The OTP code has expired. Please request a new one.");
    }

    throw new Error(e.message ?? "Failed to verify code");
  }

  return await finalizeLogin(client, phone);
}

async function finalizeLogin(
  client: TelegramClient,
  phone: string
): Promise<{ success: boolean; username: string | null; firstName: string | null }> {
  const me = await client.getMe();
  const user = me as { username?: string; firstName?: string; phone?: string };

  state.session = (client.session as StringSession).save();
  state.loggedIn = true;
  state.username = user.username ?? null;
  state.firstName = user.firstName ?? null;
  state.phone = user.phone ?? phone;
  state.pendingTwoFa = false;

  // Persist session so it survives server restarts
  await saveSessionToDB();

  logger.info({ username: state.username }, "User logged in");
  return { success: true, username: state.username, firstName: state.firstName };
}

export function getAuthStatus() {
  return {
    loggedIn: state.loggedIn,
    username: state.username,
    firstName: state.firstName,
    phone: state.phone,
    pendingTwoFa: state.pendingTwoFa,
  };
}

export async function logout(): Promise<void> {
  // Clear saved session from DB first (before we lose the phone reference)
  await clearSessionFromDB();

  if (state.client) {
    try {
      await state.client.invoke(
        new (await import("telegram/tl/functions/auth/index.js")).LogOut()
      );
    } catch {
      // ignore logout errors
    }
    try { await state.client.disconnect(); } catch { /* ignore */ }
    state.client = null;
  }
  state.loggedIn = false;
  state.session = "";
  state.username = null;
  state.firstName = null;
  state.phone = null;
  state.pendingTwoFa = false;
  logger.info("User logged out");
}

export interface JoinRequestMember {
  userId: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
}

export async function getJoinRequests(channelLink: string): Promise<JoinRequestMember[]> {
  if (!state.loggedIn || !state.client) {
    throw new Error("NOT_LOGGED_IN");
  }
  const client = state.client;

  const { Api } = await import("telegram");
  const { computeCheck } = await import("telegram/Password.js");

  let entity: unknown;
  try {
    entity = await client.getEntity(channelLink);
  } catch (err) {
    logger.error({ err, channelLink }, "Failed to get channel entity");
    throw new Error("CHANNEL_NOT_FOUND");
  }

  const results: JoinRequestMember[] = [];
  try {
    const result = await client.invoke(
      new Api.channels.GetJoinRequests({
        channel: entity as ConstructorParameters<typeof Api.channels.GetJoinRequests>[0]["channel"],
        limit: 200,
        offset: 0,
      })
    );

    const joinResult = result as {
      users?: Array<{ id?: { toString(): string }; username?: string; firstName?: string; lastName?: string }>;
    };

    for (const user of joinResult.users ?? []) {
      results.push({
        userId: user.id?.toString() ?? "",
        username: user.username ?? null,
        firstName: user.firstName ?? null,
        lastName: user.lastName ?? null,
      });
    }
  } catch (err) {
    logger.error({ err }, "Failed to get join requests");
    throw err;
  }

  void computeCheck;
  return results;
}

async function runBlastFrom(
  startIndex: number,
  delayMs: number,
  onComplete?: (sent: number, failed: number) => void
): Promise<void> {
  if (!state.loggedIn || !state.client) throw new Error("NOT_LOGGED_IN");
  const client = state.client;
  const { Api } = await import("telegram");
  const { message, members } = blastState;

  for (let i = startIndex; i < members.length; i++) {
    if (!blastState.running) {
      blastState.currentIndex = i;
      logger.info({ at: i }, "Blast paused");
      return;
    }

    blastState.currentIndex = i;
    const member = members[i];
    blastState.currentUser = member.username ?? member.firstName ?? member.userId;

    try {
      await client.invoke(
        new Api.messages.SendMessage({
          peer: BigInt(member.userId),
          message: message ?? "",
          randomId: BigInt(Math.floor(Math.random() * Number.MAX_SAFE_INTEGER)),
        })
      );
      blastState.sent++;
      logger.info({ userId: member.userId }, "Message sent");
    } catch (err) {
      blastState.failed++;
      logger.warn({ err, userId: member.userId }, "Failed to send message");
    }

    await new Promise((r) => setTimeout(r, delayMs));
  }

  blastState.running = false;
  blastState.currentUser = null;
  logger.info({ sent: blastState.sent, failed: blastState.failed }, "Blast complete");
  if (onComplete) onComplete(blastState.sent, blastState.failed);
}

export async function startBlast(
  channelLink: string,
  message: string,
  members: JoinRequestMember[],
  delayMs = 1500,
  onComplete?: (sent: number, failed: number) => void
): Promise<void> {
  if (!state.loggedIn || !state.client) throw new Error("NOT_LOGGED_IN");
  if (blastState.running) throw new Error("BLAST_ALREADY_RUNNING");

  blastState.running = true;
  blastState.total = members.length;
  blastState.sent = 0;
  blastState.failed = 0;
  blastState.currentUser = null;
  blastState.currentIndex = 0;
  blastState.channelLink = channelLink;
  blastState.message = message;
  blastState.members = members;

  logger.info({ total: members.length, channelLink }, "Blast started");

  runBlastFrom(0, delayMs, onComplete).catch((err) => {
    logger.error({ err }, "Blast run error");
    blastState.running = false;
  });
}

export async function resumeBlast(
  delayMs = 1500,
  onComplete?: (sent: number, failed: number) => void
): Promise<void> {
  if (!state.loggedIn || !state.client) throw new Error("NOT_LOGGED_IN");
  if (blastState.running) throw new Error("BLAST_ALREADY_RUNNING");
  if (blastState.members.length === 0) throw new Error("NO_BLAST_TO_RESUME");

  blastState.running = true;
  logger.info({ from: blastState.currentIndex }, "Blast resumed");

  runBlastFrom(blastState.currentIndex, delayMs, onComplete).catch((err) => {
    logger.error({ err }, "Blast resume error");
    blastState.running = false;
  });
}

export function stopBlast(): void {
  blastState.running = false;
  logger.info({ at: blastState.currentIndex }, "Blast stop requested");
}
