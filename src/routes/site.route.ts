import { Router } from "express";
import { getSite } from "../controllers/site/getRequests.controller.js";

const router = Router();

router.get("/", getSite);

export default router;
