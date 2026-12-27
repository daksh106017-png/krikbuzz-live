
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import { mkdirSync } from "fs";

const currentFile = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFile);

const dataDirectory = process.env.DATABASE_DIR
  ? path.resolve(process.env.DATABASE_DIR)
  : path.resolve(currentDirectory, "../../data");

mkdirSync(dataDirectory, { recursive: true });

const databasePath = path.join(dataDirectory, "krikbuzz.db");

const db = new Database(databasePath);

// Improve database performance and reliability
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Create users table
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'fan'
      CHECK(role IN ('fan', 'admin')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);
// Keep new registrations pending until the owner verifies their Gmail inbox.
db.exec(`
  CREATE TABLE IF NOT EXISTS pending_signups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at DATETIME NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_pending_signups_expiry ON pending_signups(expires_at);
`);

const userColumns = db.prepare("PRAGMA table_info(users)").all();
if (!userColumns.some((column) => column.name === "email_verified")) {
  db.exec("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1");
}

db.exec(`
  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at DATETIME NOT NULL,
    used_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user ON password_reset_tokens(user_id);
  CREATE TABLE IF NOT EXISTS matches (
    id TEXT PRIMARY KEY,
    team1 TEXT NOT NULL,
    team2 TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'live',
    innings INTEGER NOT NULL DEFAULT 1,
    batting_team TEXT NOT NULL,
    runs INTEGER NOT NULL DEFAULT 0,
    wickets INTEGER NOT NULL DEFAULT 0,
    legal_balls INTEGER NOT NULL DEFAULT 0,
    cycle INTEGER NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS balls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    innings INTEGER NOT NULL,
    over_number INTEGER NOT NULL,
    ball_in_over INTEGER NOT NULL,
    runs INTEGER NOT NULL,
    wicket INTEGER NOT NULL DEFAULT 0,
    legal INTEGER NOT NULL DEFAULT 1,
    batting_team TEXT NOT NULL,
    cycle INTEGER NOT NULL DEFAULT 1,
    commentary TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(match_id, seq),
    FOREIGN KEY(match_id) REFERENCES matches(id)
  );
  CREATE TABLE IF NOT EXISTS predictions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  match_id TEXT NOT NULL,
  innings INTEGER NOT NULL,
  over_number INTEGER NOT NULL,
  bucket INTEGER NOT NULL CHECK(bucket IN (0, 1, 2)),
  points INTEGER NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, match_id, innings, over_number),
  FOREIGN KEY(user_id) REFERENCES users(id),
  FOREIGN KEY(match_id) REFERENCES matches(id)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  username TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
);
`);
// Add match-cycle tracking to existing databases without deleting match history.
const matchColumns = db.prepare("PRAGMA table_info(matches)").all();
if (!matchColumns.some((column) => column.name === "cycle")) {
  db.exec("ALTER TABLE matches ADD COLUMN cycle INTEGER NOT NULL DEFAULT 1");
}
const ballColumns = db.prepare("PRAGMA table_info(balls)").all();
if (!ballColumns.some((column) => column.name === "cycle")) {
  db.exec("ALTER TABLE balls ADD COLUMN cycle INTEGER NOT NULL DEFAULT 1");
}
db.exec(`
  CREATE TABLE IF NOT EXISTS match_counters (
    match_id TEXT PRIMARY KEY,
    last_seq INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(match_id) REFERENCES matches(id)
  );
`);
db.prepare("INSERT OR IGNORE INTO match_counters (match_id, last_seq) SELECT id, COALESCE((SELECT MAX(seq) FROM balls WHERE balls.match_id = matches.id), 0) FROM matches").run();

db.prepare(`
  INSERT OR IGNORE INTO matches
  (id, team1, team2, status, innings, batting_team, runs, wickets, legal_balls)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`).run(
  "demo",
  "India",
  "Australia",
  "live",
  1,
  "India",
  0,
  0,
  0
);
db.prepare(`
  INSERT OR IGNORE INTO match_counters (match_id, last_seq)
  VALUES ('demo', COALESCE((SELECT MAX(seq) FROM balls WHERE match_id = 'demo'), 0))
`).run();

// Repair demo-match state left behind by older simulator versions that did not
// enforce the T20 innings limits. Preserve valid in-progress matches.
const demoMatch = db.prepare("SELECT * FROM matches WHERE id = ?").get("demo");
if (
  demoMatch &&
  (demoMatch.wickets > 10 ||
    demoMatch.legal_balls > 120 ||
    demoMatch.innings < 1 ||
    demoMatch.innings > 2)
) {
  db.transaction(() => {
    db.prepare("DELETE FROM balls WHERE match_id = ?").run("demo");
    db.prepare("DELETE FROM predictions WHERE match_id = ?").run("demo");
    db.prepare(`
      UPDATE matches
      SET status = 'live',
          innings = 1,
          batting_team = team1,
          runs = 0,
          wickets = 0,
          legal_balls = 0
      WHERE id = ?
    `).run("demo");
  })();
  console.warn("Repaired invalid demo-match state; starting a fresh T20 match.");
}

// Upgrade existing databases so chat messages can belong to guests.
const chatUserIdColumn = db.prepare("PRAGMA table_info(chat_messages)")
  .all()
  .find((column) => column.name === "user_id");

if (chatUserIdColumn?.notnull) {
  db.transaction(() => {
    db.exec(`
      ALTER TABLE chat_messages RENAME TO chat_messages_legacy;
      CREATE TABLE chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        username TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
      );
      INSERT INTO chat_messages (id, user_id, username, content, created_at)
      SELECT id, user_id, username, content, created_at
      FROM chat_messages_legacy;
      DROP TABLE chat_messages_legacy;
    `);
  })();
}

console.log("Krikbuzz database connected!");

export default db;
