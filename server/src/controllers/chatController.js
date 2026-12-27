import db from "../config/database.js";
import matchEvents from "../utils/matchEvents.js";
import { moderateChatMessage } from "../services/aiService.js";

const recentMessages = new Map();

function consumeRateLimit(userId) {
  const now = Date.now();
  const recent = (recentMessages.get(userId) || []).filter((time) => now - time < 10000);
  if (recent.length >= 5) {
    recentMessages.set(userId, recent);
    return false;
  }
  recent.push(now);
  recentMessages.set(userId, recent);
  if (recentMessages.size > 1000) {
    for (const [id, times] of recentMessages) {
      const active = times.filter((time) => now - time < 10000);
      if (active.length) recentMessages.set(id, active);
      else recentMessages.delete(id);
    }
  }
  return true;
}

export async function createChatMessage(user, rawContent) {
  if (!user) return { status: 401, error: "Please log in to chat." };
  if (typeof rawContent !== "string") return { status: 400, error: "Message must be plain text." };
  const content = rawContent.trim();
  if (!content || content.length > 300) return { status: 400, error: "Message must contain 1–300 characters." };
  if (!consumeRateLimit(user.id)) return { status: 429, error: "Maximum 5 messages per 10 seconds." };

  const moderation = await moderateChatMessage(content);
  if (!moderation.allowed) return { status: 422, error: moderation.reason || "Message blocked by moderation." };

  const saved = db.prepare(`INSERT INTO chat_messages (user_id, username, content) VALUES (?, ?, ?)`)
    .run(user.id, user.username, content);
  const message = {
    type: "chat",
    id: Number(saved.lastInsertRowid),
    username: user.username,
    content,
    createdAt: new Date().toISOString()
  };
  matchEvents.emit("update", message);
  return { status: 201, message };
}

export async function handleChatMessage(ws, message) {
  try {
    const result = await createChatMessage(ws.user, message.content);
    if (result.status !== 201 && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: "chat_error", status: result.status, message: result.error }));
    }
  } catch (error) {
    console.error("Chat error:", error);
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: "chat_error", message: "Could not send this message. Please try again." }));
  }
}

export function getChatHistory() {
  return db.prepare(`
    SELECT id, username, content, created_at AS createdAt
    FROM chat_messages ORDER BY id DESC LIMIT 50
  `).all().reverse();
}

export function deleteChatMessage(messageId) {
  return db.prepare("DELETE FROM chat_messages WHERE id = ?").run(messageId).changes;
}

export function clearChatHistory() {
  return db.prepare("DELETE FROM chat_messages").run().changes;
}
