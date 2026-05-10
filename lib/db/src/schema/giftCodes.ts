import { pgTable, text, timestamp, integer } from "drizzle-orm/pg-core";

export const giftCodesTable = pgTable("gift_codes", {
  code: text("code").primaryKey(),
  durationDays: integer("duration_days"),
  planName: text("plan_name").notNull().default("premium"),
  maxUses: integer("max_uses"),
  usedCount: integer("used_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type GiftCode = typeof giftCodesTable.$inferSelect;
