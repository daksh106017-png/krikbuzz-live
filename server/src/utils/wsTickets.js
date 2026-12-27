import { randomBytes } from "node:crypto";

const TICKET_TTL_MS = 30_000;
const tickets = new Map();

function removeExpiredTickets(now = Date.now()) {
  for (const [ticket, entry] of tickets) {
    if (now >= entry.expiresAt) tickets.delete(ticket);
  }
}

export function issueWebSocketTicket(user) {
  const now = Date.now();
  removeExpiredTickets(now);

  const ticket = randomBytes(32).toString("base64url");
  tickets.set(ticket, {
    user: {
      id: user.id,
      username: user.username,
      role: user.role
    },
    expiresAt: now + TICKET_TTL_MS
  });

  return ticket;
}

export function consumeWebSocketTicket(ticket) {
  if (typeof ticket !== "string" || ticket.length < 32 || ticket.length > 128) {
    return null;
  }

  const entry = tickets.get(ticket);
  if (!entry) return null;

  // Delete before returning so a ticket can never authenticate two sockets.
  tickets.delete(ticket);
  if (Date.now() >= entry.expiresAt) return null;

  return entry.user;
}
