import { pgTable, serial, bigint, text, timestamp } from "drizzle-orm/pg-core";

export const giftCodeUsesTable = pgTable("gift_code_uses", {
  id: serial("id").primaryKey(),
  code: text("code").notNull(),
  chatId: bigint("chat_id", { mode: "number" }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }).notNull().defaultNow(),
});

export type GiftCodeUse = typeof giftCodeUsesTable.$inferSelect;
