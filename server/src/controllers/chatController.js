import db from "../config/database.js";
import { moderateChatMessage } from "../services/aiService.js";

const recentMessages = new Map();

function consumeRateLimit(userId) {
  const now = Date.now();
  const previous = recentMessages.get(userId) || [];
  const recent = previous.filter((time) => now - time < 10000);
  if (recent.length >= 5) return false;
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

async function createChatMessage(user, rawText, clients) {
  if (!user) return { status: 401, error: "Please log in to send messages in the Fan Zone." };
  if (typeof rawText !== "string") return { status: 400, error: "Message must be plain text." };
  const content = rawText.trim();
  if (!content || content.length > 300) return { status: 400, error: "Message must contain 1–300 characters." };

  // Apply the per-user limit before invoking the external AI moderation service.
  if (!consumeRateLimit(user.id)) return { status: 429, error: "Maximum 5 messages per 10 seconds." };
  const moderation = await moderateChatMessage(content);
  if (!moderation.allowed) return { status: 422, error: moderation.reason || "This message was blocked by chat moderation." };

  const saved = db.prepare(`
    INSERT INTO chat_messages (user_id, username, content)
    VALUES (?, ?, ?)
  `).run(user.id, user.username, content);

  const chatMessage = {
    type: "chat",
    id: Number(saved.lastInsertRowid),
    username: user.username,
    content,
    createdAt: new Date().toISOString()
  };

  clients.forEach((client) => {
    if (client.readyState === 1) client.send(JSON.stringify(chatMessage));
  });
  return { status: 201, message: chatMessage };
}

export async function handleChatMessage(ws, message, clients) {
  try {
    const result = await createChatMessage(ws.user, message.content, clients);
    if (result.status !== 201) {
      ws.send(JSON.stringify({ type: "chat_error", message: result.error }));
    }
  } catch (error) {
    console.error("Chat error:", error);
    ws.send(JSON.stringify({ type: "chat_error", message: "Could not send chat message." }));
  }
}

export async function postChatMessage(req, res, clients) {
  try {
    const result = await createChatMessage(req.user, req.body?.text, clients);
    if (result.status !== 201) return res.status(result.status).json({ error: result.error });
    return res.status(201).json({ message: result.message });
  } catch (error) {
    console.error("HTTP chat error:", error);
    return res.status(500).json({ error: "Could not send chat message." });
  }
}

export function getChatHistory() {
  return db.prepare(`
    SELECT id, username, content, created_at AS createdAt
    FROM chat_messages
    ORDER BY id DESC
    LIMIT 50
  `).all().reverse();
}

export function deleteChatMessage(messageId) {
  return db.prepare("DELETE FROM chat_messages WHERE id = ?").run(messageId).changes;
}

export function clearChatHistory() {
  return db.prepare("DELETE FROM chat_messages").run().changes;
}
