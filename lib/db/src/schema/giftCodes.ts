import { pgTable, text, bigint, timestamp, boolean, integer } from "drizzle-orm/pg-core";

export const giftCodesTable = pgTable("gift_codes", {
  code: text("code").primaryKey(),
  durationDays: integer("duration_days"),
  planName: text("plan_name").notNull().default("premium"),
  used: boolean("used").notNull().default(false),
  usedByChatId: bigint("used_by_chat_id", { mode: "number" }),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type GiftCode = typeof giftCodesTable.$inferSelect;
