const configuredApiBase = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/$/, "");
const configuredWebSocketBase = (import.meta.env.VITE_WS_URL || "").trim().replace(/\/$/, "");

export function apiUrl(path) {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${configuredApiBase}${normalizedPath}`;
}

export function webSocketUrl(matchId, since = 0, ticket = null) {
  let base = configuredWebSocketBase;
  if (!base) {
    if (configuredApiBase) {
      base = configuredApiBase.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
    } else {
      base = `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}`;
    }
  }
  const url = new URL(`${base}/ws`);
  url.searchParams.set("matchId", matchId);
  url.searchParams.set("since", String(since));
  if (ticket) url.searchParams.set("ticket", ticket);
  return url.toString();
}
