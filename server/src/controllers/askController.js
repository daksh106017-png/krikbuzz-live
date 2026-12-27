import db from "../config/database.js";
import { answerWithMatchContext } from "../services/aiService.js";
import { buildDemoScorecard } from "../services/demoScorecard.js";

export async function askMatch(req, res) {
  const question = req.body?.question;
  if (typeof question !== "string" || !question.trim() || question.trim().length > 500) {
    return res.status(400).json({ error: "Question must contain 1–500 characters." });
  }

  const match = db.prepare("SELECT * FROM matches WHERE id = ?").get(req.params.id);
  if (!match) return res.status(404).json({ error: "Match not found" });

  const balls = db.prepare(`
    SELECT innings, over_number AS over, ball_in_over AS ballInOver, runs, wicket, legal, batting_team AS battingTeam, seq
    FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC
  `).all(req.params.id, match.cycle);

  const topOver = db.prepare(`
    SELECT innings, over_number, SUM(runs) AS runs
    FROM balls WHERE match_id = ? AND cycle = ?
    GROUP BY innings, over_number
    ORDER BY runs DESC, innings ASC, over_number ASC LIMIT 1
  `).get(req.params.id, match.cycle);

  const inningsNumbers = [...new Set([1, 2, match.innings, ...balls.map((ball) => ball.innings)])].sort();
  const scorecards = inningsNumbers.map((innings) => {
    const inningsBalls = balls.filter((ball) => Number(ball.innings) === Number(innings));
    const battingTeam = inningsBalls[0]?.battingTeam || (innings === match.innings ? match.batting_team : (innings === 1 ? match.team1 : match.team2));
    return {
      innings,
      battingTeam,
      bowlingTeam: battingTeam === match.team1 ? match.team2 : match.team1,
      ...buildDemoScorecard(inningsBalls, battingTeam)
    };
  });

  const currentScorecard = scorecards.find((scorecard) => scorecard.innings === match.innings);
  const allBatters = scorecards.flatMap((scorecard) => scorecard.batting
    .filter((player) => player.balls > 0 || player.out)
    .map((player) => ({ ...player, team: scorecard.battingTeam, innings: scorecard.innings })));
  const allBowlers = scorecards.flatMap((scorecard) => scorecard.bowling
    .filter((player) => player.balls > 0)
    .map((player) => ({ ...player, team: scorecard.bowlingTeam, innings: scorecard.innings })));
  const topScorer = [...allBatters].sort((a, b) => b.runs - a.runs || b.balls - a.balls)[0] || null;
  const topBowler = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] || null;
  const totalFours = allBatters.reduce((sum, player) => sum + player.fours, 0);
  const totalSixes = allBatters.reduce((sum, player) => sum + player.sixes, 0);
  const currentPartnership = currentScorecard?.partnership || { runs: 0, balls: 0 };
  const currentInningsBalls = balls.filter((ball) => Number(ball.innings) === Number(match.innings));
  const latestOverNumber = currentInningsBalls.at(-1)?.over;
  const latestOverBalls = currentInningsBalls.filter((ball) => Number(ball.over) === Number(latestOverNumber));
  const latestOverRuns = latestOverBalls.reduce((sum, ball) => sum + Number(ball.runs || 0), 0);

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
    playerScorecardsAvailable: true,
    demoPlayerStatistics: "Simulated demo lineups using sample player names. Player figures are derived from simulated deliveries and are not real-world match statistics.",
    currentBattingScorecard: currentScorecard?.batting || [],
    currentBowlingScorecard: currentScorecard?.bowling || [],
    currentBatters: currentScorecard?.currentBatters || [],
    currentBowler: currentScorecard?.currentBowler || null,
    inningsScorecards: scorecards.map(({ innings, battingTeam, bowlingTeam, batting, bowling }) => ({
      innings, battingTeam, bowlingTeam, batting, bowling
    })),
    inningsTotals: db.prepare(`
      SELECT innings, SUM(runs) AS runs, SUM(wicket) AS wickets,
             SUM(legal) AS legalBalls
      FROM balls WHERE match_id = ? AND cycle = ? GROUP BY innings ORDER BY innings
    `).all(req.params.id, match.cycle)
  };

  const q = question.trim();
  const lowerQuestion = q.toLowerCase();
  const mentionedBatter = allBatters.find((player) => lowerQuestion.includes(player.name.toLowerCase()));
  const mentionedBowler = allBowlers.find((player) => lowerQuestion.includes(player.name.toLowerCase()));

  if (/top scorer|most runs by (a )?player|leading batter|highest individual score|who scored (the )?most/i.test(q)) {
    if (!topScorer) return res.json({ answer: "No batter has faced a delivery in this demo match yet." });
    return res.json({ answer: `${topScorer.name} (${topScorer.team}) is the leading demo scorer with ${topScorer.runs} runs from ${topScorer.balls} balls in innings ${topScorer.innings}.` });
  }

  if (mentionedBowler && /wicket|bowling|over|economy|run|figure|how many/i.test(q)) {
    return res.json({ answer: `${mentionedBowler.name} (${mentionedBowler.team}) has ${mentionedBowler.balls ? `${Math.floor(mentionedBowler.balls / 6)}.${mentionedBowler.balls % 6} overs` : "not bowled yet"}, ${mentionedBowler.runs} runs conceded and ${mentionedBowler.wickets} wickets in this demo match.` });
  }

  if (mentionedBatter && /run|score|batt|out|strike rate|how many/i.test(q)) {
    return res.json({ answer: `${mentionedBatter.name} (${mentionedBatter.team}) has ${mentionedBatter.runs} runs from ${mentionedBatter.balls} balls, with ${mentionedBatter.fours} fours and ${mentionedBatter.sixes} sixes in this demo innings. ${mentionedBatter.out ? "The batter is out." : "The batter is not out."}` });
  }

  if (/current batter|who is batting|batting now|at the crease|who is on strike/i.test(q)) {
    const batters = currentScorecard?.currentBatters || [];
    if (!batters.length) return res.json({ answer: "The current innings has ended; no batters are at the crease." });
    return res.json({ answer: `At the crease: ${batters.map((player) => `${player.name} (${player.runs} off ${player.balls})`).join(" and ")}.` });
  }

  if (/current bowler|who is bowling|bowler now/i.test(q)) {
    const bowler = currentScorecard?.currentBowler;
    if (!bowler) return res.json({ answer: "No bowler has delivered a ball yet." });
    return res.json({ answer: `${bowler.name} is the current demo bowler: ${Math.floor(bowler.balls / 6)}.${bowler.balls % 6} overs, ${bowler.runs} runs and ${bowler.wickets} wickets.` });
  }

  if (/best bowler|most wickets|leading wicket taker|top wicket taker/i.test(q)) {
    if (!topBowler) return res.json({ answer: "No bowler has delivered a ball in this demo match yet." });
    return res.json({ answer: `${topBowler.name} (${topBowler.team}) leads the demo bowling figures with ${topBowler.wickets} wickets for ${topBowler.runs} runs in innings ${topBowler.innings}.` });
  }

  if (/current run rate|run rate now|scoring rate/i.test(q)) {
    return res.json({ answer: `${context.match.battingTeam}'s current run rate is ${context.match.runRate} runs per over.` });
  }

  if (/partnership|stand between|current stand/i.test(q)) {
    return res.json({ answer: `The current partnership is ${currentPartnership.runs} runs from ${currentPartnership.balls} legal balls.` });
  }

  if (/fours and sixes|boundaries|how many fours|how many sixes/i.test(q)) {
    return res.json({ answer: `The demo match has recorded ${totalFours} fours and ${totalSixes} sixes so far.` });
  }

  if (/first innings score|first innings total/i.test(q)) {
    const firstInnings = context.inningsTotals.find((item) => Number(item.innings) === 1);
    if (!firstInnings) return res.json({ answer: "No first-innings deliveries have been recorded yet." });
    return res.json({ answer: `The first-innings total is ${firstInnings.runs} runs for ${firstInnings.wickets} wickets in ${Math.floor(firstInnings.legalBalls / 6)}.${firstInnings.legalBalls % 6} overs.` });
  }

  if (/latest over|last over|runs in (the )?(latest|last) over/i.test(q)) {
    if (!latestOverBalls.length) return res.json({ answer: "No deliveries have been recorded in the current innings yet." });
    return res.json({ answer: `The latest recorded over has ${latestOverRuns} runs across ${latestOverBalls.length} deliveries.` });
  }

  if (/match situation|how is the match|summari[sz]e the match|what is happening/i.test(q)) {
    const wicketsRemaining = Math.max(0, 10 - Number(context.match.wickets));
    return res.json({ answer: `${context.match.battingTeam} are ${context.match.runs}/${context.match.wickets} after ${context.match.overs} overs, scoring at ${context.match.runRate} runs per over with ${wicketsRemaining} wickets remaining.` });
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
    answer: aiAnswer || "I can't answer that from the available match data. Try asking about the current score, batting team, top scorer, current bowler, or highest-scoring over."
  });
}
