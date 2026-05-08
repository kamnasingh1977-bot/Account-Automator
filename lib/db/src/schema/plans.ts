import { pgTable, text, bigint, timestamp } from "drizzle-orm/pg-core";

export const userPlansTable = pgTable("user_plans", {
  chatId: bigint("chat_id", { mode: "number" }).primaryKey(),
  plan: text("plan").notNull().default("free"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  activatedAt: timestamp("activated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type UserPlan = typeof userPlansTable.$inferSelect;
