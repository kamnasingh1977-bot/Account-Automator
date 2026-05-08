import { TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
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

async function getClient(): Promise<TelegramClient> {
  if (!state.client) {
    const stringSession = new StringSession(state.session);
    const client = new TelegramClient(stringSession, API_ID, API_HASH, {
      connectionRetries: 3,
    });
    await client.connect();
    state.client = client;
  }
  return state.client;
}

export async function sendCode(phone: string): Promise<string> {
  const client = await getClient();
  const result = await client.sendCode(
    { apiId: API_ID, apiHash: API_HASH },
    phone
  );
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

  try {
    await client.signIn(
      { apiId: API_ID, apiHash: API_HASH },
      {
        phoneNumber: phone,
        phoneCodeHash,
        phoneCode: () => Promise.resolve(code),
        password: password ? () => Promise.resolve(password) : undefined,
        onError: (err: Error) => {
          logger.error({ err }, "Sign-in error");
          return false;
        },
      }
    );
  } catch (err: unknown) {
    const e = err as { message?: string };
    if (e?.message?.includes("SESSION_PASSWORD_NEEDED") && !password) {
      throw new Error("2FA_REQUIRED");
    }
    throw err;
  }

  const me = await client.getMe();
  const user = me as { username?: string; firstName?: string; phone?: string };

  state.session = (client.session as StringSession).save();
  state.loggedIn = true;
  state.username = user.username ?? null;
  state.firstName = user.firstName ?? null;
  state.phone = user.phone ?? phone;

  logger.info({ username: state.username }, "User logged in");
  return {
    success: true,
    username: state.username,
    firstName: state.firstName,
  };
}

export function getAuthStatus() {
  return {
    loggedIn: state.loggedIn,
    username: state.username,
    firstName: state.firstName,
    phone: state.phone,
  };
}

export async function logout(): Promise<void> {
  if (state.client) {
    try {
      await state.client.invoke(
        new (await import("telegram/tl/functions/auth/index.js")).LogOut()
      );
    } catch {
      // ignore logout errors
    }
    await state.client.disconnect();
    state.client = null;
  }
  state.loggedIn = false;
  state.session = "";
  state.username = null;
  state.firstName = null;
  state.phone = null;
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
      // stopped externally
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
