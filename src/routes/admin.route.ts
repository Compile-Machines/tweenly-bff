import { Router } from "express";
import { getBlockedGuests, getControls, getMonitor, getOverview, getUsers, getVideos } from "../controllers/admin/getRequests.controller.js";
import { adminLogin } from "../controllers/admin/postRequests.controller.js";
import {
  addProDays,
  banUser,
  blockGuest,
  cancelVideo,
  endPro,
  savePlan,
  saveSwitches,
  setDailyLimit,
  unbanUser,
  unblockGuest,
} from "../controllers/admin/updateRequests.controller.js";
import { getVideo, requireWatchLink, watchVideo } from "../controllers/admin/watch.controller.js";
import { getProRequests } from "../controllers/billing/getRequests.controller.js";
import { decideProRequest } from "../controllers/billing/postRequests.controller.js";
import { getSettings, saveAlerts, saveLogin, savePrice, saveQr, testAlerts } from "../controllers/admin/settings.controller.js";
import { requireAdmin } from "../middlewares/admin.middleware.js";
import { requireSettings } from "../middlewares/settings.middleware.js";
import { validateJobId } from "../middlewares/validateJobOptions.middleware.js";

const router = Router();
router.use(requireSettings);
router.post("/login", adminLogin);
// For the video player: these check a link that only the admin gets
router.get("/videos/:job_id/before", validateJobId, requireWatchLink, watchVideo("before"));
router.get("/videos/:job_id/after", validateJobId, requireWatchLink, watchVideo("after"));

// Everything below is admin only.
router.use(requireAdmin);
router.get("/overview", getOverview);
router.get("/users", getUsers);
router.get("/videos", getVideos);
router.get("/videos/:job_id", validateJobId, getVideo);
router.get("/monitor", getMonitor);
router.get("/controls", getControls);
router.get("/guests/blocked", getBlockedGuests);
router.get("/pro-requests", getProRequests);
router.post("/pro-requests/:id/approve", decideProRequest("approve"));
router.post("/pro-requests/:id/reject", decideProRequest("reject"));

router.put("/controls", saveSwitches);
router.put("/controls/plans/:plan", savePlan);
router.get("/settings", getSettings);
router.put("/settings/login", saveLogin);
router.put("/settings/price", savePrice);
router.put("/settings/alerts", saveAlerts);
router.post("/settings/test-alerts", testAlerts);
router.put("/settings/qr/:method", saveQr);

router.put("/users/:id/ban", banUser);
router.delete("/users/:id/ban", unbanUser);
router.post("/users/:id/pro", addProDays);
router.delete("/users/:id/pro", endPro);
router.put("/users/:id/daily-limit", setDailyLimit);
router.put("/guests/:key/ban", blockGuest);
router.delete("/guests/:key/ban", unblockGuest);
router.post("/videos/:id/cancel", cancelVideo);

export default router;
