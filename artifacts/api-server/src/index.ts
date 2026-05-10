import app from "./app";
import { logger } from "./lib/logger";
import { startBot } from "./lib/bot";
import { startAdminBot } from "./lib/admin-bot";
import { initSession } from "./lib/telegram-service";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, async (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Restore saved Telegram session from DB (if any)
  try {
    await initSession();
  } catch (sessionErr) {
    logger.error({ err: sessionErr }, "Session init failed — continuing without saved session");
  }

  try {
    startBot();
  } catch (botErr) {
    logger.error({ err: botErr }, "Failed to start user bot");
  }

  try {
    startAdminBot();
  } catch (adminErr) {
    logger.error({ err: adminErr }, "Failed to start admin bot");
  }
});
