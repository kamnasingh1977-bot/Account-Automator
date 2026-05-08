import { Router, type IRouter } from "express";
import {
  SendCodeBody,
  SendCodeResponse,
  VerifyCodeBody,
  VerifyCodeResponse,
  GetAuthStatusResponse,
  LogoutResponse,
} from "@workspace/api-zod";
import {
  sendCode,
  verifyCode,
  getAuthStatus,
  logout,
} from "../lib/telegram-service";

const router: IRouter = Router();

router.post("/auth/send-code", async (req, res): Promise<void> => {
  const parsed = SendCodeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const phoneCodeHash = await sendCode(parsed.data.phone);
    res.json(SendCodeResponse.parse({ phoneCodeHash, message: "OTP sent" }));
  } catch (err: unknown) {
    const e = err as { message?: string };
    req.log.error({ err }, "send-code failed");
    res.status(400).json({ error: e.message ?? "Failed to send code" });
  }
});

router.post("/auth/verify-code", async (req, res): Promise<void> => {
  const parsed = VerifyCodeBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const result = await verifyCode(
      parsed.data.phone,
      parsed.data.phoneCodeHash,
      parsed.data.code,
      parsed.data.password ?? undefined
    );
    res.json(VerifyCodeResponse.parse(result));
  } catch (err: unknown) {
    const e = err as { message?: string };
    req.log.error({ err }, "verify-code failed");
    if (e.message === "2FA_REQUIRED") {
      res.status(400).json({ error: "2FA_REQUIRED" });
    } else {
      res.status(400).json({ error: e.message ?? "Failed to verify code" });
    }
  }
});

router.get("/auth/status", async (_req, res): Promise<void> => {
  const status = getAuthStatus();
  res.json(GetAuthStatusResponse.parse(status));
});

router.post("/auth/logout", async (_req, res): Promise<void> => {
  await logout();
  res.json(LogoutResponse.parse({ success: true }));
});

export default router;
