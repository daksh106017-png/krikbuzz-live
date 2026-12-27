import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import WebSocket from "ws";
import db from "../src/config/database.js";

const baseUrl = process.env.SMOKE_BASE_URL || "http://127.0.0.1:5000";
const wsBaseUrl = baseUrl.replace(/^http/, "ws");
const adminEmail = process.env.ADMIN_EMAIL || "ci-admin@example.com";
const adminPassword = process.env.ADMIN_PASSWORD || "ci-test-password-at-least-12";
const fanEmail = "ci-fan@gmail.com";
const fanPassword = "ci-fan-password-at-least-12";

async function request(path, { token, ...options } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    }
  });

  const text = await response.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Expected JSON from ${path}, received: ${text.slice(0, 200)}`);
  }

  return { response, data };
}

async function waitForWebSocketMessage(socket, predicate, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for the expected WebSocket message"));
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timeout);
      socket.off("message", onMessage);
      socket.off("error", onError);
    }

    function onMessage(raw) {
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (predicate(message)) {
        cleanup();
        resolve(message);
      }
    }

    function onError(error) {
      cleanup();
      reject(error);
    }

    socket.on("message", onMessage);
    socket.on("error", onError);
  });
}

function openSocket(path) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(new URL(path, wsBaseUrl));
    const timeout = setTimeout(() => {
      socket.close();
      reject(new Error("WebSocket connection timed out"));
    }, 5000);

    socket.once("open", () => {
      clearTimeout(timeout);
      resolve(socket);
    });
    socket.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

const health = await request("/api/health");
assert.equal(health.response.status, 200);
assert.equal(health.data.status, "ok");
console.log("PASS health endpoint");

const snapshot = await request("/api/matches/demo/snapshot");
assert.equal(snapshot.response.status, 200);
assert.equal(snapshot.data.match?.id, "demo");
assert.ok(Array.isArray(snapshot.data.balls));
console.log("PASS demo match snapshot");

const liveMatches = await request("/api/matches/live");
assert.equal(liveMatches.response.status, 200);
assert.ok(Array.isArray(liveMatches.data.matches));
assert.equal(liveMatches.data.count, liveMatches.data.matches.length);
assert.ok(liveMatches.data.matches.every((item) => item.status === "live" && Number.isFinite(Date.parse(item.createdAt))));
console.log("PASS current live match count and match dates");

if (!process.env.OPENAI_API_KEY) {
  const aiInsightsWithoutKey = await request("/api/matches/demo/ai-insights", { method: "POST" });
  assert.equal(aiInsightsWithoutKey.response.status, 503);
  assert.equal(aiInsightsWithoutKey.data.code, "AI_NOT_CONFIGURED");
  console.log("PASS AI insights report missing server-side API key safely");
}

const adminLogin = await request("/api/auth/login", {
  method: "POST",
  body: JSON.stringify({ email: adminEmail, password: adminPassword })
});
assert.equal(adminLogin.response.status, 200, "Admin login must succeed");
const adminToken = adminLogin.data.token;
assert.ok(adminToken);
console.log("PASS admin login");

// Authentication endpoints enforce a per-IP attempt limit.
for (let attempt = 0; attempt < 9; attempt += 1) {
  const rejectedLogin = await request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "missing-user@example.com", password: "incorrect-password" })
  });
  assert.equal(rejectedLogin.response.status, 401);
}
const rateLimitedLogin = await request("/api/auth/login", {
  method: "POST",
  body: JSON.stringify({ email: "missing-user@example.com", password: "incorrect-password" })
});
assert.equal(rateLimitedLogin.response.status, 429);
assert.ok(Number(rateLimitedLogin.response.headers.get("retry-after")) > 0);
console.log("PASS login rate limiting");

const forbiddenWithoutToken = await request("/api/admin/match");
assert.equal(forbiddenWithoutToken.response.status, 401);
console.log("PASS admin route rejects unauthenticated requests");

const adminMe = await request("/api/auth/me", { token: adminToken });
assert.equal(adminMe.response.status, 200);
assert.equal(adminMe.data.user.role, "admin");
console.log("PASS authenticated admin session");

const paused = await request("/api/admin/match/pause", {
  method: "POST",
  token: adminToken
});
assert.equal(paused.response.status, 200);

// Put the demo match into a deterministic pre-over state while the simulator is paused.
db.transaction(() => {
  db.prepare("DELETE FROM balls WHERE match_id = 'demo'").run();
  db.prepare("DELETE FROM predictions WHERE match_id = 'demo'").run();
  db.prepare(`
    UPDATE matches
    SET status = 'live', innings = 1, batting_team = team1,
        runs = 0, wickets = 0, legal_balls = 0
    WHERE id = 'demo'
  `).run();
})();
console.log("PASS admin pause and deterministic match setup");

// The simulator must end an innings at the T20 limit even before ten wickets fall.
db.prepare(`
  UPDATE matches
  SET innings = 1, batting_team = team1, runs = 100, wickets = 4, legal_balls = 120
  WHERE id = 'demo'
