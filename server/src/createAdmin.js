import "dotenv/config";
import bcrypt from "bcryptjs";
import db from "./config/database.js";

async function createAdmin() {
  const username = process.env.ADMIN_USERNAME;
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!username || !email || !password) {
    console.error("Please provide ADMIN_USERNAME, ADMIN_EMAIL and ADMIN_PASSWORD.");
    process.exitCode = 1;
    return;
  }

  if (password.length < 12) {
    console.error("Admin password must be at least 12 characters.");
    process.exitCode = 1;
    return;
  }

  const existing = db.prepare(
    "SELECT id FROM users WHERE email = ?"
  ).get(email);

  if (existing) {
    console.error("An account with this email already exists.");
    process.exitCode = 1;
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  db.prepare(`
    INSERT INTO users (username, email, password_hash, role)
    VALUES (?, ?, ?, 'admin')
  `).run(username, email, passwordHash);

  console.log("Admin account created successfully.");
}

try {
  await createAdmin();
} catch (error) {
  console.error("Admin setup failed:", error.message);
  process.exitCode = 1;
} finally {
  db.close();
}
