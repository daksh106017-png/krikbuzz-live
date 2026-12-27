import assert from "node:assert/strict";
import WebSocket from "ws";
import db from "../src/config/database.js";

const baseUrl = process.env.SMOKE_BASE_URL || "http://127.0.0.1:5000";
const wsBaseUrl = baseUrl.replace(/^http/, "ws");
const adminEmail = process.env.ADMIN_EMAIL || "ci-admin@example.com";
const adminPassword = process.env.ADMIN_PASSWORD || "ci-test-password-at-least-12";
const fanEmail = "ci-fan@example.com";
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

const adminSimulateWhilePaused = await request("/api/matches/demo/simulate", {
  method: "POST",
  token: adminToken
});
assert.equal(adminSimulateWhilePaused.response.status, 409);
console.log("PASS admin simulate endpoint enforces simulator state");

// The simulator must end an innings at the T20 limit even before ten wickets fall.
db.prepare(`
  UPDATE matches
  SET innings = 1, batting_team = team1, runs = 100, wickets = 4, legal_balls = 120
  WHERE id = 'demo'
`).run();
const { generateBall, getMatchData, resumeSimulator, pauseSimulator } = await import("../src/simulator/matchSimulator.js");
const cycleBeforeInningsChange = getMatchData().cycle;
resumeSimulator();
generateBall();
assert.equal(getMatchData().innings, 2);
assert.equal(getMatchData().legalBalls, 0);
assert.equal(getMatchData().cycle, cycleBeforeInningsChange, "Both innings must share one match cycle");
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
    name: "CI Fan",
    email: fanEmail,
    password: fanPassword
  })
});
assert.equal(signup.response.status, 201);
const fanToken = signup.data.token;
assert.ok(fanToken);
assert.equal(signup.data.user.name, "CI Fan");
console.log("PASS fan signup");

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

