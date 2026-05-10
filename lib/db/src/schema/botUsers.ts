import { pgTable, bigint, text, boolean, timestamp } from "drizzle-orm/pg-core";

export const botUsersTable = pgTable("bot_users", {
  chatId: bigint("chat_id", { mode: "number" }).primaryKey(),
  username: text("username"),
  firstName: text("first_name"),
  phone: text("phone"),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  banned: boolean("banned").notNull().default(false),
  bannedAt: timestamp("banned_at", { withTimezone: true }),
});

export type BotUser = typeof botUsersTable.$inferSelect;
