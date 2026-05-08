import { Router, type IRouter } from "express";
import {
  GetJoinRequestsQueryParams,
  GetJoinRequestsResponse,
  StartBlastBody,
  StartBlastResponse,
  GetBlastStatusResponse,
  GetCampaignHistoryResponse,
} from "@workspace/api-zod";
import { db, campaignsTable } from "@workspace/db";
import { desc } from "drizzle-orm";
import {
  getJoinRequests,
  startBlast,
  blastState,
} from "../lib/telegram-service";

const router: IRouter = Router();

router.get("/campaign/join-requests", async (req, res): Promise<void> => {
  const parsed = GetJoinRequestsQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const requests = await getJoinRequests(parsed.data.channelLink);
    res.json(
      GetJoinRequestsResponse.parse({
        requests,
        total: requests.length,
      })
    );
  } catch (err: unknown) {
    const e = err as { message?: string };
    req.log.error({ err }, "get join requests failed");
    if (e.message === "NOT_LOGGED_IN") {
      res.status(400).json({ error: "Not logged in" });
    } else if (e.message === "CHANNEL_NOT_FOUND") {
      res.status(400).json({ error: "Channel not found" });
    } else {
      res.status(400).json({ error: e.message ?? "Failed to fetch join requests" });
    }
  }
});

router.post("/campaign/blast", async (req, res): Promise<void> => {
  const parsed = StartBlastBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  if (blastState.running) {
    res.status(400).json({ error: "A blast is already running" });
    return;
  }

  try {
    const members = await getJoinRequests(parsed.data.channelLink);
    if (members.length === 0) {
      res.status(400).json({ error: "No join requests found" });
      return;
    }

    const delayMs = parsed.data.delayMs ?? 1500;

    await startBlast(
      parsed.data.channelLink,
      parsed.data.message,
      members,
      delayMs,
      async (sent, failed) => {
        try {
          await db.insert(campaignsTable).values({
            channelLink: parsed.data.channelLink,
            message: parsed.data.message,
            totalSent: sent,
            totalFailed: failed,
          });
        } catch (dbErr) {
          req.log.error({ dbErr }, "Failed to save campaign to DB");
        }
      }
    );

    res.json(StartBlastResponse.parse({ started: true, total: members.length }));
  } catch (err: unknown) {
    const e = err as { message?: string };
    req.log.error({ err }, "blast failed");
    res.status(400).json({ error: e.message ?? "Failed to start blast" });
  }
});

router.get("/campaign/blast/status", (_req, res): void => {
  res.json(
    GetBlastStatusResponse.parse({
      running: blastState.running,
      total: blastState.total,
      sent: blastState.sent,
      failed: blastState.failed,
      currentUser: blastState.currentUser,
    })
  );
});

router.get("/campaign/history", async (_req, res): Promise<void> => {
  const campaigns = await db
    .select()
    .from(campaignsTable)
    .orderBy(desc(campaignsTable.createdAt))
    .limit(50);

  res.json(
    GetCampaignHistoryResponse.parse(
      campaigns.map((c) => ({
        ...c,
        createdAt: c.createdAt.toISOString(),
      }))
    )
  );
});

export default router;
