import { Router } from "express";
import { createKey, deleteKey, listKeys } from "../controllers/keys/keys.controller.js";
import { identify } from "../middlewares/identity.middleware.js";

const router = Router();
router.use(identify);

router.get("/", listKeys);
router.post("/", createKey);
router.delete("/:id", deleteKey);

export default router;
