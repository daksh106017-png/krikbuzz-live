
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import { mkdirSync } from "fs";

const currentFile = fileURLToPath(import.meta.url);
const currentDirectory = path.dirname(currentFile);

const dataDirectory = path.resolve(currentDirectory, "../../data");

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
db.exec(`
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
  user_id INTEGER NOT NULL,
  username TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
`);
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

console.log("Krikbuzz database connected!");

export default db;
