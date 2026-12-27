import express from "express";
import { signup, verifySignupEmail, login, requestPasswordReset, resetPassword } from "../controllers/authController.js";
import { authenticateToken } from "../middleware/authMiddleware.js";
import { createRateLimiter } from "../middleware/rateLimitMiddleware.js";
import { issueWebSocketTicket } from "../utils/wsTickets.js";

const router = express.Router();

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Too many login attempts. Please wait 15 minutes before trying again."
});

const signupVerificationLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, message: "Too many verification attempts. Please wait 15 minutes." });\nconst passwordResetRequestLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 5, message: "Too many password reset requests. Please wait 15 minutes." });
const passwordResetLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, message: "Too many password reset attempts. Please try again later." });
const wsTicketLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many live connection requests. Please try again later."
});

const signupLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "Too many signup attempts. Please wait 15 minutes before trying again."
});

router.post("/signup", signupLimiter, signup);\nrouter.post("/verify-signup", signupVerificationLimiter, verifySignupEmail);
router.post("/login", loginLimiter, login);
router.post("/forgot-password", passwordResetRequestLimiter, requestPasswordReset);
router.post("/reset-password", passwordResetLimiter, resetPassword);

router.post("/ws-ticket", authenticateToken, wsTicketLimiter, (req, res) => {
  const ticket = issueWebSocketTicket(req.user);
  res.set("Cache-Control", "no-store");
  res.status(201).json({ ticket, expiresIn: 30 });
});

router.get("/me", authenticateToken, (req, res) => {
  res.json({
    message: "You are authenticated",
    user: req.user
  });
});

export default router;
