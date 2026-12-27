
import { createHash, randomBytes, randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import db from "../config/database.js";

function createToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      role: user.role
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

// USER SIGNUP: accept Gmail addresses only and send a one-time verification code.
export async function signup(req, res) {
  try {
    const username = req.body?.name ?? req.body?.username;
    const { email, password } = req.body || {};
    if (typeof username !== "string" || typeof email !== "string" || typeof password !== "string" || !username.trim() || !email.trim() || !password) {
      return res.status(400).json({ error: "Username, Gmail address and password are required" });
    }
    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanUsername.length < 3 || cleanUsername.length > 30) {
      return res.status(400).json({ error: "Username must be between 3 and 30 characters" });
    }
    if (!/^[a-z0-9](?:[a-z0-9._+-]{0,62})@gmail\.com$/.test(cleanEmail)) {
      return res.status(400).json({ error: "Use a valid Gmail address ending in @gmail.com" });
    }
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ error: "Password must contain 8–72 characters/UTF-8 bytes" });
    }
    if (db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail)) {
      return res.status(409).json({ error: "This Gmail address is already registered" });
    }
    const { RESEND_API_KEY, EMAIL_FROM } = process.env;
    if (!RESEND_API_KEY || !EMAIL_FROM) {
      return res.status(503).json({ error: "Email verification is not configured yet. Please try again later." });
    }
    const otp = String(randomInt(100000, 1000000));
    const otpHash = createHash("sha256").update(otp).digest("hex");
    const passwordHash = await bcrypt.hash(password, 12);
    db.prepare("DELETE FROM pending_signups WHERE email = ? OR expires_at <= CURRENT_TIMESTAMP").run(cleanEmail);
    db.prepare("INSERT INTO pending_signups (username, email, password_hash, otp_hash, expires_at) VALUES (?, ?, ?, ?, datetime('now', '+10 minutes'))")
      .run(cleanUsername, cleanEmail, passwordHash, otpHash);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: EMAIL_FROM, to: [cleanEmail], subject: "Verify your Krikbuzz Live email",
        html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#111"><h2>Verify your Gmail address</h2><p>Your Krikbuzz Live verification code is:</p><p style="font-size:30px;font-weight:bold;letter-spacing:8px">${otp}</p><p>This code expires in 10 minutes and can be used only once. If you did not request this, ignore this email.</p></div>`
      })
    });
    if (!response.ok) {
      db.prepare("DELETE FROM pending_signups WHERE email = ?").run(cleanEmail);
      throw new Error(`Email provider returned ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
    return res.status(202).json({ message: "A 6-digit verification code has been sent to your Gmail address.", verificationRequired: true });
  } catch (error) {
    console.error("Signup verification email error:", error);
    return res.status(503).json({ error: "We could not send a verification email. Please check your Gmail address and try again." });
  }
}

export async function verifySignupEmail(req, res) {
  try {
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const otp = typeof req.body?.otp === "string" ? req.body.otp.trim() : "";
    if (!/^[a-z0-9](?:[a-z0-9._+-]{0,62})@gmail\.com$/.test(email) || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: "Enter your Gmail address and the 6-digit verification code" });
    }
    const pending = db.prepare("SELECT * FROM pending_signups WHERE email = ? AND expires_at > CURRENT_TIMESTAMP").get(email);
    if (!pending) return res.status(400).json({ error: "Verification code expired or not found. Please sign up again." });
    if (pending.attempts >= 5) {
      db.prepare("DELETE FROM pending_signups WHERE email = ?").run(email);
      return res.status(429).json({ error: "Too many incorrect codes. Please sign up again." });
    }
    const suppliedHash = createHash("sha256").update(otp).digest("hex");
    if (suppliedHash !== pending.otp_hash) {
      db.prepare("UPDATE pending_signups SET attempts = attempts + 1 WHERE email = ?").run(email);
      return res.status(400).json({ error: "Incorrect verification code. Please try again." });
    }
    if (db.prepare("SELECT id FROM users WHERE email = ?").get(email)) {
      db.prepare("DELETE FROM pending_signups WHERE email = ?").run(email);
      return res.status(409).json({ error: "This Gmail address is already registered" });
    }
    const result = db.transaction(() => {
      const created = db.prepare("INSERT INTO users (username, email, password_hash, role, email_verified) VALUES (?, ?, ?, 'fan', 1)")
        .run(pending.username, pending.email, pending.password_hash);
      db.prepare("DELETE FROM pending_signups WHERE email = ?").run(email);
      return created;
    })();
    const user = { id: Number(result.lastInsertRowid), username: pending.username, name: pending.username, email, role: "fan" };
    return res.status(201).json({ message: "Gmail verified. Your account has been created.", token: createToken(user), user });
  } catch (error) {
    console.error("Signup email verification error:", error);
    return res.status(500).json({ error: "Unable to verify your email right now" });
  }
}

// USER LOGIN
export async function login(req, res) {
  try {
    const { email, password } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        error: "Email and password are required"
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    const user = db.prepare(
      "SELECT * FROM users WHERE email = ?"
    ).get(cleanEmail);

    if (!user) {
      return res.status(401).json({
        error: "Invalid email or password"
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        error: "Invalid email or password"
      });
    }

    const safeUser = {
      id: user.id,
      username: user.username,
      name: user.username,
      email: user.email,
      role: user.role
    };

    const token = createToken(safeUser);

    return res.json({
      message: "Login successful",
      token,
      user: safeUser
    });

  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      error: "Unable to login"
    });
  }
}


export async function requestPasswordReset(req, res) {
  const cleanEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: "Enter a valid email address" });
  }
  const { RESEND_API_KEY, EMAIL_FROM } = process.env;
  const frontendUrl = process.env.FRONTEND_URL || "https://krikbuzz-live-daksh106017-8672.vercel.app";
  if (!RESEND_API_KEY || !EMAIL_FROM) {
    return res.status(503).json({ error: "Password reset email is not configured yet. Please try again later." });
  }
  try {
    const user = db.prepare("SELECT id, username, email FROM users WHERE email = ?").get(cleanEmail);
    if (user) {
      const rawToken = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(rawToken).digest("hex");
      const resetLink = `${frontendUrl.replace(/\/+$/, "")}/?resetToken=${rawToken}`;
      const safeUsername = user.username.replace(/[&<>"']/g, "");
      db.transaction(() => {
        db.prepare("DELETE FROM password_reset_tokens WHERE user_id = ? OR expires_at <= CURRENT_TIMESTAMP").run(user.id);
        db.prepare("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+30 minutes'))").run(user.id, tokenHash);
      })();
      const emailResponse = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: EMAIL_FROM, to: [user.email], subject: "Reset your Krikbuzz Live password",
          html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#111"><h2>Reset your Krikbuzz Live password</h2><p>Hello ${safeUsername},</p><p>We received a request to create a new password for your account.</p><p><a href="${resetLink}" style="display:inline-block;padding:12px 20px;background:#20d78a;color:#00140b;text-decoration:none;border-radius:8px;font-weight:bold">Create a new password</a></p><p>This link expires in 30 minutes and can be used only once. If you did not request this, you can ignore this email.</p></div>`
        })
      });
      if (!emailResponse.ok) {
        db.prepare("DELETE FROM password_reset_tokens WHERE token_hash = ?").run(tokenHash);
        throw new Error(`Email provider returned ${emailResponse.status}: ${(await emailResponse.text()).slice(0, 300)}`);
      }
    }
    return res.json({ message: "If an account exists for that email, a password reset link has been sent." });
  } catch (error) {
    console.error("Password reset request error:", error);
    return res.status(503).json({ error: "We could not send a password reset email right now. Please try again later." });
  }
}

export async function resetPassword(req, res) {
  const { token, password } = req.body || {};
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return res.status(400).json({ error: "This password reset link is invalid or expired." });
  }
  if (typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ error: "Password must contain 8–72 UTF-8 bytes." });
  }
  try {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const resetRecord = db.prepare("SELECT id, user_id FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP").get(tokenHash);
    if (!resetRecord) {
      return res.status(400).json({ error: "This password reset link is invalid or expired. Request a new one." });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    db.transaction(() => {
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, resetRecord.user_id);
      db.prepare("UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?").run(resetRecord.id);
      db.prepare("DELETE FROM password_reset_tokens WHERE user_id = ? AND id != ?").run(resetRecord.user_id, resetRecord.id);
    })();
    return res.json({ message: "Your password has been changed. You can now log in." });
  } catch (error) {
    console.error("Password reset completion error:", error);
    return res.status(500).json({ error: "Could not update your password. Please try again." });
  }
}
