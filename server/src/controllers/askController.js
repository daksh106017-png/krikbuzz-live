import db from "../config/database.js";
import { answerWithMatchContext } from "../services/aiService.js";

export async function askMatch(req, res) {
  const question = req.body?.question;
  if (typeof question !== "string" || !question.trim() || question.trim().length > 500) {
    return res.status(400).json({ error: "Question must contain 1–500 characters." });
  }

  const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(req.params.id);
  if (!match) return res.status(404).json({ error: "Match not found" });

  const balls = db.prepare(`
    SELECT innings, over_number, ball_in_over, runs, wicket, legal, batting_team, seq
    FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC
  `).all(req.params.id, match.cycle);

  const topOver = db.prepare(`
    SELECT innings, over_number, SUM(runs) AS runs
    FROM balls WHERE match_id = ? AND cycle = ?
    GROUP BY innings, over_number
    ORDER BY runs DESC, innings ASC, over_number ASC LIMIT 1
  `).get(req.params.id, match.cycle);

  const context = {
    match: {
      id: match.id,
      team1: match.team1,
      team2: match.team2,
      status: match.status,
      innings: match.innings,
      battingTeam: match.batting_team,
      runs: match.runs,
      wickets: match.wickets,
      legalBalls: match.legal_balls,
      overs: `${Math.floor(match.legal_balls / 6)}.${match.legal_balls % 6}`,
      runRate: match.legal_balls ? Number((match.runs / (match.legal_balls / 6)).toFixed(2)) : 0
    },
    deliveriesRecorded: balls.length,
    highestScoringRecordedOver: topOver ? {
      innings: topOver.innings,
      over: topOver.over_number + 1,
      runs: topOver.runs
    } : null,
    playerScorecardsAvailable: false,
    inningsTotals: db.prepare(`
      SELECT innings, SUM(runs) AS runs, SUM(wicket) AS wickets,
             SUM(legal) AS legalBalls
      FROM balls WHERE match_id = ? AND cycle = ? GROUP BY innings ORDER BY innings
    `).all(req.params.id, match.cycle)
  };

  const q = question.trim();
  if (/top scorer|most runs by (a )?player|leading batter|highest individual score|\b(player|batter|batsman|bowler|wicket taker)\b|how many runs did .+ score|score of .+/i.test(q)) {
    return res.json({ answer: "Player-level batting figures are not stored yet, so I can't identify the top scorer without guessing." });
  }

  if (/current score|score now|how many runs|runs and wickets/i.test(q)) {
    return res.json({ answer: `${context.match.battingTeam} are ${context.match.runs}/${context.match.wickets} after ${context.match.overs} overs (run rate ${context.match.runRate}).` });
  }

  if (/which team|who is batting|batting now/i.test(q)) {
    return res.json({ answer: `${context.match.battingTeam} are batting in innings ${context.match.innings}.` });
  }

  if (/highest.*over|most runs.*over|best over/i.test(q)) {
    if (!topOver) return res.json({ answer: "No completed delivery data is available yet." });
    return res.json({ answer: `The highest-scoring recorded over is over ${topOver.over_number + 1} of innings ${topOver.innings}, with ${topOver.runs} runs.` });
  }

  const aiAnswer = await answerWithMatchContext(q, context);
  return res.json({
    answer: aiAnswer || "I can't answer that from the available match data. Try asking about the current score, batting team, or highest-scoring over."
  });
}
