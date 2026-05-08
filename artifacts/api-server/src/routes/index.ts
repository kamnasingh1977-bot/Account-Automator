import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import campaignRouter from "./campaign";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(campaignRouter);

export default router;
