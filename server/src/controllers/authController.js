import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import {
  findAuthUser,
  findLegacyUser,
  importLegacyUser,
  createAuthUser,
  syncLocalAuthUser,
  getPasswordResetUser,
  createPasswordResetToken,
  deletePasswordResetToken,
  findValidPasswordResetToken,
  completePasswordReset
} from "../config/authStore.js";

function createToken(user) {
  return jwt.sign(
    { id: Number(user.id), username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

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
    if (await findAuthUser(cleanEmail)) {
      return res.status(409).json({ error: "This email address is already registered" });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await createAuthUser({
      username: cleanUsername,
      email: cleanEmail,
      password_hash: passwordHash,
      role: "fan"
    });
    const safeUser = { id: Number(user.id), username: user.username, name: user.username, email: user.email, role: user.role };
    return res.status(201).json({
      message: "Account created successfully. Welcome to Krikbuzz Live!",
      token: createToken(safeUser),
      user: safeUser
    });
  } catch (error) {
    if (error?.code === "23505" || error?.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "This email address is already registered" });
    }
    console.error("Signup error:", error);
    return res.status(500).json({ error: "Unable to create your account right now" });
  }
}

export async function login(req, res) {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }
    const cleanEmail = email.trim().toLowerCase();
    let user = await findAuthUser(cleanEmail);

    // If the old Render SQLite file still exists, import a matching legacy account
    // once, preserving its user id, password hash and admin/fan role.
    if (!user) {
      const legacyUser = findLegacyUser(cleanEmail);
      if (legacyUser && await bcrypt.compare(password, legacyUser.password_hash)) {
        user = await importLegacyUser(legacyUser);
      }
    }
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    await syncLocalAuthUser(user);
    const safeUser = {
      id: Number(user.id),
      username: user.username,
      name: user.username,
      email: user.email,
      role: user.role
    };
    return res.json({ message: "Login successful", token: createToken(safeUser), user: safeUser });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ error: "Unable to login" });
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
    const user = await getPasswordResetUser(cleanEmail);
    if (user) {
      const rawToken = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(rawToken).digest("hex");
      const resetLink = `${frontendUrl.replace(/\/+$/, "")}/?resetToken=${rawToken}`;
      const safeUsername = user.username.replace(/[&<>"']/g, "");
      await createPasswordResetToken(user.id, tokenHash);
      const emailResponse = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: EMAIL_FROM,
          to: [user.email],
          subject: "Reset your Krikbuzz Live password",
          html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#111"><h2>Reset your Krikbuzz Live password</h2><p>Hello ${safeUsername},</p><p>We received a request to create a new password for your account.</p><p><a href="${resetLink}" style="display:inline-block;padding:12px 20px;background:#20d78a;color:#00140b;text-decoration:none;border-radius:8px;font-weight:bold">Create a new password</a></p><p>This link expires in 30 minutes and can be used only once. If you did not request this, you can ignore this email.</p></div>`
        })
      });
      if (!emailResponse.ok) {
        await deletePasswordResetToken(tokenHash);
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
    const resetRecord = await findValidPasswordResetToken(tokenHash);
    if (!resetRecord) {
      return res.status(400).json({ error: "This password reset link is invalid or expired. Request a new one." });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    await completePasswordReset(resetRecord, passwordHash);
    return res.json({ message: "Your password has been changed. You can now log in." });
  } catch (error) {
    console.error("Password reset completion error:", error);
    return res.status(500).json({ error: "Could not update your password. Please try again." });
  }
}