const currentScoreAnswer = await request("/api/matches/demo/ask", {
  method: "POST",
  body: JSON.stringify({ question: "What is the current score?" })
});
assert.equal(currentScoreAnswer.response.status, 200);
assert.match(currentScoreAnswer.data.answer, /0\/0/);
const topScorerAnswer = await request("/api/matches/demo/ask", {
  method: "POST",
  body: JSON.stringify({ question: "Who is the top scorer?" })
});
assert.match(topScorerAnswer.data.answer, /not stored|can't identify/i);
console.log("PASS grounded Ask the Match and unsupported-stat refusal");

const guestChat = await request("/api/matches/demo/chat", {
  method: "POST",
  body: JSON.stringify({ text: "Guest message" })
});
assert.equal(guestChat.response.status, 401);
const fanSimulate = await request("/api/matches/demo/simulate", {
  method: "POST",
  token: fanToken
});
assert.equal(fanSimulate.response.status, 403);
console.log("PASS fan role cannot invoke admin simulation");

const prediction = await request("/api/matches/demo/predictions", {
  method: "POST",
  token: fanToken,
  body: JSON.stringify({ innings: 1, over: 1, bucket: "6-10" })
});
assert.equal(prediction.response.status, 201);

// Numeric values serialized as strings are normalized safely by the API.
const stringPrediction = await request("/api/matches/demo/predictions", {
  method: "POST",
  token: fanToken,
  body: JSON.stringify({ innings: "1", over: "1", bucket: "2" })
});
assert.equal(stringPrediction.response.status, 409, "A normalized duplicate should hit duplicate protection");

const duplicatePrediction = await request("/api/matches/demo/predictions", {
  method: "POST",
  token: fanToken,
  body: JSON.stringify({ innings: 1, over: 1, bucket: 1 })
});
assert.equal(duplicatePrediction.response.status, 409);
console.log("PASS prediction submission and duplicate protection");

const leaderboard = await request("/api/matches/demo/leaderboard");
assert.equal(leaderboard.response.status, 200);
assert.ok(leaderboard.data.leaderboard.some((entry) => entry.username === "CI Fan"));
console.log("PASS leaderboard");

const fanSocket = await openSocket(`/ws?matchId=demo&since=0&token=${encodeURIComponent(fanToken)}`);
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
console.log("PASS authenticated WebSocket fan chat");

const blockedChat = await request("/api/matches/demo/chat", {
  method: "POST",
  token: fanToken,
  body: JSON.stringify({ text: "go die" })
});
assert.equal(blockedChat.response.status, 422);
const httpChat = await request("/api/matches/demo/chat", {
  method: "POST",
  token: fanToken,
  body: JSON.stringify({ text: "CI HTTP chat contract test" })
});
assert.equal(httpChat.response.status, 201);
for (let attempt = 0; attempt < 2; attempt += 1) {
  const extraChat = await request("/api/matches/demo/chat", {
    method: "POST",
    token: fanToken,
    body: JSON.stringify({ text: `Rate limit test ${attempt}` })
  });
  assert.equal(extraChat.response.status, 201);
}
const limitedChat = await request("/api/matches/demo/chat", {
  method: "POST",
  token: fanToken,
  body: JSON.stringify({ text: "This sixth message should be limited" })
});
assert.equal(limitedChat.response.status, 429);
const chatHistory = await request("/api/chat/history");
assert.ok(chatHistory.data.messages.some((message) => message.id === chatMessage.id));
assert.ok(chatHistory.data.messages.some((message) => message.id === httpChat.data.message.id));
console.log("PASS persisted WebSocket and HTTP chat, plus 422 moderation");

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

const historyBeforeFanout = await request("/api/matches/demo/balls?since=0");
const lastKnownSeq = historyBeforeFanout.data.balls.at(-1)?.seq || 0;
const sockets = await Promise.all(
  Array.from({ length: 50 }, () => openSocket(`/ws?matchId=demo&since=${lastKnownSeq}`))
);
let maxFanoutSeq = lastKnownSeq;
try {
  const pendingDeliveries = sockets.map((socket) =>
    waitForWebSocketMessage(socket, (message) => message.type === "ball" && message.seq > lastKnownSeq, 7000)
  );
  const startedAt = Date.now();
  const simulated = await request("/api/matches/demo/simulate", {
    method: "POST",
    token: adminToken
  });
  assert.equal(simulated.response.status, 201);
  const deliveries = await Promise.all(pendingDeliveries);
  const elapsed = Date.now() - startedAt;
  assert.equal(new Set(deliveries.map((ball) => ball.seq)).size, 1, "All clients should receive the same next delivery");
  maxFanoutSeq = deliveries[0].seq;
  assert.ok(elapsed < 1000, `50-client fan-out took ${elapsed}ms`);
  console.log(`PASS 50-client WebSocket fan-out in ${elapsed}ms`);
  const replay = await openSocket(`/ws?matchId=demo&since=${lastKnownSeq}`);
  try {
    const replayed = await waitForWebSocketMessage(replay, (message) => message.type === "ball" && message.seq > lastKnownSeq, 2000);
    assert.equal(replayed.seq, deliveries[0].seq);
    console.log("PASS reconnect replay delivers missed ball in order");
  } finally {
    replay.close();
  }
} finally {
  sockets.forEach((socket) => socket.close());
}

const cycleBeforeReset = (await request("/api/matches")) .data[0].cycle;
const reset = await request("/api/admin/match/reset", {
  method: "POST",
  token: adminToken
});
assert.equal(reset.response.status, 200);
assert.equal(reset.data.match.cycle, cycleBeforeReset + 1);
const historyAfterReset = await request("/api/matches/demo/balls?since=0");
assert.ok(historyAfterReset.data.balls.some((ball) => ball.seq === maxFanoutSeq), "Reset must preserve prior delivery history");
const nextCycleBall = await request("/api/matches/demo/simulate", {
  method: "POST",
  token: adminToken
});
assert.equal(nextCycleBall.response.status, 201);
assert.ok(nextCycleBall.data.ball.seq > maxFanoutSeq, "Sequence numbers must remain monotonic after reset");
assert.equal(nextCycleBall.data.ball.cycle, reset.data.match.cycle);
console.log("PASS reset preserves ball history and sequence numbers remain monotonic");

db.close();
console.log("All backend integration smoke tests passed.");
