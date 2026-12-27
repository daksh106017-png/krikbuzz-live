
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

// USER SIGNUP
export async function signup(req, res) {
  try {
    const username = req.body?.name ?? req.body?.username;
    const { email, password } = req.body || {};

    if (
      typeof username !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string" ||
      !username.trim() ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        error: "Username, email and password are required"
      });
    }

    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanUsername.length < 3 || cleanUsername.length > 30) {
      return res.status(400).json({
        error: "Username must be between 3 and 30 characters"
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        error: "Enter a valid email address"
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        error: "Password must contain at least 8 characters"
      });
    }

    if (Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        error: "Password must not exceed 72 UTF-8 bytes"
      });
    }

    const existingUser = db.prepare(
      "SELECT id FROM users WHERE email = ?"
    ).get(cleanEmail);

    if (existingUser) {
      return res.status(409).json({
        error: "Email is already registered"
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const result = db.prepare(`
      INSERT INTO users (username, email, password_hash, role)
      VALUES (?, ?, ?, 'fan')
    `).run(cleanUsername, cleanEmail, passwordHash);

    const user = {
      id: Number(result.lastInsertRowid),
      username: cleanUsername,
      name: cleanUsername,
      email: cleanEmail,
      role: "fan"
    };

    const token = createToken(user);

    return res.status(201).json({
      message: "Account created successfully",
      token,
      user
    });

  } catch (error) {
    console.error("Signup error:", error);

    return res.status(500).json({
      error: "Unable to create account"
    });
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
