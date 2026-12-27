
import db from "../config/database.js";
import matchEvents from "../utils/matchEvents.js";
import { generateBallCommentary } from "../services/aiService.js";

const outcomes = [
  { runs: 0, wicket: false },
  { runs: 1, wicket: false },
  { runs: 2, wicket: false },
  { runs: 3, wicket: false },
  { runs: 4, wicket: false },
  { runs: 6, wicket: false },
  { runs: 0, wicket: true }
];

let simulatorInterval = null;
let simulatorPaused = false;

function getCommentary(ball) {
  if (ball.wicket) return "OUT! A wicket falls!";
  if (ball.runs === 6) return "SIX! What a massive hit!";
  if (ball.runs === 4) return "FOUR! Beautiful boundary!";
  if (ball.runs === 0) return "Dot ball. Good delivery!";
  return `${ball.runs} run${ball.runs > 1 ? "s" : ""} taken.`;
}

function getMatchData() {
  const match = db.prepare(
    "SELECT * FROM matches WHERE id = ?"
  ).get("demo");

  if (!match) return null;

  const overs =
    `${Math.floor(match.legal_balls / 6)}.${match.legal_balls % 6}`;

  const runRate = match.legal_balls === 0
    ? "0.00"
    : (match.runs / (match.legal_balls / 6)).toFixed(2);

  return {
    id: match.id,
    team1: match.team1,
    team2: match.team2,
    status: match.status,
    innings: match.innings,
    battingTeam: match.batting_team,
    runs: match.runs,
    wickets: match.wickets,
    legalBalls: match.legal_balls,
    cycle: match.cycle,
    overs,
    runRate,
    simulatorPaused
  };
}

function getBallsSince(since = 0) {
  return db.prepare(`
    SELECT * FROM balls
    WHERE match_id = ? AND seq > ?
    ORDER BY seq ASC
  `).all("demo", since).map(ball => ({
    type: "ball",
    seq: ball.seq,
    innings: ball.innings,
    over: ball.over_number,
    ballInOver: ball.ball_in_over,
    runs: ball.runs,
    wicket: Boolean(ball.wicket),
    legal: Boolean(ball.legal),
    battingTeam: ball.batting_team,
    cycle: ball.cycle,
    commentary: ball.commentary
  }));
}

function settleOver(innings, overNumber, cycle) {
  const result = db.prepare(`
    SELECT COALESCE(SUM(runs), 0) AS totalRuns
    FROM balls
    WHERE match_id = ?
      AND innings = ?
      AND over_number = ?
      AND cycle = ?
  `).get("demo", innings, overNumber, cycle);

  const totalRuns = result.totalRuns;

  const actualBucket =
    totalRuns <= 5 ? 0 :
    totalRuns <= 10 ? 1 : 2;

  const predictions = db.prepare(`
    SELECT id, bucket
    FROM predictions
    WHERE match_id = ?
      AND innings = ?
      AND over_number = ?
  `).all("demo", innings, overNumber + 1);

  const updatePoints = db.prepare(`
    UPDATE predictions SET points = ? WHERE id = ?
  `);

  for (const prediction of predictions) {
    const difference = Math.abs(
      prediction.bucket - actualBucket
    );

    const points =
      difference === 0 ? 10 :
      difference === 1 ? 3 : 0;

    updatePoints.run(points, prediction.id);
  }

  console.log(
    `Over ${overNumber + 1} completed: ${totalRuns} runs. Predictions scored.`
  );
}

