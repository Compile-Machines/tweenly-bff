import { Router } from "express";
import { getActivity, requirePowerKey } from "../controllers/power/getRequests.controller.js";

const router = Router();

router.get("/activity", requirePowerKey, getActivity);

export default router;
