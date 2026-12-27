import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import db from "../config/database.js";

function createToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

// USER SIGNUP: create the account immediately; email verification is only used for password recovery.
export async function signup(req, res) {
  try {
    const username = req.body?.name ?? req.body?.username;
    const { email, password } = req.body || {};
    if (typeof username !== "string" || typeof email !== "string" || typeof password !== "string" || !username.trim() || !email.trim() || !password) {
      return res.status(400).json({ error: "Username, email and password are required" });
    }
    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanUsername.length < 3 || cleanUsername.length > 30) {
      return res.status(400).json({ error: "Username must be between 3 and 30 characters" });
    }
    if (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: "Enter a valid email address" });
    }
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ error: "Password must contain 8–72 characters/UTF-8 bytes" });
    }
    if (db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail)) {
      return res.status(409).json({ error: "This email address is already registered" });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const result = db.prepare(
      "INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, 'fan')"
    ).run(cleanUsername, cleanEmail, passwordHash);
    const user = {
      id: Number(result.lastInsertRowid),
      username: cleanUsername,
      name: cleanUsername,
      email: cleanEmail,
      role: "fan"
    };
    return res.status(201).json({
      message: "Account created successfully. Welcome to Krikbuzz Live!",
      token: createToken(user),
      user
    });
  } catch (error) {
    if (error?.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "This email address is already registered" });
    }
    console.error("Signup error:", error);
    return res.status(500).json({ error: "Unable to create your account right now" });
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