`).run();
const { generateBall, getMatchData, resumeSimulator, pauseSimulator } = await import("../src/simulator/matchSimulator.js");
resumeSimulator();
generateBall();
assert.equal(getMatchData().innings, 2);
assert.equal(getMatchData().legalBalls, 0);
pauseSimulator();
console.log("PASS T20 20-over innings limit");
db.prepare(`
  UPDATE matches
  SET innings = 1, batting_team = team1, runs = 0, wickets = 0, legal_balls = 0
  WHERE id = 'demo'
`).run();



const signup = await request("/api/auth/signup", {
  method: "POST",
  body: JSON.stringify({
    username: "CI Fan",
    email: "ci-fan@example.com",
    password: fanPassword
  })
});
assert.equal(signup.response.status, 400);
assert.match(signup.data.error, /gmail/i);
const fanPasswordHash = await bcrypt.hash(fanPassword, 12);
const fanInsert = db.prepare("INSERT INTO users (username, email, password_hash, role, email_verified) VALUES (?, ?, ?, 'fan', 1)").run("CI Fan", fanEmail, fanPasswordHash);
const fanToken = jwt.sign({ id: Number(fanInsert.lastInsertRowid), username: "CI Fan", role: "fan" }, process.env.JWT_SECRET, { expiresIn: "7d" });
assert.ok(fanToken);
console.log("PASS verified fan account fixture");

const unavailableResetEmail = await request("/api/auth/forgot-password", {
  method: "POST",
  body: JSON.stringify({ email: fanEmail })
});
assert.equal(unavailableResetEmail.response.status, 503);
console.log("PASS password reset email reports missing provider configuration safely");

const resetTokenForTest = "a".repeat(64);
const resetTokenHash = createHash("sha256").update(resetTokenForTest).digest("hex");
db.prepare("INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES (?, ?, datetime('now', '+30 minutes'))").run(Number(fanInsert.lastInsertRowid), resetTokenHash);
const resetPasswordResponse = await request("/api/auth/reset-password", {
  method: "POST",
  body: JSON.stringify({ token: resetTokenForTest, password: "ci-new-password-at-least-12" })
});
assert.equal(resetPasswordResponse.response.status, 200);
const updatedFan = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(Number(fanInsert.lastInsertRowid));
assert.ok(await bcrypt.compare("ci-new-password-at-least-12", updatedFan.password_hash));
const reusedResetToken = await request("/api/auth/reset-password", {
  method: "POST",
  body: JSON.stringify({ token: resetTokenForTest, password: "ci-another-password-at-least-12" })
});
assert.equal(reusedResetToken.response.status, 400);
console.log("PASS password reset, password hashing, and single-use token enforcement");

for (let attempt = 0; attempt < 4; attempt += 1) {
  const rejectedSignup = await request("/api/auth/signup", {
    method: "POST",
    body: JSON.stringify({ username: "x", email: "invalid", password: "short" })
  });
  assert.equal(rejectedSignup.response.status, 400);
}
const rateLimitedSignup = await request("/api/auth/signup", {
  method: "POST",
  body: JSON.stringify({ username: "x", email: "invalid", password: "short" })
});
assert.equal(rateLimitedSignup.response.status, 429);
console.log("PASS signup rate limiting");

const fanMe = await request("/api/auth/me", { token: fanToken });
assert.equal(fanMe.response.status, 200);
assert.equal(fanMe.data.user.role, "fan");
console.log("PASS authenticated fan session");

const prediction = await request("/api/matches/demo/predictions", {
  method: "POST",
  token: fanToken,
  body: JSON.stringify({ innings: 1, over: 1, bucket: 1 })
});
assert.equal(prediction.response.status, 201);

// Numeric values serialized as strings are normalized safely by the API.
// A second submission for the same still-upcoming over updates the existing choice.
const stringPrediction = await request("/api/matches/demo/predictions", {
  method: "POST",
  token: fanToken,
  body: JSON.stringify({ innings: "1", over: "1", bucket: "2" })
});
assert.equal(stringPrediction.response.status, 201);
const savedChoiceAfterFirstSubmit = await request("/api/matches/demo/predictions/me", { token: fanToken });
assert.equal(savedChoiceAfterFirstSubmit.response.status, 200);
assert.equal(Number(savedChoiceAfterFirstSubmit.data.prediction), 2);
assert.equal(Number(savedChoiceAfterFirstSubmit.data.over), 1);

const updatedPrediction = await request("/api/matches/demo/predictions", {
  method: "POST",
  token: fanToken,
  body: JSON.stringify({ innings: 1, over: 1, bucket: 1 })
});
assert.equal(updatedPrediction.response.status, 201);
const savedChoiceAfterUpdate = await request("/api/matches/demo/predictions/me", { token: fanToken });
assert.equal(savedChoiceAfterUpdate.response.status, 200);
assert.equal(Number(savedChoiceAfterUpdate.data.prediction), 1);
console.log("PASS prediction submission and updating an existing upcoming-over choice");

const leaderboard = await request("/api/matches/demo/leaderboard");
assert.equal(leaderboard.response.status, 200);
assert.ok(leaderboard.data.leaderboard.some((entry) => entry.username === "CI Fan"));
console.log("PASS leaderboard");

const wsTicketResponse = await request("/api/auth/ws-ticket", {
  method: "POST",
  token: fanToken
});
assert.equal(wsTicketResponse.response.status, 201);
assert.ok(wsTicketResponse.data.ticket);
console.log("PASS authenticated one-time WebSocket ticket issuance");

const fanSocket = await openSocket(`/ws?matchId=demo&since=0&ticket=${encodeURIComponent(wsTicketResponse.data.ticket)}`);
const invalidChatReceived = waitForWebSocketMessage(
  fanSocket,
  (message) => message.type === "chat_error" && message.message === "Message must be plain text."
);
fanSocket.send(JSON.stringify({ type: "chat_message", content: { unexpected: true } }));
await invalidChatReceived;
console.log("PASS chat payload validation");
const chatReceived = waitForWebSocketMessage(
  fanSocket,
  (message) => message.type === "chat" && message.content === "CI chat integration test"
);
fanSocket.send(JSON.stringify({
  type: "chat_message",
  content: "CI chat integration test"
}));
const chatMessage = await chatReceived;
fanSocket.close();
await assert.rejects(
  openSocket(`/ws?matchId=demo&since=0&ticket=${encodeURIComponent(wsTicketResponse.data.ticket)}`),
  /401/
);
console.log("PASS authenticated WebSocket fan chat and one-time ticket enforcement");

const chatHistory = await request("/api/chat/history");
assert.ok(chatHistory.data.messages.some((message) => message.id === chatMessage.id));
console.log("PASS persisted chat history");

const guestSocket = await openSocket("/ws?matchId=demo&since=0");
const guestChatRejected = waitForWebSocketMessage(
  guestSocket,
  (message) => message.type === "chat_error" && /log in/i.test(message.message)
);
guestSocket.send(JSON.stringify({ type: "chat_message", content: "CI guest chat must be rejected" }));
const guestChatError = await guestChatRejected;
guestSocket.close();
assert.match(guestChatError.message, /log in/i);
const guestChatHistory = await request("/api/chat/history");
assert.ok(!guestChatHistory.data.messages.some((message) => message.content === "CI guest chat must be rejected"));
console.log("PASS unauthenticated visitors can view chat but cannot post");

const deleted = await request(`/api/admin/chat/${chatMessage.id}`, {
  method: "DELETE",
  token: adminToken
});
assert.equal(deleted.response.status, 200);

const cleared = await request("/api/admin/chat", {
  method: "DELETE",
  token: adminToken
});
assert.equal(cleared.response.status, 200);
const emptyHistory = await request("/api/chat/history");
assert.equal(emptyHistory.data.messages.length, 0);
console.log("PASS admin chat delete and clear");

const resumed = await request("/api/admin/match/resume", {
  method: "POST",
  token: adminToken
});
assert.equal(resumed.response.status, 200);
console.log("PASS admin resume");

const ballSocket = await openSocket("/ws?matchId=demo&since=0");
try {
  const ball = await waitForWebSocketMessage(
    ballSocket,
    (message) => message.type === "ball",
    10000
  );
  assert.ok(Number.isInteger(ball.seq) && ball.seq > 0);
  console.log(`PASS live WebSocket delivery #${ball.seq}`);
} finally {
  ballSocket.close();
}

const reset = await request("/api/admin/match/reset", {
  method: "POST",
  token: adminToken
});
assert.equal(reset.response.status, 200);
console.log("PASS admin match reset");

db.close();
console.log("All backend integration smoke tests passed.");
