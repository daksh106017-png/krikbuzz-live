import "dotenv/config";
import bcrypt from "bcryptjs";
import db from "./config/database.js";
import { createAuthUser, findAuthUser, closeAuthStore } from "./config/authStore.js";

async function createAdmin() {
  const username = process.env.ADMIN_USERNAME?.trim();
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!username || !email || !password) {
    throw new Error("Please provide ADMIN_USERNAME, ADMIN_EMAIL and ADMIN_PASSWORD.");
  }
  if (password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
    throw new Error("Admin password must be 12–72 UTF-8 bytes.");
  }
  if (await findAuthUser(email)) {
    throw new Error("An account with this email already exists.");
  }

  await createAuthUser({
    username,
    email,
    password_hash: await bcrypt.hash(password, 12),
    role: "admin"
  });
  console.log("Admin account created successfully.");
}

try {
  await createAdmin();
} catch (error) {
  console.error("Admin setup failed:", error.message);
  process.exitCode = 1;
} finally {
  await closeAuthStore();
  db.close();
}
