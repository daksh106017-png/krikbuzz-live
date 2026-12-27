
import { useEffect, useState, useRef } from "react";
import "./App.css";
import { apiUrl, webSocketUrl } from "./api.js";

function App() {
  const [serverStatus, setServerStatus] = useState("Checking...");
  const [match, setMatch] = useState(null);
  const [commentary, setCommentary] = useState([]);
  const [connection, setConnection] = useState("Connecting...");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

const initialResetToken = new URLSearchParams(window.location.search).get("resetToken") || "";
const [authMode, setAuthMode] = useState(initialResetToken ? "reset-password" : "login");
const [showAuth, setShowAuth] = useState(Boolean(initialResetToken));
const [passwordResetToken, setPasswordResetToken] = useState(initialResetToken);
const [confirmPassword, setConfirmPassword] = useState("");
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
      const response = await fetch(apiUrl("/api/chat/history"));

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
const [aiInsight, setAiInsight] = useState(null);
const [aiInsightLoading, setAiInsightLoading] = useState(false);
const [aiInsightError, setAiInsightError] = useState("");
const [liveMatches, setLiveMatches] = useState([]);
const [liveMatchesCount, setLiveMatchesCount] = useState(0);
const [liveMatchesError, setLiveMatchesError] = useState("");
async function handleAuthSubmit(event) {
  event.preventDefault();
  if (authLoading) return;
  if (authMode === "reset-password" && authForm.password !== confirmPassword) {
    setAuthMessage("The passwords do not match.");
    return;
  }
  setAuthLoading(true);
  setAuthMessage("Please wait...");
  try {
    const endpoint = authMode === "signup" ? "signup"
      : authMode === "forgot-password" ? "forgot-password"
      : authMode === "reset-password" ? "reset-password" : "login";
    const body = authMode === "reset-password"
      ? { token: passwordResetToken, password: authForm.password }
      : authMode === "forgot-password" ? { email: authForm.email }
      : authForm;
    const response = await fetch(apiUrl(`/api/auth/${endpoint}`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || data.message || "Request failed");
    if (authMode === "forgot-password") {
      setAuthMessage(data.message);
      return;
    }
    if (authMode === "reset-password") {
      setAuthMessage(data.message);
      setPasswordResetToken("");
      setConfirmPassword("");
      setAuthForm({ username: "", email: "", password: "" });
      setAuthMode("login");
      window.history.replaceState({}, "", window.location.pathname + window.location.hash);
      return;
    }
    localStorage.setItem("krikbuzz_token", data.token);
    setAuthUser(data.user);
    setAuthMessage(data.message);
    setShowAuth(false);
    setAuthForm({ username: "", email: "", password: "" });
    setConfirmPassword("");
  } catch (error) {
    setAuthMessage(error.message);
  } finally {
    setAuthLoading(false);
  }
}

async function loadLiveMatches() {
  try {
    const response = await fetch(apiUrl("/api/matches/live"), { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load live matches");
    const data = await response.json();
    setLiveMatches(data.matches || []);
    setLiveMatchesCount(Number(data.count) || 0);
    setLiveMatchesError("");
  } catch (error) {
    setLiveMatchesError("Live match information is temporarily unavailable.");
  }
}

function handleLogout() {
  localStorage.removeItem("krikbuzz_token");
  setAuthUser(null);
  setAuthMessage("You have logged out.");
}

function sendChatMessage() {
  if (!authUser) {
    setChatMessage("Please log in to join the Fan Zone conversation.");
    setAuthMode("login");
    setShowAuth(true);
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
    const response = await fetch(apiUrl(`/api/admin/chat/${messageId}`), {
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
    const response = await fetch(apiUrl("/api/admin/chat"), {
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
    const response = await fetch(apiUrl("/api/matches/demo/ask"), {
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
    const currentOver = Math.floor(match.legalBalls / 6) + (match.legalBalls % 6 === 0 ? 1 : 2);

    const response = await fetch(apiUrl(`/api/matches/${match.id}/predictions`),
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
    const response = await fetch(apiUrl("/api/matches/demo/leaderboard"));

    if (!response.ok) {
      throw new Error("Leaderboard unavailable");
    }

    const data = await response.json();
    setLeaderboard(data.leaderboard || []);

  } catch (error) {
    console.error("Leaderboard error:", error);
  }
}

async function loadAiInsight() {
  if (aiInsightLoading) return;
  setAiInsightLoading(true);
  setAiInsightError("");

  try {
    const response = await fetch(apiUrl("/api/matches/demo/ai-insights"), {
      method: "POST",
      headers: { "Content-Type": "application/json" }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "AI match analysis is unavailable.");
    setAiInsight(data);
  } catch (error) {
    setAiInsightError(error.message || "Could not generate an AI insight.");
  } finally {
    setAiInsightLoading(false);
  }
}

async function loadMyPrediction() {
  const token = localStorage.getItem("krikbuzz_token");

  if (!token || !match) return;

  try {
    const response = await fetch(apiUrl(`/api/matches/${match.id}/predictions/me`),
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
      setPredictionSubmittedKey(`${match.innings}:${Math.floor(match.legalBalls / 6) + (match.legalBalls % 6 === 0 ? 1 : 2)}`);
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
      "Are you sure you want to start a new demo match? Previous ball history will be retained."
    );

    if (!confirmed) return;
  }

  try {
    setAdminLoading(true);
    setAdminMessage("");

    const response = await fetch(apiUrl(`/api/admin/match/${action}`), {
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

    setMatch((previous) => ({
      ...(previous || {}),
      ...data.match,
      balls: action === "reset" ? [] : (previous?.balls || [])
    }));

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
  loadLiveMatches();
  const interval = setInterval(loadLiveMatches, 10000);
  return () => clearInterval(interval);
}, []);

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
      const response = await fetch(apiUrl("/api/auth/me"), {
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
      const snapshotResponse = await fetch(apiUrl("/api/matches/demo/snapshot"),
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

      



     const token = localStorage.getItem("krikbuzz_token");
     let ticket = null;

     if (token) {
       const ticketResponse = await fetch(apiUrl("/api/auth/ws-ticket"), {
         method: "POST",
         headers: { Authorization: `Bearer ${token}` }
       });
       if (!ticketResponse.ok) {
         throw new Error("Could not securely connect your account to live chat. Please log in again.");
       }
       const ticketData = await ticketResponse.json();
       ticket = ticketData.ticket;
       if (!ticket) throw new Error("The server did not issue a live connection ticket.");
     }

     if (cancelled) return;

const socketUrl = webSocketUrl(currentMatch.id, lastSeq, ticket);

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

if (data.type === "match_reset") {
  lastSeq = 0;
  setMatch({ ...data.match, balls: [] });
  setCommentary([]);
  setPredictionBucket(0);
  setPredictionMessage("");
  setPredictionSubmittedKey(null);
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
  const upcomingPredictionOver = match
    ? Math.floor(match.legalBalls / 6) + (match.legalBalls % 6 === 0 ? 1 : 2)
    : null;
  const currentPredictionKey = match
    ? `${match.innings}:${upcomingPredictionOver}`
    : null;
  const hasSubmittedCurrentPrediction = predictionSubmittedKey === currentPredictionKey;

  const currentInningsBalls = (match?.balls || []).filter(
    (ball) => Number(ball.innings) === Number(match?.innings)
  );
  const recentInningsBalls = currentInningsBalls.slice(-6);
  const recentRuns = recentInningsBalls.reduce(
    (total, ball) => total + (Number(ball.runs) || 0), 0
  );
  const recentWickets = recentInningsBalls.filter((ball) => ball.wicket).length;
  const recentBoundaries = recentInningsBalls.filter(
    (ball) => Number(ball.runs) === 4 || Number(ball.runs) === 6
  ).length;
  const scoringPulse = recentInningsBalls.length === 0
    ? "Waiting for deliveries"
    : recentRuns >= 9
      ? "Scoring momentum is building"
      : recentRuns <= 3
        ? "A quiet scoring phase"
        : "A steady scoring phase";
  const wicketPulse = recentWickets > 0
    ? `${recentWickets} wicket${recentWickets > 1 ? "s" : ""} in the last ${recentInningsBalls.length} deliveries`
    : "No recent wicket";
  const boundaryPulse = recentBoundaries > 0
    ? `${recentBoundaries} boundary${recentBoundaries > 1 ? "s" : ""} in the last ${recentInningsBalls.length} deliveries`
    : "No boundary in the latest deliveries";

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
        const response = await fetch(apiUrl(`/api/matches/${match.id}/predictions/me`),
          { headers: { Authorization: `Bearer ${token}` } }
        );
        if (!response.ok) throw new Error("Could not load saved prediction");
        const data = await response.json();
        if (cancelled) return;

        if (data.prediction !== null && data.prediction !== undefined) {
          setPredictionBucket(Number(data.prediction));
          const savedOver = Number(data.over || upcomingPredictionOver);
          const savedInnings = Number(data.innings || match.innings);
          setPredictionSubmittedKey(`${savedInnings}:${savedOver}`);
          setPredictionMessage(`Prediction already submitted for over ${savedOver}.`);
        }
      } catch (error) {
        if (!cancelled) console.error("Saved prediction error:", error);
      }
    }

    restorePredictionForCurrentOver();
    return () => { cancelled = true; };
  }, [currentPredictionKey, match?.id, authUser?.id]);

  const firstInningsBalls = (match?.balls || []).filter(ball => ball.innings === 1);
  const battingRoster = match?.battingTeam === "India"
    ? ["Rohit Sharma", "Shubman Gill", "Virat Kohli", "Suryakumar Yadav", "Hardik Pandya", "Ravindra Jadeja", "KL Rahul", "Axar Patel", "Jasprit Bumrah", "Kuldeep Yadav", "Mohammed Siraj"]
    : ["Travis Head", "David Warner", "Mitchell Marsh", "Steve Smith", "Glenn Maxwell", "Marcus Stoinis", "Alex Carey", "Pat Cummins", "Mitchell Starc", "Adam Zampa", "Josh Hazlewood"];
  const bowlingRoster = match?.battingTeam === "India"
    ? ["Pat Cummins", "Mitchell Starc", "Adam Zampa", "Josh Hazlewood", "Glenn Maxwell"]
    : ["Jasprit Bumrah", "Mohammed Siraj", "Kuldeep Yadav", "Ravindra Jadeja", "Hardik Pandya"];
  const battingCard = battingRoster.map((name) => ({
    name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false
  }));
  const bowlingCard = bowlingRoster.map((name) => ({
    name, balls: 0, runs: 0, wickets: 0
  }));
  let strikerIndex = 0;
  let nonStrikerIndex = 1;
  let nextBatterIndex = 2;
  currentInningsBalls.forEach((ball) => {
    const batter = battingCard[Math.min(strikerIndex, battingCard.length - 1)];
    const bowlerIndex = Math.floor(Number(ball.over || 0)) % bowlingCard.length;
    const bowler = bowlingCard[bowlerIndex];
    const runs = Number(ball.runs) || 0;
    batter.runs += runs;
    if (ball.legal !== false) batter.balls += 1;
    if (runs === 4) batter.fours += 1;
    if (runs === 6) batter.sixes += 1;
    if (ball.wicket) {
      batter.out = true;
      bowler.wickets += 1;
      strikerIndex = Math.min(nextBatterIndex, battingCard.length - 1);
      nextBatterIndex += 1;
    }
    if (runs % 2 === 1) {
      [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
    }
    if (Number(ball.ballInOver) === 6) {
      [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
    }
    if (ball.legal !== false) bowler.balls += 1;
    bowler.runs += runs;
  });
  const currentBatters = match?.wickets >= 10 || match?.legalBalls >= 120 ? [] : [
    battingCard[Math.min(strikerIndex, battingCard.length - 1)],
    battingCard[Math.min(nonStrikerIndex, battingCard.length - 1)]
  ];
  const currentBowler = currentInningsBalls.length
    ? bowlingCard[Math.floor(Number(currentInningsBalls[currentInningsBalls.length - 1].over || 0)) % bowlingCard.length]
    : null;
  const lastWicketIndex = currentInningsBalls.map((ball) => Boolean(ball.wicket)).lastIndexOf(true);
  const currentPartnershipBalls = currentInningsBalls.slice(lastWicketIndex + 1);
  const currentPartnershipRuns = currentPartnershipBalls.reduce(
    (total, ball) => total + (Number(ball.runs) || 0), 0
  );
  const currentPartnershipLegalBalls = currentPartnershipBalls.filter(
    (ball) => ball.legal !== false
  ).length;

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
          <a href="#fan-chat-room" onClick={() => setMobileMenuOpen(false)}>Fan Zone</a>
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
          {authMode === "login" ? "Welcome back."
            : authMode === "signup" ? "Join the action."
            : authMode === "forgot-password" ? "Forgot your password?"
            : "Create a new password."}
        </h2>
        <p>{authMode === "login"
          ? "Sign in to predict, chat and follow every moment."
          : authMode === "signup"
            ? "Create your account and join the live cricket conversation."
            : authMode === "forgot-password"
              ? "Enter your registered email and we’ll send you a secure reset link."
              : "Choose a new password for your Krikbuzz account."}</p>
      </div>
      <form onSubmit={handleAuthSubmit}>
        {authMode === "signup" && (
          <input type="text" name="username" autoComplete="username" aria-label="Username"
            placeholder="Username" required minLength={3} value={authForm.username}
            onChange={(e) => setAuthForm({ ...authForm, username: e.target.value })} />
        )}
        {authMode !== "reset-password" && (
          <input type="email" name="email" autoComplete="email" aria-label="Email address"
            placeholder="Email address" required value={authForm.email}
            onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} />
        )}
        {authMode !== "forgot-password" && (
          <input type="password" name="password"
            autoComplete={authMode === "login" ? "current-password" : "new-password"}
            aria-label="Password"
            placeholder={authMode === "reset-password" ? "New password (minimum 8 characters)" : "Password (minimum 8 characters)"}
            required minLength={8} value={authForm.password}
            onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} />
        )}
        {authMode === "reset-password" && (
          <input type="password" name="confirmPassword" autoComplete="new-password"
            aria-label="Confirm new password" placeholder="Confirm new password"
            required minLength={8} value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)} />
        )}
        <button type="submit" className="login" disabled={authLoading}>
          {authLoading ? "Please wait…"
            : authMode === "login" ? "Login"
            : authMode === "signup" ? "Create Account"
            : authMode === "forgot-password" ? "Send Reset Link" : "Save New Password"}
        </button>
      </form>
      {authMode === "login" && (
        <>
          <p className="auth-secondary">Forgot your password? <button type="button" disabled={authLoading}
            onClick={() => { setAuthMode("forgot-password"); setAuthMessage(""); setAuthForm({ username: "", email: authForm.email, password: "" }); }}>Reset it</button></p>
          <p>New to Krikbuzz? <button type="button" disabled={authLoading}
            onClick={() => { setAuthMode("signup"); setAuthMessage(""); }}>Sign Up</button></p>
        </>
      )}
      {authMode === "signup" && (
        <p>Already have an account? <button type="button" disabled={authLoading}
          onClick={() => { setAuthMode("login"); setAuthMessage(""); }}>Login</button></p>
      )}
      {(authMode === "forgot-password" || authMode === "reset-password") && (
        <p><button type="button" disabled={authLoading}
          onClick={() => { setAuthMode("login"); setAuthMessage(""); setPasswordResetToken(""); setConfirmPassword(""); window.history.replaceState({}, "", window.location.pathname + window.location.hash); }}>Back to Login</button></p>
      )}
      {authMessage && <p className="auth-feedback" role="status" aria-live="polite">{authMessage}</p>}
      <p className="auth-terms">By continuing, you agree to use Krikbuzz Live respectfully.</p>
    </section>
  </div>
)}

      <main className="container" id="home">
        <section className="welcome">
          <div>
            <p className="eyebrow">CRICKET. ZERO MISSED MOMENTS.</p>
            <h1>Feel the game.<br /><span>Ball by ball.</span></h1>
            <p className="subtitle">
              Explore a live-style demo score, ball-by-ball commentary and fan action.
            </p>
          </div>
          <div className="live-tag">● INTERACTIVE DEMO EXPERIENCE</div>
        </section>

        <section className="live-matches-overview" aria-labelledby="live-matches-title">
          <div className="live-matches-heading">
            <div><p className="eyebrow">MATCH CENTRE</p><h2 id="live-matches-title">Demo Match Status</h2></div>
            <div className="live-match-count">
              <strong>{liveMatchesCount}</strong>
              <span>{liveMatchesCount === 1 ? "DEMO MATCH" : "DEMO MATCHES"}</span>
            </div>
          </div>
          {liveMatchesError ? <p className="live-matches-empty">{liveMatchesError}</p>
            : liveMatches.length ? (
              <div className="live-match-list">
                {liveMatches.map((item) => (
                  <article className="live-match-item" key={item.id}>
                    <div><span className="live-match-status">● DEMO</span><h3>{item.team1} <span>vs</span> {item.team2}</h3></div>
                    <time dateTime={item.createdAt}>Match date · {new Date(item.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</time>
                  </article>
                ))}
              </div>
            ) : <p className="live-matches-empty">The demo match is not running right now. Check back soon.</p>}
        </section>


        <section className="match-card" id="matches">
          <div className="match-top">
            <span>DEMO MATCH</span>
            <span className="live-label">● SIMULATED</span>
          </div>

          <p className="match-title live-moment-title" aria-live="polite">
            {match?.status === "completed"
              ? (match.innings === 2 && match.runs >= firstInningsScore.runs + 1
                  ? `${match.team2} WIN! Chase completed.`
                  : match.runs === firstInningsScore.runs
                    ? "MATCH TIED! What a contest."
                    : `${match.team1} WIN! The target was defended.`)
              : (match?.innings === 2 && match.runs >= firstInningsScore.runs + 1
                  ? `${match.team2} WIN! Target chased down.`
                  : match?.balls?.length
                    ? `${match.balls[match.balls.length - 1].over}.${match.balls[match.balls.length - 1].ballInOver} · ${match.battingTeam} ${match.runs}/${match.wickets} — ${match.balls[match.balls.length - 1].commentary || (match.balls[match.balls.length - 1].wicket ? "Wicket!" : `${match.balls[match.balls.length - 1].runs} run${match.balls[match.balls.length - 1].runs === 1 ? "" : "s"} scored.`)}`
                    : "THE MATCH IS LIVE · EVERY BALL COUNTS")}
          </p>

          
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

<section className="demo-scorecard" aria-labelledby="demo-scorecard-title">
  <div className="scorecard-heading">
    <div>
      <p className="eyebrow">DEMO PLAYER STATS</p>
      <h3 id="demo-scorecard-title">Live Scorecard</h3>
    </div>
    <span className="scorecard-note">Simulated players &amp; scores</span>
  </div>
  <div className="scorecard-table-wrap">
    <table className="scorecard-table">
      <thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead>
      <tbody>
        {battingCard.filter((player) => player.balls > 0 || player.out || currentBatters.some((item) => item.name === player.name)).map((player) => (
          <tr key={player.name}>
            <td><strong>{player.name}</strong><small>{player.out ? "Out" : currentBatters[0]?.name === player.name ? "On strike" : currentBatters[1]?.name === player.name ? "Non-striker" : "Not out"}</small></td>
            <td>{player.runs}</td><td>{player.balls}</td><td>{player.fours}</td><td>{player.sixes}</td>
            <td>{player.balls ? (player.runs / player.balls * 100).toFixed(1) : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
  <div className="scorecard-current">
    <span>At crease</span>
    <strong>{currentBatters.length ? currentBatters.map((player, index) => `${player.name} (${player.runs} off ${player.balls})${index === 0 ? " *" : ""}`).join("  ·  ") : "Innings complete"}</strong>
    <span>Current bowler</span>
    <strong>{currentBowler ? `${currentBowler.name} · ${Math.floor(currentBowler.balls / 6)}.${currentBowler.balls % 6} overs · ${currentBowler.runs} runs · ${currentBowler.wickets} wickets` : "Waiting for first delivery"}</strong>
  </div>
  <div className="scorecard-current-partnership">
    <span>Current partnership</span>
    <strong>{currentPartnershipRuns} runs · {currentPartnershipLegalBalls} balls</strong>
  </div>
  <div className="scorecard-table-wrap">
    <table className="scorecard-table bowling-table">
      <thead><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th><th>Eco</th></tr></thead>
      <tbody>
        {bowlingCard.filter((player) => player.balls > 0 || (currentBowler && player.name === currentBowler.name)).map((player) => (
          <tr key={player.name}><td><strong>{player.name}</strong></td>
            <td>{Math.floor(player.balls / 6)}.{player.balls % 6}</td><td>{player.runs}</td><td>{player.wickets}</td>
            <td>{player.balls ? (player.runs / (player.balls / 6)).toFixed(2) : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
  <p className="scorecard-disclaimer">This is a simulated demo lineup using sample player names. Player figures are calculated from simulated deliveries and are not real-world match statistics.</p>
</section>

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

        <section className="match-pulse" aria-labelledby="match-pulse-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">READ THE GAME</p>
              <h2 id="match-pulse-title">Live Match Pulse</h2>
            </div>
            <span className="pulse-updated">Updates with every ball</span>
          </div>
          <div className="pulse-grid">
            <article className="pulse-card pulse-main">
              <span className="pulse-label">SCORING MOMENTUM</span>
              <strong>{scoringPulse}</strong>
              <p>{recentRuns} runs from the latest {recentInningsBalls.length} deliveries.</p>
            </article>
            <article className="pulse-card">
              <span className="pulse-label">CURRENT RUN RATE</span>
              <strong>{match?.runRate ?? "—"}</strong>
              <p>Runs per over in this innings.</p>
            </article>
            <article className="pulse-card">
              <span className="pulse-label">WICKET WATCH</span>
              <strong>{wicketPulse}</strong>
              <p>{match ? `${match.wickets} wickets down in innings ${match.innings}.` : "Waiting for match data."}</p>
            </article>
            <article className="pulse-card">
              <span className="pulse-label">BOUNDARY COUNT</span>
              <strong>{boundaryPulse}</strong>
              <p>Based on the latest deliveries received.</p>
            </article>
          </div>
          <p className="pulse-note">These are live statistical signals from the demo match, not predictions or external AI-generated commentary.</p>
        </section>

        <section className="ai-analyst" aria-labelledby="ai-analyst-title">
          <div className="ai-analyst-header">
            <div>
              <p className="eyebrow">OPENAI-POWERED ANALYSIS</p>
              <h2 id="ai-analyst-title">AI Match Analyst</h2>
              <p>Get a concise reading of the match situation, recent momentum and what to watch next.</p>
            </div>
            <button type="button" className="ai-generate-button" onClick={loadAiInsight} disabled={aiInsightLoading || !match}>
              {aiInsightLoading ? "Analysing..." : aiInsight ? "Refresh AI insight" : "Generate AI insight"}
            </button>
          </div>
          {aiInsightLoading && <p className="ai-status">The analyst is reviewing the latest score and ball-by-ball data...</p>}
          {aiInsightError && <p className="ai-error" role="alert">{aiInsightError}</p>}
          {aiInsight && (
            <div className="ai-insight-result" aria-live="polite">
              <p>{aiInsight.insight}</p>
              <small>Generated for {aiInsight.snapshot?.battingTeam || "the batting side"} · {aiInsight.snapshot?.score || "score unavailable"} · {aiInsight.snapshot?.overs || "overs unavailable"} overs</small>
            </div>
          )}
          {aiInsight && aiInsight.snapshot?.lastBallSeq !== (match?.balls?.length ? match.balls[match.balls.length - 1].seq : 0) && (
            <p className="ai-status">New deliveries have arrived since this analysis. Refresh to analyse the latest score.</p>
          )}
          <p className="ai-disclaimer">AI analysis is based only on the simulated match data available to Krikbuzz Live. It is not a live sports feed or a guaranteed prediction.</p>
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
  <p>Ask about the score, players, partnerships, bowling figures and match momentum.</p>
  <div className="ask-suggestions" aria-label="Suggested match questions">
    {[
      "What is the current score?", "Who is the top scorer?", "Who is the best bowler?",
      "Who is batting right now?", "Who is bowling right now?", "What is the current run rate?",
      "How is the current partnership going?", "How many fours and sixes have been hit?",
      "What was the first innings score?", "Which over had the most runs?",
      "How many runs came in the latest over?", "What is the match situation?"
    ].map((question) => (
      <button key={question} type="button" className="ask-suggestion"
        onClick={() => setAskQuestion(question)}>{question}</button>
    ))}
  </div>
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
                <strong className="commentary-over">{Number(ball.over) + 1}.{ball.ballInOver}</strong>
                <span className="commentary-event">{ball.wicket ? "WICKET" : ball.runs === 6 ? "SIX" : ball.runs === 4 ? "FOUR" : `${ball.runs} RUN${ball.runs === 1 ? "" : "S"}`}</span>
                <p className="commentary-text">{ball.commentary || (ball.wicket ? "A wicket falls!" : `${ball.runs} runs added to the total.`)}</p>
                <small>{ball.battingTeam} · {ball.innings === 1 ? "1st" : "2nd"} innings · Delivery #{ball.seq}</small>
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

  <p>Predict the upcoming over's runs. You can join before that over begins.</p>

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

    <article className="feature-card fan-zone-card" id="fan-zone-card">
      <div className="feature-icon">💬</div>
      <h3>Fan Zone</h3>
      <p>Follow the live conversation, react to every over and talk cricket with other fans.</p>
      <div className="fan-zone-stats">
        <span><strong>{chatMessages.length}</strong> recent messages</span>
        <span>Live match discussion</span>
      </div>
      {chatMessages.length > 0 && (
        <p className="fan-zone-latest">
          Latest: <strong>{chatMessages[chatMessages.length - 1].username}</strong> — {chatMessages[chatMessages.length - 1].content}
        </p>
      )}
      <button
        type="button"
        className="fan-zone-cta"
        onClick={() => document.getElementById("fan-chat-room")?.scrollIntoView({ behavior: "smooth", block: "start" })}
      >
        Open Fan Zone <span aria-hidden="true">→</span>
      </button>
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


<section className="fan-chat" id="fan-chat-room">

  {/* Chat Header */}
  <div className="chat-header">
    <div>
      <h2>Fan Zone Live Chat</h2>
      <p>Discuss every delivery with other cricket fans.</p>
      <p className="chat-identity">
        {authUser
          ? <>Chatting as <strong>{authUser.username}</strong></>
          : "You can follow the conversation, but must log in to send messages."}
      </p>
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
  {authUser ? (
    <div className="chat-input-area">
      <input
        type="text"
        placeholder="Share your match reaction..."
        value={chatInput}
        onChange={(e) => setChatInput(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") sendChatMessage();
        }}
        maxLength={300}
        aria-label="Chat message"
      />
      <button onClick={sendChatMessage} disabled={!chatInput.trim()}>
        Send
      </button>
    </div>
  ) : (
    <div className="chat-login-gate">
      <div>
        <strong>Join the conversation</strong>
        <p>Log in to send messages and take part in the live fan discussion.</p>
      </div>
      <button
        type="button"
        className="login"
        onClick={() => {
          setAuthMode("login");
          setAuthMessage("");
          setShowAuth(true);
        }}
      >
        Login to chat
      </button>
    </div>
  )}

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
