
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { createServer } from "http";
import db from "./config/database.js";
import { WebSocketServer } from "ws";
import { randomInt, randomUUID } from "node:crypto";
import matchEvents from "./utils/matchEvents.js";
import authRoutes from "./routes/authRoutes.js";
import predictionRoutes from "./routes/predictionRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import aiInsightRoutes from "./routes/aiInsightRoutes.js";
import { consumeWebSocketTicket } from "./utils/wsTickets.js";
import { authenticateToken, requireRole } from "./middleware/authMiddleware.js";
import { askMatch } from "./controllers/askController.js";
import { postChatMessage } from "./controllers/chatController.js";
import { generateBall } from "./simulator/matchSimulator.js";
import { generateBallCommentary } from "./services/aiService.js";
import {
  getMatchData,
  getBallsSince,
  startSimulator
} from "./simulator/matchSimulator.js";

import {
  handleChatMessage,
  getChatHistory
} from "./controllers/chatController.js";

dotenv.config();

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET must be configured with at least 32 characters before the server can start.");
}

const app = express();
// Render terminates TLS/proxies requests; trust only its single forwarding hop.
app.set("trust proxy", 1);
const PORT = process.env.PORT || 5000;

const allowedOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// Same-origin requests work without CORS configuration. Add the public
// frontend origin(s), comma-separated, when frontend and API use different domains.
app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : false }));
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/matches", predictionRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/matches", aiInsightRoutes);

app.post("/api/matches/:id/ask", askMatch);
app.post("/api/matches/:id/chat", authenticateToken, (req, res) => postChatMessage(req, res, wss.clients));
app.post("/api/matches/:id/simulate", authenticateToken, requireRole("admin"), (req, res) => {
  if (req.params.id !== "demo") return res.status(404).json({ error: "Match not found" });
  const ball = generateBall();
  if (!ball) return res.status(409).json({ error: "The simulator is paused or the match is transitioning." });
  broadcastBall(ball);
  generateBallCommentary(ball).then((commentary) => {
    if (!commentary) return;
    db.prepare("UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?").run(commentary, "demo", ball.seq);
    matchEvents.emit("update", { type: "commentary_update", seq: ball.seq, commentary });
  }).catch((error) => console.warn("Commentary update failed:", error.message));
  return res.status(201).json({ ball });
});
// HTTP server
const server = createServer(app);

// WebSocket server
const wss = new WebSocketServer({ noServer: true });
matchEvents.on("update", (data) => {
  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      if (
        data.type === "match_reset" ||
        (data.type === "match_control" && data.action === "new_match")
      ) {
        client.lastSeq = 0;
      }

      client.send(JSON.stringify(data));
    }
  });

  console.log("Match control broadcast:", data.type);
});
// Health API
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

// Current live match list and count, including each match's date.
app.get("/api/matches/live", (req, res) => {
  res.set("Cache-Control", "no-store");
  const matches = db.prepare("SELECT id, team1, team2, status, created_at FROM matches WHERE status = 'live' ORDER BY created_at DESC").all().map((item) => ({
    id: item.id, team1: item.team1, team2: item.team2, status: item.status,
    createdAt: `${item.created_at.replace(" ", "T")}Z`
  }));
  res.json({ count: matches.length, matches });
});

// Match API
app.get("/api/matches", (req, res) => {
  res.json([getMatchData()]);
});

// Consistent match + ball-history snapshot. Both reads happen synchronously
// in one request handler so the frontend can safely resume from the last seq.
app.get("/api/matches/:id/snapshot", (req, res) => {
  if (req.params.id !== "demo") {
    return res.status(404).json({ error: "Match not found" });
  }

  res.set("Cache-Control", "no-store");
  res.json({
    match: getMatchData(),
    balls: getBallsSince(0)
  });
});

// Ball history API
app.get("/api/matches/:id/balls", (req, res) => {
  if (req.params.id !== "demo") {
    return res.status(404).json({ error: "Match not found" });
  }

  const since = Number(req.query.since || 0);

  if (!Number.isInteger(since) || since < 0) {
    return res.status(400).json({ error: "Invalid sequence number" });
  }

  res.json({
    balls: getBallsSince(since)
  });
});

// Chat history API
app.get("/api/chat/history", (req, res) => {
  try {
    res.json({
      messages: getChatHistory()
    });
  } catch (error) {
    console.error("Chat history error:", error);
    res.status(500).json({ message: "Could not load chat history" });
  }
});

// Handle WebSocket connections
wss.on("connection", (ws) => {

  // Receive chat messages
  ws.on("message", (rawMessage) => {
    try {
      const message = JSON.parse(rawMessage.toString());

      if (message.type === "chat_message") {
        handleChatMessage(ws, message, wss.clients);
      }
    } catch (error) {
      ws.send(JSON.stringify({
        type: "chat_error",
        message: "Invalid message format."
      }));
    }
  });

  ws.on("error", (error) => {
    console.error("WebSocket error:", error);
  });
});

// Authenticate optional WebSocket token and establish connection
server.on("upgrade", (request, socket, head) => {
  const url = new URL(request.url, "http://localhost");

  if (
    url.pathname !== "/ws" ||
    url.searchParams.get("matchId") !== "demo"
  ) {
    socket.destroy();
    return;
  }

  const since = Number(url.searchParams.get("since") || 0);

  if (!Number.isInteger(since) || since < 0) {
    socket.destroy();
    return;
  }

  const ticket = url.searchParams.get("ticket");

  let authenticatedUser = null;

  if (ticket) {
    authenticatedUser = consumeWebSocketTicket(ticket);
    if (!authenticatedUser) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    ws.lastSeq = since;
    ws.user = authenticatedUser;
    ws.guestUser = authenticatedUser ? null : {
      id: "guest:" + randomUUID(),
      username: "Guest-" + randomInt(1000, 10000)
    };

    wss.emit("connection", ws);

    ws.send(JSON.stringify({
      type: "connected",
      matchId: "demo",
      authenticated: Boolean(authenticatedUser),
      username: authenticatedUser?.username || ws.guestUser.username
    }));

    // Replay missed deliveries
    const missedBalls = getBallsSince(since);

    for (const ball of missedBalls) {
      if (ball.seq > ws.lastSeq) {
        ws.send(JSON.stringify(ball));
        ws.lastSeq = ball.seq;
      }
    }

    console.log(
      authenticatedUser
        ? `Fan connected: ${authenticatedUser.username}`
        : "Guest connected."
    );
  });
});

// Broadcast every new delivery
function broadcastBall(ball) {
  wss.clients.forEach((client) => {
    if (
      client.readyState === 1 &&
      ball.seq > (client.lastSeq || 0)
    ) {
      client.send(JSON.stringify(ball));
      client.lastSeq = ball.seq;
    }
  });
}

// Start backend
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Krikbuzz Live server running on port ${PORT}`);

  startSimulator(broadcastBall);
});
