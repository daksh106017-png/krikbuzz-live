

import express from "express";

import {
  submitPrediction,
  getLeaderboard,
  getMyPrediction
} from "../controllers/predictionController.js";

import { authenticateToken } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/:id/predictions", authenticateToken, submitPrediction);
router.get("/:id/predictions/me", authenticateToken, getMyPrediction);
router.get("/:id/leaderboard", getLeaderboard);

export default router;
