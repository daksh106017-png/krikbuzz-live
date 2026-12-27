import express from "express";
import { generateAiInsight } from "../controllers/aiInsightController.js";
import { createRateLimiter } from "../middleware/rateLimitMiddleware.js";

const router = express.Router();

const aiInsightLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: "Too many AI insight requests. Please wait before trying again."
});

router.post("/:id/ai-insights", aiInsightLimiter, (req, res, next) => {
  if (req.params.id !== "demo") {
    return res.status(404).json({ message: "Match not found." });
  }
  return generateAiInsight(req, res, next);
});

export default router;
