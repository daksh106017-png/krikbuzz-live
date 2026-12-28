
import { useEffect, useState, useRef } from "react";
import "./App.css";

function App() {
  const [serverStatus, setServerStatus] = useState("Checking...");
  const [match, setMatch] = useState(null);
  const [commentary, setCommentary] = useState([]);
  const [connection, setConnection] = useState("Connecting...");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

const [authMode, setAuthMode] = useState("login");
const [showAuth, setShowAuth] = useState(false);
const [authUser, setAuthUser] = useState(null);
const [authMessage, setAuthMessage] = useState("");
const [authLoading, setAuthLoading] = useState(false);
const [chatMessages, setChatMessages] = useState([]);
const [chatInput, setChatInput] = useState("");
const [chatMessage, setChatMessage] = useState("");
const [adminMessage, setAdminMessage] = useState("");
const [adminLoading, setAdminLoading] = useState(false);
const [askQuestion, setAskQuestion] = useState("");
const [askAnswer, setAskAnswer] = useState("");
const [askLoading, setAskLoading] = useState(false);
useEffect(() => {
  async function loadChatHistory() {
    try {
      const response = await fetch("/api/chat/history");

      if (!response.ok) {
        throw new Error("Could not load chat history");
      }

      const data = await response.json();
      setChatMessages(data.messages || []);
    } catch (error) {
      console.error("Chat history error:", error);
    }
  }

  loadChatHistory();
}, []);
const [authForm, setAuthForm] = useState({
  username: "",
  email: "",
  password: ""
});
const socketRef = useRef(null);
const [predictionBucket, setPredictionBucket] = useState(0);
const [predictionSubmittedKey, setPredictionSubmittedKey] = useState(null);
const [predictionMessage, setPredictionMessage] = useState("");
const [predictionLoading, setPredictionLoading] = useState(false);
const [leaderboard, setLeaderboard] = useState([]);
async function handleAuthSubmit(event) {
  event.preventDefault();
  if (authLoading) return;
  setAuthLoading(true);
  setAuthMessage("Please wait...");

  try {
    const endpoint = authMode === "signup" ? "signup" : "login";

    const response = await fetch(`/api/auth/${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(authForm)
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Authentication failed");
    }

    localStorage.setItem("krikbuzz_token", data.token);
    setAuthUser(data.user);
    setAuthMessage(data.message);
    setShowAuth(false);

    setAuthForm({
      username: "",
      email: "",
      password: ""
    });

  } catch (error) {
    setAuthMessage(error.message);
  } finally {
    setAuthLoading(false);
  }
}

function handleLogout() {
  localStorage.removeItem("krikbuzz_token");
  setAuthUser(null);
  setAuthMessage("You have logged out.");
}

function sendChatMessage() {
  const token = localStorage.getItem("krikbuzz_token");

  if (!token) {
    setChatMessage("Please log in to participate in Fan Chat.");
    return;
  }

  if (!chatInput.trim()) return;

  if (!socketRef.current || socketRef.current.readyState !== WebSocket.OPEN) {
    setChatMessage("Chat connection unavailable. Please reconnect.");
    return;
  }

  socketRef.current.send(JSON.stringify({
    type: "chat_message",
    content: chatInput.trim()
  }));

  setChatInput("");
  setChatMessage("");
}

async function deleteChatMessage(messageId) {
  const confirmed = window.confirm(
    "Are you sure you want to delete this message?"
  );

  if (!confirmed) return;

  const token = localStorage.getItem("krikbuzz_token");

  try {
    const response = await fetch(`/api/admin/chat/${messageId}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Could not delete message");
    }

    setAdminMessage("Chat message deleted successfully.");
  } catch (error) {
    setAdminMessage(error.message);
  }
}

async function clearAllChat() {
  const confirmed = window.confirm(
    "Are you sure you want to delete ALL chat messages?"
  );

  if (!confirmed) return;

  const token = localStorage.getItem("krikbuzz_token");

  try {
    const response = await fetch("/api/admin/chat", {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Could not clear chat");
    }

    setAdminMessage(
      `Chat cleared. ${data.deletedCount} messages deleted.`
    );
  } catch (error) {
    setAdminMessage(error.message);
  }
}

async function submitAskQuestion(event) {
  event.preventDefault();
  const question = askQuestion.trim();
  if (!question || askLoading) return;
  setAskLoading(true);
  setAskAnswer("");
  try {
    const response = await fetch("/api/matches/demo/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not answer that question.");
    setAskAnswer(data.answer || "I can't answer that from the available match data.");
  } catch (error) {
    setAskAnswer(error.message);
  } finally {
    setAskLoading(false);
  }
}

async function submitPrediction() {
  const token = localStorage.getItem("krikbuzz_token");

  if (!token) {
    setPredictionMessage("Please log in to predict.");
    return;
  }

  if (!match) return;

  setPredictionLoading(true);
  setPredictionMessage("Submitting prediction...");

  try {
    const currentOver = Math.floor(match.legalBalls / 6) + 1;

    const response = await fetch(
      `/api/matches/${match.id}/predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          innings: Number(match.innings),
          over: Number(currentOver),
          bucket: Number(predictionBucket)
        })
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Prediction failed");
    }

    setPredictionSubmittedKey(`${match.innings}:${currentOver}`);
    setPredictionMessage("Prediction submitted successfully!");

    loadLeaderboard();

  } catch (error) {
    setPredictionMessage(error.message);
  } finally {
    setPredictionLoading(false);
  }
}

async function loadLeaderboard() {
  try {
    const response = await fetch("/api/matches/demo/leaderboard");

    if (!response.ok) {
      throw new Error("Leaderboard unavailable");
    }

    const data = await response.json();
    setLeaderboard(data.leaderboard || []);

  } catch (error) {
    console.error("Leaderboard error:", error);
  }
}

async function loadMyPrediction() {
  const token = localStorage.getItem("krikbuzz_token");

  if (!token || !match) return;

  try {
    const response = await fetch(
      `/api/matches/${match.id}/predictions/me`,
      {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (!response.ok) {
      throw new Error("Could not load saved prediction");
    }

    const data = await response.json();

    setPredictionBucket(data.prediction === null ? 0 : Number(data.prediction));
    if (data.prediction !== null) {
      setPredictionSubmittedKey(`${match.innings}:${Math.floor(match.legalBalls / 6) + 1}`);
    }

  } catch (error) {
    console.error("Saved prediction error:", error);
  }
}

async function controlMatch(action) {
  const token = localStorage.getItem("krikbuzz_token");

  if (!token) {
    setAdminMessage("Please log in as an administrator.");
    return;
  }

  if (action === "reset") {
    const confirmed = window.confirm(
      "Are you sure you want to reset the match? This will clear the current score and ball history."
    );

    if (!confirmed) return;
  }

  try {
    setAdminLoading(true);
    setAdminMessage("");

    const response = await fetch(`/api/admin/match/${action}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      }
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Admin action failed.");
    }

    setMatch(data.match);

    if (action === "reset") {
      setCommentary([]);
    }

    setAdminMessage(data.message || "Match updated successfully.");
  } catch (error) {
    setAdminMessage(error.message);
  } finally {
    setAdminLoading(false);
  }
}

useEffect(() => {
  if (!showAuth) return undefined;

  function handleAuthKeyDown(event) {
    if (event.key === "Escape" && !authLoading) {
      setShowAuth(false);
    }
  }

  window.addEventListener("keydown", handleAuthKeyDown);
  return () => window.removeEventListener("keydown", handleAuthKeyDown);
}, [showAuth, authLoading]);

useEffect(() => {
  loadLeaderboard();

  const interval = setInterval(loadLeaderboard, 5000);

  return () => clearInterval(interval);
}, []);
useEffect(() => {
  async function restoreSession() {
    const token = localStorage.getItem("krikbuzz_token");

    if (!token) return;

    try {
      const response = await fetch("/api/auth/me", {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (!response.ok) {
        localStorage.removeItem("krikbuzz_token");
        return;
      }

      const data = await response.json();
      setAuthUser(data.user);

    } catch (error) {
      console.error("Session restoration error:", error);
    }
  }

  restoreSession();
}, []);
 
useEffect(() => {
  let socket;
  let cancelled = false;
  let lastSeq = 0;
  let reconnectTimer = null;
  let reconnectDelay = 1000;

  function scheduleReconnect() {
    if (cancelled || reconnectTimer) return;

    setConnection("Reconnecting...");
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      startLiveMatch();
    }, reconnectDelay);

    reconnectDelay = Math.min(reconnectDelay * 2, 15000);
  }

  async function startLiveMatch() {
    try {
      const snapshotResponse = await fetch(
        "/api/matches/demo/snapshot",
        { cache: "no-store" }
      );
      if (!snapshotResponse.ok) {
        throw new Error("Could not load match snapshot");
      }

      const snapshot = await snapshotResponse.json();
      if (cancelled || !snapshot.match) return;

      const currentMatch = snapshot.match;
      const history = snapshot.balls || [];
      lastSeq = history.reduce(
        (highest, ball) => Math.max(highest, Number(ball.seq) || 0),
        0
      );

      const activeHistory = history.filter((ball) =>
        Number(ball.cycle || 1) === Number(currentMatch.cycle || 1)
      );
      setMatch({ ...currentMatch, balls: activeHistory });
      setCommentary(activeHistory.slice(-8).reverse());
      setServerStatus("Connected");

      

      const protocol =
        window.location.protocol === "https:" ? "wss:" : "ws:";

     const token = localStorage.getItem("krikbuzz_token");

const socketUrl =
  `${protocol}//${window.location.host}/ws?matchId=${currentMatch.id}&since=${lastSeq}` +
  (token ? `&token=${encodeURIComponent(token)}` : "");

socket = new WebSocket(socketUrl);
socketRef.current = socket;

      socket.onopen = () => {
        if (!cancelled) {
          reconnectDelay = 1000;
          setConnection("Connected");
          setServerStatus("Connected");
        }
      };

      
socket.onmessage = (event) => {
  if (cancelled) return;

  let data;
  try {
    data = JSON.parse(event.data);
  } catch (error) {
    console.error("Invalid WebSocket message:", error);
    return;
  }

  // Admin deleted an individual chat message
if (data.type === "chat_message_deleted") {
  setChatMessages(previous =>
    previous.filter(message => message.id !== data.messageId)
  );
  return;
}

// Admin cleared the entire chat
if (data.type === "chat_cleared") {
  setChatMessages([]);
  return;
}
if (data.type === "match_control") {
  if (data.action === "new_match") {
    lastSeq = 0;
    setMatch({ ...data.match, balls: [] });
    setCommentary([]);
    setPredictionBucket(0);
    setPredictionMessage("");
    setPredictionSubmittedKey(null);
  } else {
    setMatch(previous => ({
      ...(previous || {}),
      ...data.match,
      balls: previous?.balls || []
    }));

    if (data.action === "innings_changed") {
      setPredictionBucket(0);
      setPredictionMessage("");
      setPredictionSubmittedKey(null);
    }
  }
  return;
}

if (data.type === "match_reset") {
  lastSeq = 0;
  setMatch({ ...data.match, balls: [] });
  setCommentary([]);
  setPredictionBucket(0);
  setPredictionMessage("");
  setPredictionSubmittedKey(null);
  return;
}
  if (data.type === "commentary_update") {
    setMatch((previous) => previous ? ({
      ...previous,
      balls: (previous.balls || []).map((ball) =>
        ball.seq === data.seq ? { ...ball, commentary: data.commentary } : ball
      )
    }) : previous);
    setCommentary((previous) => previous.map((ball) =>
      ball.seq === data.seq ? { ...ball, commentary: data.commentary } : ball
    ));
    return;
  }

  // Incoming chat messages
  if (data.type === "chat") {
    setChatMessages((previous) => [...previous, data]);
    return;
  }

  // Chat moderation errors
  if (data.type === "chat_error") {
    setChatMessage(data.message);
    return;
  }

  // Connection confirmation
  if (data.type === "connected") {
    console.log("WebSocket connected:", data);
    return;
  }

  // Live cricket deliveries
  if (data.type !== "ball") return;

  const ball = data;

  if (ball.seq <= lastSeq) return;

  lastSeq = ball.seq;

  setMatch((previous) => {
    if (!previous) return previous;
    const ballCycle = Number(ball.cycle || previous.cycle || 1);
    const currentCycle = Number(previous.cycle || 1);
    if (ballCycle < currentCycle) return previous;

    const newCycle = ballCycle > currentCycle;
    const newInnings = newCycle || ball.innings !== previous.innings;

    const currentRuns = newInnings ? 0 : previous.runs;
    const currentWickets = newInnings ? 0 : previous.wickets;
    const currentLegalBalls = newInnings ? 0 : previous.legalBalls;
    const previousBalls = newCycle ? [] : (previous.balls || []);

    const legalBalls = ball.legal
      ? currentLegalBalls + 1
      : currentLegalBalls;

    const runs = currentRuns + ball.runs;
    const wickets = currentWickets + (ball.wicket ? 1 : 0);

    return {
      ...previous,
      cycle: ballCycle,
      innings: ball.innings,
      battingTeam: ball.battingTeam,
      runs,
      wickets,
      legalBalls,
      overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
      runRate:
        legalBalls === 0
          ? "0.00"
          : (runs / (legalBalls / 6)).toFixed(2),
      balls: [...previousBalls, ball]
    };
  });

  // Update ball-by-ball commentary
  setCommentary((previous) => {
    const latestCycle = Number(previous[0]?.cycle || ball.cycle || 1);
    const incomingCycle = Number(ball.cycle || latestCycle);
    if (incomingCycle < latestCycle) return previous;
    return incomingCycle > latestCycle ? [ball] : [ball, ...previous].slice(0, 8);
  });
};

socket.onerror = () => {
  if (!cancelled) setConnection("Connection error");
};

socket.onclose = () => {
  if (!cancelled) {
    setConnection("Disconnected");
    scheduleReconnect();
  }
};



    } catch (error) {
      console.error("Live match error:", error);
      if (!cancelled) {
        setServerStatus("Offline");
        setConnection("Disconnected");
        scheduleReconnect();
      }
    }
  }

  startLiveMatch();

    return () => {
    cancelled = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);

    if (socketRef.current === socket) {
      socketRef.current = null;
    }

    if (socket) {
      socket.close();
    }
  };
}, [authUser?.id]);
  const currentPredictionKey = match
    ? `${match.innings}:${Math.floor(match.legalBalls / 6) + 1}`
    : null;
  const hasSubmittedCurrentPrediction = predictionSubmittedKey === currentPredictionKey;

  useEffect(() => {
    let cancelled = false;
    const token = localStorage.getItem("krikbuzz_token");

    if (!currentPredictionKey || !match || !token) {
      setPredictionBucket(0);
      setPredictionSubmittedKey(null);
      setPredictionMessage("");
      return undefined;
    }

    setPredictionBucket(0);
    setPredictionSubmittedKey(null);
    setPredictionMessage("");

    async function restorePredictionForCurrentOver() {
      try {
        const response = await fetch(
          `/api/matches/${match.id}/predictions/me`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!response.ok) throw new Error("Could not load saved prediction");
        const data = await response.json();
        if (cancelled) return;

        if (data.prediction !== null && data.prediction !== undefined) {
          setPredictionBucket(Number(data.prediction));
          setPredictionSubmittedKey(currentPredictionKey);
          setPredictionMessage("Prediction already submitted for this over.");
        }
      } catch (error) {
        if (!cancelled) console.error("Saved prediction error:", error);
      }
    }

    restorePredictionForCurrentOver();
    return () => { cancelled = true; };
  }, [currentPredictionKey, match?.id, authUser?.id]);

  const firstInningsBalls = (match?.balls || []).filter(ball => ball.innings === 1);
  const firstInningsScore = firstInningsBalls.reduce(
    (score, ball) => ({
      runs: score.runs + (Number(ball.runs) || 0),
      wickets: score.wickets + (ball.wicket ? 1 : 0),
      legalBalls: score.legalBalls + (ball.legal ? 1 : 0)
    }),
    { runs: 0, wickets: 0, legalBalls: 0 }
  );
  const firstInningsOvers =
    `${Math.floor(firstInningsScore.legalBalls / 6)}.${firstInningsScore.legalBalls % 6}`;

  return (
    <div className="app">
      <header className="navbar">
        <div className="logo">KRIK<span>BUZZ</span></div>
        <button
          className="mobile-menu-toggle"
          type="button"
          aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={mobileMenuOpen}
          aria-controls="primary-navigation"
          onClick={() => setMobileMenuOpen((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>
        <nav id="primary-navigation" className={mobileMenuOpen ? "nav-open" : ""}>
          <a className="active" href="#home" onClick={() => setMobileMenuOpen(false)}>Home</a>
          <a href="#matches" onClick={() => setMobileMenuOpen(false)}>Matches</a>
          <a href="#commentary" onClick={() => setMobileMenuOpen(false)}>Commentary</a>
          <a href="#ask-match" onClick={() => setMobileMenuOpen(false)}>Ask the Match</a>
          <a href="#predictions" onClick={() => setMobileMenuOpen(false)}>Predictions</a>
          <a href="#leaderboard" onClick={() => setMobileMenuOpen(false)}>Leaderboard</a>
          <a href="#chat" onClick={() => setMobileMenuOpen(false)}>Fan Zone</a>
        </nav>
       
{authUser ? (
  <div>
    <span>Hi, {authUser.username}</span>
    <button className="login" onClick={handleLogout}>
      Logout
    </button>
  </div>
) : (
  <button
    className="login"
    onClick={() => {
      setAuthMode("login");
      setShowAuth(true);
      setAuthMessage("");
    }}
  >
    Login
  </button>
)}

      </header>

{showAuth && (
  <div className="auth-backdrop" onMouseDown={(event) => {
    if (!authLoading && event.target === event.currentTarget) setShowAuth(false);
  }}>
    <section className="auth-panel" role="dialog" aria-modal="true" aria-labelledby="auth-title" aria-busy={authLoading}>
      <button className="auth-close" type="button" aria-label="Close authentication" onClick={() => !authLoading && setShowAuth(false)} disabled={authLoading}>×</button>
      <div className="auth-brand">KRIK<span>BUZZ</span></div>
      <div className="auth-kicker">YOUR FRONT-ROW SEAT TO THE GAME</div>
      <div className="auth-heading">
        <h2 id="auth-title">
          {authMode === "login" ? "Welcome back." : "Join the action."}
        </h2>
        <p>{authMode === "login"
          ? "Sign in to predict, chat and follow every moment."
          : "Create your free account and be part of the cricket conversation."}</p>
      </div>

      <form onSubmit={handleAuthSubmit}>
      {authMode === "signup" && (
        <input
          type="text"
          name="username"
          autoComplete="username"
          aria-label="Username"
          placeholder="Username"
          required
          minLength={3}
          value={authForm.username}
          onChange={(e) =>
            setAuthForm({ ...authForm, username: e.target.value })
          }
        />
      )}

      <input
        type="email"
        name="email"
        autoComplete="email"
        aria-label="Email address"
        placeholder="Email address"
        required
        value={authForm.email}
        onChange={(e) =>
          setAuthForm({ ...authForm, email: e.target.value })
        }
      />

      <input
        type="password"
        name="password"
        autoComplete={authMode === "login" ? "current-password" : "new-password"}
        aria-label="Password"
        placeholder="Password (minimum 8 characters)"
        required
        minLength={8}
        value={authForm.password}
        onChange={(e) =>
          setAuthForm({ ...authForm, password: e.target.value })
        }
      />

      <button type="submit" className="login" disabled={authLoading}>
        {authLoading ? "Please wait…" : authMode === "login" ? "Login" : "Create Account"}
      </button>
    </form>

    <p>
      {authMode === "login"
        ? "New to Krikbuzz? "
        : "Already have an account? "}

      <button
        type="button"
        disabled={authLoading}
        onClick={() => {
          setAuthMode(authMode === "login" ? "signup" : "login");
          setAuthMessage("");
        }}
      >
        {authMode === "login" ? "Sign Up" : "Login"}
      </button>
    </p>

    {authMessage && <p className="auth-feedback" role="status" aria-live="polite">{authMessage}</p>}

    <p className="auth-terms">By continuing, you agree to use Krikbuzz Live respectfully.</p>
    </section>
  </div>
)}

      <main className="container" id="home">
        <section className="welcome">
          <div>
            <p className="eyebrow">THE GAME NEVER STOPS</p>
            <h1>Every ball.<br /><span>Every moment.</span></h1>
            <p className="subtitle">
              Your home for live cricket scores, commentary and fan action.
            </p>
          </div>
          <div className="live-tag">● LIVE CRICKET EXPERIENCE</div>
        </section>

        <section className="match-card" id="matches">
          <div className="match-top">
            <span>DEMO MATCH</span>
            <span className="live-label">● LIVE</span>
          </div>

          <p className="match-title">International T20 · Demo Match</p>

          
<div className="teams">
  <div className="team">
    <div className="team-icon">🇮🇳</div>
    <h2>IND</h2>
    <p>India</p>

    <strong>
      {match?.innings === 1
        ? `${match.runs}/${match.wickets}`
        : `${firstInningsScore.runs}/${firstInningsScore.wickets}`}
    </strong>

    <small>
      {match?.innings === 1
        ? `${match.overs} Overs`
        : `${firstInningsOvers} Overs`}
    </small>
  </div>

  <div className="versus">VS</div>

  <div className="team">
    <div className="team-icon">🇦🇺</div>
    <h2>AUS</h2>
    <p>Australia</p>

    <strong>
      {match?.innings === 2
        ? `${match.runs}/${match.wickets}`
        : "Yet to bat"}
    </strong>

    <small>
      {match?.innings === 2
        ? `${match.overs} Overs`
        : "Second innings"}
    </small>
  </div>
</div>


          
<div className="score-details">
  <div className="score-stat">
    <span>
  {match?.battingTeam || "Current"} Score
</span>
    <strong>{match ? `${match.runs}/${match.wickets}` : "Loading..."}</strong>
  </div>

  <div className="score-stat">
    <span>Overs</span>
    <strong>{match?.overs ?? "0.0"}</strong>
  </div>

  <div className="score-stat">
    <span>Run Rate</span>
    <strong>{match?.runRate ?? "0.00"}</strong>
  </div>
</div>

<div className="match-footer">
 <p>
  {match?.battingTeam || "Loading..."} batting ·{" "}
  {match?.innings === 1 ? "1st" : "2nd"} innings
</p>
  <span>WebSocket: {connection}</span>
</div>


          <p className="server-status">
            Backend: <span>{serverStatus}</span>
          </p>
        </section>

<section className="recent-over">
  <div className="section-heading">
    <div>
      <p className="eyebrow">LIVE MATCH TRACKER</p>
      <h2>Recent Deliveries</h2>
    </div>
    <span className="live-label">● LIVE</span>
  </div>

  <div className="recent-balls">
    {match?.balls?.length > 0 ? (
      match.balls.slice(-6).map((ball) => (
        <div
          key={ball.seq}
          className={`ball-result ${
            ball.wicket
              ? "wicket-ball"
              : ball.runs === 4 || ball.runs === 6
              ? "boundary-ball"
              : ""
          }`}
        >
          {ball.wicket ? "W" : ball.runs}
        </div>
      ))
    ) : (
      <p>Waiting for deliveries...</p>
    )}
  </div>

  <p className="recent-caption">
    Showing the latest 6 deliveries
  </p>
</section>


        <section className="commentary-section" id="ask-match" aria-labelledby="ask-match-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">MATCH ASSISTANT</p>
              <h2 id="ask-match-title">Ask the Match</h2>
            </div>
            <span className="live-label">AI · DATA GROUNDED</span>
          </div>
          <p>Ask about the score, batting team or highest-scoring recorded over.</p>
          <form className="chat-input-area" onSubmit={submitAskQuestion}>
            <input
              type="text"
              value={askQuestion}
              onChange={(event) => setAskQuestion(event.target.value)}
              placeholder="e.g. What is the current score?"
              aria-label="Ask a question about this match"
              maxLength={500}
              required
            />
            <button type="submit" disabled={askLoading || !askQuestion.trim()}>
              {askLoading ? "Thinking…" : "Ask"}
            </button>
          </form>
          {askAnswer && <p className="chat-feedback" role="status" aria-live="polite">{askAnswer}</p>}
        </section>

        <section className="commentary-section" id="commentary">
          <div className="section-heading">
            <div>
              <p className="eyebrow">BALL BY BALL</p>
              <h2>Live Commentary</h2>
            </div>
            <span className="live-label">● LIVE</span>
          </div>

          {commentary.length === 0 ? (
            <p>Waiting for the first delivery...</p>
          ) : (
            commentary.map((ball) => (
              <article className="commentary-card" key={ball.seq}>
                <strong>
                  {Number(ball.over) + 1}.{ball.ballInOver}
                </strong>
                <span>
                  {ball.commentary ||
                    (ball.wicket ? "WICKET!" : `${ball.runs} runs`)}
                </span>
                <small>Score update #{ball.seq}</small>
              </article>
            ))
          )}
        </section>

        
<section className="features">

  <div className="section-heading">
    <div>
      <p className="eyebrow">FAN ENGAGEMENT</p>
      <h2>Play along with every over.</h2>
    </div>
  </div>

  <div className="feature-grid">

    
<article className="feature-card" id="predictions">
  <div className="feature-icon">🎯</div>
  <h3>Predict the Next Over</h3>

  <p>How many runs will be scored in the next over?</p>

  <div className="prediction-options">
    {[
      { value: 0, label: "0–5 Runs" },
      { value: 1, label: "6–10 Runs" },
      { value: 2, label: "11+ Runs" }
    ].map(option => (
      <button
        key={option.value}
        type="button"
        className={
          predictionBucket === option.value
            ? "prediction-option selected"
            : "prediction-option"
        }
        onClick={() => setPredictionBucket(option.value)}
        disabled={hasSubmittedCurrentPrediction || predictionLoading}
      >
        {predictionBucket === option.value && "✓ "}
        {option.label}
      </button>
    ))}
  </div>

  <button
    className="login"
    onClick={submitPrediction}
    disabled={
      predictionLoading ||
      hasSubmittedCurrentPrediction ||
      !match ||
      match.legalBalls % 6 !== 0 ||
      match.legalBalls >= 120 ||
      match.wickets >= 10 ||
      match.status !== "live"
    }
  >
    {predictionLoading ? "Submitting..." : "Submit Prediction"}
  </button>

  <p>{predictionMessage}</p>

  <small>Correct: 10 points · Adjacent: 3 points</small>
</article>

    <article className="feature-card" id="leaderboard">
      <div className="feature-icon">🏆</div>
      <h3>Fan Leaderboard</h3>

      {leaderboard.length === 0 ? (
        <p>No predictions yet. Be the first!</p>
      ) : (
        <div className="leaderboard-list">
          {leaderboard.map((player, index) => (
            <div className="leaderboard-row" key={player.userId}>
              <strong>#{index + 1} {player.username}</strong>
              <span>{player.totalPoints || 0} pts</span>
            </div>
          ))}
        </div>
      )}

      <button
        className="login"
        onClick={loadLeaderboard}
      >
        Refresh Rankings
      </button>
    </article>

    <article className="feature-card" id="chat">
      <div className="feature-icon">💬</div>
      <h3>Fan Zone</h3>
      <p>Join the conversation and share your match reactions.</p>
    </article>

  </div>
</section>

{authUser?.role === "admin" && (
  <section className="admin-dashboard">
    <div className="admin-header">
      <div>
        <h2>Admin Dashboard</h2>
        <p>Manage the live cricket match.</p>
      </div>
      <span className="admin-label">ADMIN</span>
    </div>

    <div className="admin-match-info">
      <div>
        <span>Match Status</span>
        <strong>
          {match?.simulatorPaused ? "Paused" : match?.status || "Loading"}
        </strong>
      </div>

      <div>
        <span>Current Score</span>
        <strong>
          {match ? `${match.runs}/${match.wickets}` : "--"}
        </strong>
      </div>
    </div>

    <div className="admin-actions">
      <button
        onClick={() => controlMatch("pause")}
        disabled={adminLoading || match?.simulatorPaused}
      >
        Pause Match
      </button>

      <button
        onClick={() => controlMatch("resume")}
        disabled={adminLoading || !match?.simulatorPaused}
      >
        Resume Match
      </button>

      <button
        className="reset-button"
        onClick={() => controlMatch("reset")}
        disabled={adminLoading}
      >
        Reset Match
      </button>
    </div>

    {adminLoading && <p>Processing request...</p>}

    {adminMessage && (
      <p className="admin-feedback">{adminMessage}</p>
    )}
  </section>
)}


<section className="fan-chat">

  {/* Chat Header */}
  <div className="chat-header">
    <div>
      <h2>Fan Zone Live Chat</h2>
      <p>Discuss every delivery with other cricket fans.</p>
    </div>

    <div>
      <span className="live-indicator">● LIVE</span>

      {authUser?.role === "admin" && (
        <button
          className="clear-chat-button"
          onClick={clearAllChat}
        >
          Clear All Chat
        </button>
      )}
    </div>
  </div>

  {/* Chat Messages */}
  <div className="chat-messages">
    {chatMessages.length === 0 ? (
      <p className="chat-empty">
        No messages yet. Be the first to start the conversation!
      </p>
    ) : (
      chatMessages.map((message, index) => (
        <div
          className="chat-message"
          key={message.id ?? index}
        >
          <div className="chat-avatar">
            {message.username?.charAt(0).toUpperCase()}
          </div>

          <div className="chat-message-content">
            <strong>{message.username}</strong>

            <p>{message.content}</p>

            <small>
              {message.createdAt
                ? new Date(
                    message.createdAt.endsWith("Z")
                      ? message.createdAt
                      : message.createdAt.replace(" ", "T") + "Z"
                  ).toLocaleTimeString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: true
                  })
                : ""}
            </small>

            {authUser?.role === "admin" && (
              <button
                className="delete-chat-button"
                onClick={() => deleteChatMessage(message.id)}
              >
                Delete
              </button>
            )}
          </div>
        </div>
      ))
    )}
  </div>

  {/* Chat Input */}
  <div className="chat-input-area">
    <input
      type="text"
      placeholder={
        authUser
          ? "Type your message..."
          : "Login to join the conversation"
      }
      value={chatInput}
      onChange={(e) => setChatInput(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") sendChatMessage();
      }}
      maxLength={300}
      disabled={!authUser}
    />

    <button
      onClick={sendChatMessage}
      disabled={!authUser || !chatInput.trim()}
    >
      Send
    </button>
  </div>

  {chatMessage && (
    <p className="chat-feedback">{chatMessage}</p>
  )}

  {adminMessage && (
    <p className="chat-feedback">{adminMessage}</p>
  )}

</section>

<footer>
  <div className="logo">KRIK<span>BUZZ</span></div>
  <p>Built for cricket fans, by cricket fans.</p>
</footer>
</main>
</div>
);
}

export default App;
