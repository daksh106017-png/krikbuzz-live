
import express from "express";
import matchEvents from "../utils/matchEvents.js";

import {
  authenticateToken,
  requireRole
} from "../middleware/authMiddleware.js";

import {
  pauseSimulator,
  resumeSimulator,
  resetMatch,
  getMatchData
} from "../simulator/matchSimulator.js";

import {
  deleteChatMessage,
  clearChatHistory
} from "../controllers/chatController.js";

const router = express.Router();

// All admin routes require authentication and admin role.
router.use(authenticateToken, requireRole("admin"));

// Pause match
router.post("/match/pause", (req, res) => {
  const match = pauseSimulator();

  matchEvents.emit("update", {
    type: "match_control",
    action: "paused",
    match
  });

  res.json({ message: "Match paused successfully", match });
});

// Resume match
router.post("/match/resume", (req, res) => {
  const match = resumeSimulator();

  matchEvents.emit("update", {
    type: "match_control",
    action: "resumed",
    match
  });

  res.json({ message: "Match resumed successfully", match });
});

// Reset match
router.post("/match/reset", (req, res) => {
  const match = resetMatch();

  matchEvents.emit("update", {
    type: "match_reset",
    match
  });

  res.json({ message: "Match reset successfully", match });
});

// Get current match status
router.get("/match", (req, res) => {
  res.json({ match: getMatchData() });
});

// Delete an individual chat message
router.delete("/chat/:id", (req, res) => {
  const messageId = Number(req.params.id);

  if (!Number.isSafeInteger(messageId) || messageId <= 0) {
    return res.status(400).json({
      message: "Invalid message ID"
    });
  }

  const deleted = deleteChatMessage(messageId);

  if (!deleted) {
    return res.status(404).json({
      message: "Chat message not found"
    });
  }

  matchEvents.emit("update", {
    type: "chat_message_deleted",
    messageId
  });

  res.json({
    message: "Chat message deleted successfully",
    messageId
  });
});

// Clear all chat messages
router.delete("/chat", (req, res) => {
  const deletedCount = clearChatHistory();

  matchEvents.emit("update", {
    type: "chat_cleared"
  });

  res.json({
    message: "Chat history cleared successfully",
    deletedCount
  });
});

export default router;
