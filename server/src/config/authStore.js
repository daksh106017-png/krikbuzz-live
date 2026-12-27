import { Pool } from "pg";
import db from "./database.js";

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000
    })
  : null;

if (pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user
      ON password_reset_tokens(user_id);
    SELECT setval(
      pg_get_serial_sequence('users', 'id'),
      GREATEST(COALESCE((SELECT MAX(id) FROM users), 0) + 1, 1000000),
      false
    );
  `);
}

function mirrorUser(user) {
  if (!user) return;
  const id = Number(user.id);
  const conflict = db.prepare("SELECT id, email FROM users WHERE id = ? OR email = ?").get(id, user.email);
  if (conflict && (Number(conflict.id) !== id || conflict.email !== user.email)) {
    throw new Error("Local account cache conflict; persistent account was not changed.");
  }
  db.prepare(`
    INSERT INTO users (id, username, email, password_hash, role, email_verified)
    VALUES (?, ?, ?, ?, ?, 1)
    ON CONFLICT(id) DO UPDATE SET
      username = excluded.username,
      email = excluded.email,
      password_hash = excluded.password_hash,
      role = excluded.role
  `).run(id, user.username, user.email, user.password_hash, user.role);
}

export async function closeAuthStore() {\n  if (pool) await pool.end();\n}\n\nexport async function findAuthUser(email) {
  if (!pool) return db.prepare("SELECT * FROM users WHERE email = ?").get(email) || null;
  const result = await pool.query("SELECT id, username, email, password_hash, role FROM users WHERE email = $1", [email]);
  return result.rows[0] || null;
}

export function findLegacyUser(email) {
  return db.prepare("SELECT * FROM users WHERE email = ?").get(email) || null;
}

export async function importLegacyUser(user) {
  if (!pool) return user;
  const result = await pool.query(
    `INSERT INTO users (id, username, email, password_hash, role)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id, username, email, password_hash, role`,
    [user.id, user.username, user.email, user.password_hash, user.role]
  );
  await pool.query(
    "SELECT setval(pg_get_serial_sequence('users', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) + 1 FROM users), 1000000), false)"
  );
  return result.rows[0];
}

export async function createAuthUser(user) {
  if (!pool) {
    const result = db.prepare(
      "INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)"
    ).run(user.username, user.email, user.password_hash, user.role);
    const created = { ...user, id: Number(result.lastInsertRowid) };
    return created;
  }
  const result = await pool.query(
    `INSERT INTO users (username, email, password_hash, role)
     VALUES ($1, $2, $3, $4)
     RETURNING id, username, email, password_hash, role`,
    [user.username, user.email, user.password_hash, user.role]
  );
  const created = result.rows[0];
  mirrorUser(created);
  return created;
}

export async function syncLocalAuthUser(user) {
  if (pool) mirrorUser(user);
}

export async function getPasswordResetUser(email) {
  if (!pool) return db.prepare("SELECT id, username, email FROM users WHERE email = ?").get(email) || null;
  let result = await pool.query("SELECT id, username, email FROM users WHERE email = $1", [email]);
  if (result.rows[0]) return result.rows[0];
  const legacy = findLegacyUser(email);
  if (!legacy) return null;
  const imported = await importLegacyUser(legacy);
  mirrorUser(imported);
  return { id: imported.id, username: imported.username, email: imported.email };
}

export async function createPasswordResetToken(userId, tokenHash) {
  if (!pool) {
    db.transaction(() => {
      db.prepare("DELETE FROM password_reset_tokens WHERE user_id = ? OR expires_at <= CURRENT_TIMESTAMP").run(userId);
      db.prepare("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+30 minutes'))").run(userId, tokenHash);
    })();
    return;
  }
  await pool.query("DELETE FROM password_reset_tokens WHERE user_id = $1 OR expires_at <= NOW()", [userId]);
  await pool.query("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '30 minutes')", [userId, tokenHash]);
}

export async function deletePasswordResetToken(tokenHash) {
  if (!pool) return db.prepare("DELETE FROM password_reset_tokens WHERE token_hash = ?").run(tokenHash);
  return pool.query("DELETE FROM password_reset_tokens WHERE token_hash = $1", [tokenHash]);
}

export async function findValidPasswordResetToken(tokenHash) {
  if (!pool) return db.prepare("SELECT id, user_id FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP").get(tokenHash) || null;
  const result = await pool.query(
    "SELECT id, user_id FROM password_reset_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()",
    [tokenHash]
  );
  return result.rows[0] || null;
}

export async function completePasswordReset(record, passwordHash) {
  if (!pool) {
    db.transaction(() => {
      db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, record.user_id);
      db.prepare("UPDATE password_reset_tokens SET used_at = CURRENT_TIMESTAMP WHERE id = ?").run(record.id);
      db.prepare("DELETE FROM password_reset_tokens WHERE user_id = ? AND id != ?").run(record.user_id, record.id);
    })();
    return;
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, record.user_id]);
    await client.query("UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1", [record.id]);
    await client.query("DELETE FROM password_reset_tokens WHERE user_id = $1 AND id <> $2", [record.user_id, record.id]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const localId = Number(record.user_id);
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, localId);
}
