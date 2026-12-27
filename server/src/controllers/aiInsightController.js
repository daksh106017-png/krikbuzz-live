import { getMatchData, getBallsSince } from "../simulator/matchSimulator.js";

const CACHE_TTL_MS = 45_000;
let cachedInsight = null;

function buildMatchSnapshot() {
  const match = getMatchData();
  if (!match) return null;

  const balls = getBallsSince(0);
  const inningsBalls = balls.filter((ball) => Number(ball.innings) === Number(match.innings));
  const recentBalls = inningsBalls.slice(-12);
  const firstInningsBalls = balls.filter((ball) => Number(ball.innings) === 1);
  const firstInningsRuns = firstInningsBalls.reduce((sum, ball) => sum + (Number(ball.runs) || 0), 0);
  const firstInningsWickets = firstInningsBalls.filter((ball) => ball.wicket).length;
  const recentRuns = recentBalls.reduce((sum, ball) => sum + (Number(ball.runs) || 0), 0);
  const recentWickets = recentBalls.filter((ball) => ball.wicket).length;
  const recentBoundaries = recentBalls.filter((ball) => Number(ball.runs) === 4 || Number(ball.runs) === 6).length;
  const lastBallSeq = balls.length ? balls[balls.length - 1].seq : 0;

  return {
    id: match.id,
    status: match.status,
    innings: match.innings,
    battingTeam: match.battingTeam,
    bowlingTeam: match.innings === 1 ? match.team2 : match.team1,
    score: String(match.runs) + "/" + String(match.wickets),
    overs: match.overs,
    legalBalls: match.legalBalls,
    runRate: match.runRate,
    firstInningsScore: match.innings === 2 ? String(firstInningsRuns) + "/" + String(firstInningsWickets) : null,
    chaseTarget: match.innings === 2 ? firstInningsRuns + 1 : null,
    recent: {
      deliveries: recentBalls.length,
      runs: recentRuns,
      wickets: recentWickets,
      boundaries: recentBoundaries
    },
    lastBallSeq
  };
}

function extractOutputText(payload) {
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    return content
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text)
      .join("\n")
      .trim();
  }
  return "";
}

export async function generateAiInsight(req, res) {
  res.set("Cache-Control", "no-store");

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      code: "AI_NOT_CONFIGURED",
      message: "AI insights are not configured yet. Add GROQ_API_KEY to the backend environment and restart the server."
    });
  }

  const snapshot = buildMatchSnapshot();
  if (!snapshot) {
    return res.status(404).json({ message: "Match not found." });
  }

  const cacheKey = JSON.stringify(snapshot);
  if (cachedInsight && cachedInsight.key === cacheKey && Date.now() - cachedInsight.createdAt < CACHE_TTL_MS) {
    return res.json(cachedInsight.value);
  }

  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json"
      },
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
        temperature: 0.4,
        // GPT-OSS spends part of its completion budget on reasoning. Give it enough\n        // room for both reasoning and the user-facing analysis, with low effort.\n        max_completion_tokens: 1024,\n        reasoning_effort: "low",\n        include_reasoning: false,
        messages: [
          {
            role: "system",
            content: "You are Krikbuzz Live's cricket match analyst. Analyse only the supplied structured match data. Do not invent players, pitch conditions, weather, injuries, match events, or statistics. Clearly distinguish observed facts from cautious interpretation. If the sample is small, say so. Give a concise, useful insight in 70 to 110 words: describe the current situation, recent momentum, and one sensible thing to watch next. Do not present certainty or betting advice."
          },
          {
            role: "user",
            content: "Analyse this demo cricket match snapshot. Treat every number as authoritative and do not add facts not present in the data:\n" + JSON.stringify(snapshot)
          }
        ]
      })
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error("Groq Chat Completions API error:", response.status, payload.error?.code || payload.error?.type || "unknown");
      return res.status(502).json({
        code: "AI_PROVIDER_ERROR",
        message: "The AI analyst could not complete the request. Please try again shortly."
      });
    }

    const insight = extractOutputText(payload);\n    if (!insight) {\n      console.error("Groq returned no visible content:", JSON.stringify({\n        finishReason: payload.choices?.[0]?.finish_reason || null,\n        completionTokens: payload.usage?.completion_tokens || null,\n        hasReasoning: Boolean(payload.choices?.[0]?.message?.reasoning)\n      }));\n    }
    if (!insight) {
      return res.status(502).json({
        code: "AI_EMPTY_RESPONSE",
        message: "The AI analyst returned an empty response. Please try again."
      });
    }

    const value = {
      insight: insight.slice(0, 1800),
      generatedAt: new Date().toISOString(),
      snapshot: {
        battingTeam: snapshot.battingTeam,
        score: snapshot.score,
        overs: snapshot.overs,
        innings: snapshot.innings,
        lastBallSeq: snapshot.lastBallSeq
      }
    };
    cachedInsight = { key: cacheKey, createdAt: Date.now(), value };
    return res.json(value);
  } catch (error) {
    console.error("AI insight request failed:", error.name || "Error");
    return res.status(502).json({
      code: "AI_REQUEST_FAILED",
      message: "The AI analyst is temporarily unavailable. Please try again shortly."
    });
  }
}
