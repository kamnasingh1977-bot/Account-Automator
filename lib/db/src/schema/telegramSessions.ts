import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";

export const telegramSessionsTable = pgTable("telegram_sessions", {
  id: serial("id").primaryKey(),
  phone: text("phone").notNull().unique(),
  session: text("session").notNull(),
  username: text("username"),
  firstName: text("first_name"),
  savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
});

export type TelegramSession = typeof telegramSessionsTable.$inferSelect;
