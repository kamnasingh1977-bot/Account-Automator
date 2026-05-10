import { pgTable, serial, bigint, text, timestamp } from "drizzle-orm/pg-core";

export const paymentRequestsTable = pgTable("payment_requests", {
  id: serial("id").primaryKey(),
  chatId: bigint("chat_id", { mode: "number" }).notNull(),
  username: text("username"),
  firstName: text("first_name"),
  planId: text("plan_id").notNull(),
  planName: text("plan_name").notNull(),
  amount: text("amount").notNull(),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
});

export type PaymentRequest = typeof paymentRequestsTable.$inferSelect;