function generateBall() {
  let match = getMatchData();

  if (!match || simulatorPaused) return null;

  // Start a fresh cycle automatically after a completed match, retaining history.
  if (match.status === "completed") {
    db.prepare("DELETE FROM predictions WHERE match_id = ?").run("demo");
    db.prepare(`
      UPDATE matches SET status = 'live', innings = 1, batting_team = team1,
        runs = 0, wickets = 0, legal_balls = 0, cycle = cycle + 1,
        created_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run("demo");
    matchEvents.emit("update", { type: "match_control", action: "new_match", match: getMatchData() });
    match = getMatchData();
  }
  if (match.status !== "live") return null;

  if ((match.wickets >= 10 || match.legalBalls >= 120) && match.innings === 1) {
    db.prepare(`
      UPDATE matches
      SET innings = 2,
          batting_team = team2,
          runs = 0,
          wickets = 0,
          legal_balls = 0
      WHERE id = ?
    `).run("demo");

    console.log("First innings completed. Second innings started.");
    matchEvents.emit("update", {
      type: "match_control",
      action: "innings_changed",
      match: getMatchData()
    });
    return null;
  }

  if ((match.wickets >= 10 || match.legalBalls >= 120) && match.innings === 2) {
    db.prepare(`
      UPDATE matches SET status = 'completed' WHERE id = ?
    `).run("demo");

    console.log("Match completed!");
    matchEvents.emit("update", {
      type: "match_control",
      action: "completed",
      match: getMatchData()
    });
    return null;
  }

  const outcome = outcomes[
    Math.floor(Math.random() * outcomes.length)
  ];

  const ball = {
    type: "ball",
    seq: db.prepare("SELECT last_seq + 1 AS nextSeq FROM match_counters WHERE match_id = ?").get("demo").nextSeq,
    innings: match.innings,
    over: Math.floor(match.legalBalls / 6),
    ballInOver: (match.legalBalls % 6) + 1,
    runs: outcome.runs,
    wicket: outcome.wicket && match.wickets < 10,
    legal: true,
    battingTeam: match.battingTeam,
    cycle: match.cycle
  };

  ball.commentary = getCommentary(ball);

  const saveBall = db.transaction(() => {
    db.prepare("UPDATE match_counters SET last_seq = ? WHERE match_id = ?").run(ball.seq, "demo");
    db.prepare(`
      INSERT INTO balls
      (match_id, seq, innings, over_number, ball_in_over,
       runs, wicket, legal, batting_team, cycle, commentary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      "demo",
      ball.seq,
      ball.innings,
      ball.over,
      ball.ballInOver,
      ball.runs,
      ball.wicket ? 1 : 0,
      1,
      ball.battingTeam,
      ball.cycle,
      ball.commentary
    );

    db.prepare(`
      UPDATE matches
      SET runs = runs + ?,
          wickets = wickets + ?,
          legal_balls = legal_balls + 1
      WHERE id = ?
    `).run(ball.runs, ball.wicket ? 1 : 0, "demo");

    const inningsEnded =
      match.wickets + (ball.wicket ? 1 : 0) >= 10;

    if (ball.ballInOver === 6 || inningsEnded) {
      settleOver(ball.innings, ball.over, ball.cycle);
    }
  });

  saveBall();

  // End a chase immediately when the target is crossed, or when the innings ends.
  const updatedMatch = getMatchData();
  if (updatedMatch.innings === 2) {
    const firstInnings = db.prepare(`
      SELECT COALESCE(SUM(runs), 0) AS totalRuns
      FROM balls WHERE match_id = ? AND innings = 1 AND cycle = ?
    `).get("demo", match.cycle);
    const target = firstInnings.totalRuns + 1;
    const chaseComplete = updatedMatch.runs >= target;
    const inningsComplete = updatedMatch.wickets >= 10 || updatedMatch.legalBalls >= 120;

    if (chaseComplete || inningsComplete) {
      db.prepare("UPDATE matches SET status = 'completed' WHERE id = ?").run("demo");
      const resultMatch = getMatchData();
      console.log(chaseComplete ? "Chase completed. Match won!" : "Second innings completed.");
      matchEvents.emit("update", {
        type: "match_control",
        action: "completed",
        match: resultMatch
      });
    }
  }

  return ball;
}

// Admin: pause match
function pauseSimulator() {
  simulatorPaused = true;
  console.log("Simulator paused.");
  return getMatchData();
}

// Admin: resume match
function resumeSimulator() {
  simulatorPaused = false;
  console.log("Simulator resumed.");
  return getMatchData();
}

// Admin: reset match
function resetMatch() {
  const reset = db.transaction(() => {
    db.prepare(
      "DELETE FROM predictions WHERE match_id = ?"
    ).run("demo");

    db.prepare(`
      UPDATE matches
      SET status = 'live',
          created_at = CURRENT_TIMESTAMP,
          innings = 1,
          batting_team = team1,
          runs = 0,
          wickets = 0,
          legal_balls = 0,
          cycle = cycle + 1
      WHERE id = ?
    `).run("demo");
  });

  reset();

  simulatorPaused = false;

  console.log("Match reset. First innings restarted.");

  return getMatchData();
}

function startSimulator(onBall = () => {}) {
  if (simulatorInterval) return;

  console.log("Cricket simulator started!");

  simulatorInterval = setInterval(() => {
    const ball = generateBall();

    if (ball) {
      console.log("New delivery:", ball);
      onBall(ball);
      generateBallCommentary(ball).then((commentary) => {
        if (!commentary) return;
        db.prepare("UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?")
          .run(commentary, "demo", ball.seq);
        matchEvents.emit("update", { type: "commentary_update", seq: ball.seq, commentary });
      }).catch((error) => console.warn("Commentary update failed:", error.message));
    }
  }, 5500);
}

export {
  generateBall,
  getMatchData,
  getBallsSince,
  startSimulator,
  pauseSimulator,
  resumeSimulator,
  resetMatch
};
