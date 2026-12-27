
import db from "../config/database.js";

const recentMessages = new Map();

export function handleChatMessage(ws, message, clients) {
  try {
    const user = ws.user || ws.guestUser;

    if (!user) {
      ws.send(JSON.stringify({
        type: "chat_error",
        message: "Chat identity is unavailable. Please reconnect."
      }));
      return;
    }

    if (typeof message.content !== "string") {
      ws.send(JSON.stringify({
        type: "chat_error",
        message: "Message must be plain text."
      }));
      return;
    }

    const content = message.content.trim();

    if (!content || content.length > 300) {
      ws.send(JSON.stringify({
        type: "chat_error",
        message: "Message must contain 1–300 characters."
      }));
      return;
    }

    const now = Date.now();
    const previous = recentMessages.get(user.id) || [];
    const recent = previous.filter(time => now - time < 10000);

    if (recent.length >= 5) {
      ws.send(JSON.stringify({
        type: "chat_error",
        message: "Maximum 5 messages per 10 seconds."
      }));
      return;
    }

    recent.push(now);
    recentMessages.set(user.id, recent);

    if (recentMessages.size > 1000) {
      for (const [userId, timestamps] of recentMessages) {
        const activeTimestamps = timestamps.filter(time => now - time < 10000);
        if (activeTimestamps.length) recentMessages.set(userId, activeTimestamps);
        else recentMessages.delete(userId);
      }
    }

    const saved = db.prepare(`
      INSERT INTO chat_messages (user_id, username, content)
      VALUES (?, ?, ?)
    `).run(ws.user ? ws.user.id : null, user.username, content);

    const chatMessage = {
      type: "chat",
      id: Number(saved.lastInsertRowid),
      username: user.username,
      content,
      createdAt: new Date().toISOString()
    };

    clients.forEach(client => {
      if (client.readyState === 1) {
        client.send(JSON.stringify(chatMessage));
      }
    });

  } catch (error) {
    console.error("Chat error:", error);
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

// Delete one message
export function deleteChatMessage(messageId) {
  return db.prepare(`
    DELETE FROM chat_messages WHERE id = ?
  `).run(messageId).changes;
}

// Clear all messages
export function clearChatHistory() {
  return db.prepare(`
    DELETE FROM chat_messages
  `).run().changes;
}
