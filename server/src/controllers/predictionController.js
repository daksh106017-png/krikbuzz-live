
import db from "../config/database.js";

export function submitPrediction(req, res) {
  try {
    const matchId = req.params.id;
    const userId = req.user.id;

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucketInput = req.body?.bucket;
    const bucketLabels = { "0-5": 0, "6-10": 1, "11+": 2, "0–5": 0, "6–10": 1 };
    const bucket = typeof bucketInput === "string" && Object.hasOwn(bucketLabels, bucketInput.trim())
      ? bucketLabels[bucketInput.trim()]
      : Number(bucketInput);

    // Validate prediction values.
    if (
      !Number.isInteger(innings) ||
      !Number.isInteger(over) ||
      ![0, 1, 2].includes(bucket)
    ) {
      return res.status(400).json({
        message: "Invalid prediction details"
      });
    }

    // Find the match.
    const match = db.prepare(`
      SELECT * FROM matches WHERE id = ?
    `).get(matchId);

    if (!match) {
      return res.status(404).json({
        message: "Match not found"
      });
    }

    // Check innings and match status.
    if (match.status !== "live" || innings !== match.innings) {
      return res.status(400).json({
        message: "This innings is not available for predictions"
      });
    }

    // Predictions use 1-based over numbers.
    const upcomingOver = Math.floor(match.legal_balls / 6) + (match.legal_balls % 6 === 0 ? 1 : 2);

    if (
      over !== upcomingOver ||
      upcomingOver > 20 ||
      match.wickets >= 10 ||
      match.legal_balls >= 120
    ) {
      return res.status(400).json({
        message: "Predictions are locked or this is not the upcoming over"
      });
    }

    // Save prediction.
    db.prepare(`
      INSERT INTO predictions
      (user_id, match_id, innings, over_number, bucket)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, match_id, innings, over_number)
      DO UPDATE SET bucket = excluded.bucket, points = 0
    `).run(userId, matchId, innings, over, bucket);

    return res.status(201).json({
      message: "Prediction submitted successfully"
    });

  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({
        message: "You have already predicted for this over"
      });
    }

    console.error("Prediction error:", error);

    return res.status(500).json({
      message: "Could not submit prediction"
    });
  }
}

export function getLeaderboard(req, res) {
  try {
    const matchId = req.params.id;

    const match = db.prepare(`
      SELECT id FROM matches WHERE id = ?
    `).get(matchId);

    if (!match) {
      return res.status(404).json({
        message: "Match not found"
      });
    }

    const leaderboard = db.prepare(`
      SELECT
        users.id AS userId,
        users.username,
        SUM(predictions.points) AS totalPoints,
        COUNT(predictions.id) AS totalPredictions
      FROM predictions
      JOIN users ON users.id = predictions.user_id
      WHERE predictions.match_id = ?
      GROUP BY users.id, users.username
      ORDER BY totalPoints DESC, totalPredictions DESC
    `).all(matchId);

    res.json({ leaderboard });

  } catch (error) {
    console.error("Leaderboard error:", error);

    res.status(500).json({
      message: "Could not load leaderboard"
    });
  }
}

export function getMyPrediction(req, res) {
  try {
    const matchId = req.params.id;
    const userId = req.user.id;

    const match = db.prepare(`
      SELECT id, innings, legal_balls, status
      FROM matches
      WHERE id = ?
    `).get(matchId);

    if (!match) {
      return res.status(404).json({
        message: "Match not found"
      });
    }

    const currentOver = Math.floor(match.legal_balls / 6) + (match.legal_balls % 6 === 0 ? 1 : 2);

    const prediction = db.prepare(`
      SELECT bucket
      FROM predictions
      WHERE user_id = ?
        AND match_id = ?
        AND innings = ?
        AND over_number = ?
    `).get(
      userId,
      matchId,
      match.innings,
      currentOver
    );

    return res.json({
      prediction: prediction ? prediction.bucket : null,
      innings: match.innings,
      over: currentOver
    });

  } catch (error) {
    console.error("Get prediction error:", error);

    return res.status(500).json({
      message: "Could not load saved prediction"
    });
  }
}

