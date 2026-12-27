const DEMO_LINEUPS = {
  India: {
    batters: ["Rohit Sharma", "Shubman Gill", "Virat Kohli", "Suryakumar Yadav", "Hardik Pandya", "Ravindra Jadeja", "KL Rahul", "Axar Patel", "Jasprit Bumrah", "Kuldeep Yadav", "Mohammed Siraj"],
    bowlers: ["Pat Cummins", "Mitchell Starc", "Adam Zampa", "Josh Hazlewood", "Glenn Maxwell"]
  },
  Australia: {
    batters: ["Travis Head", "David Warner", "Mitchell Marsh", "Steve Smith", "Glenn Maxwell", "Marcus Stoinis", "Alex Carey", "Pat Cummins", "Mitchell Starc", "Adam Zampa", "Josh Hazlewood"],
    bowlers: ["Jasprit Bumrah", "Mohammed Siraj", "Kuldeep Yadav", "Ravindra Jadeja", "Hardik Pandya"]
  }
};

export function buildDemoScorecard(balls = [], battingTeam = "India") {
  const lineup = DEMO_LINEUPS[battingTeam] || DEMO_LINEUPS.India;
  const batting = lineup.batters.map((name) => ({
    name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false
  }));
  const bowling = lineup.bowlers.map((name) => ({
    name, balls: 0, runs: 0, wickets: 0
  }));

  let strikerIndex = 0;
  let nonStrikerIndex = 1;
  let nextBatterIndex = 2;
  const orderedBalls = [...balls].sort((a, b) => Number(a.seq || 0) - Number(b.seq || 0));

  orderedBalls.forEach((ball) => {
    const batter = batting[Math.min(strikerIndex, batting.length - 1)];
    const bowlerIndex = Math.floor(Number(ball.over || 0)) % bowling.length;
    const bowler = bowling[bowlerIndex];
    const runs = Number(ball.runs) || 0;

    batter.runs += runs;
    const isLegal = ball.legal === undefined ? true : Boolean(ball.legal);
    if (isLegal) batter.balls += 1;
    if (runs === 4) batter.fours += 1;
    if (runs === 6) batter.sixes += 1;

    if (ball.wicket) {
      batter.out = true;
      bowler.wickets += 1;
      strikerIndex = Math.min(nextBatterIndex, batting.length - 1);
      nextBatterIndex += 1;
    }

    if (runs % 2 === 1) {
      [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
    }
    if (Number(ball.ballInOver) === 6) {
      [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
    }

    if (isLegal) bowler.balls += 1;
    bowler.runs += runs;
  });

  const wickets = batting.filter((player) => player.out).length;
  const currentBatters = wickets >= 10 ? [] : [
    batting[Math.min(strikerIndex, batting.length - 1)],
    batting[Math.min(nonStrikerIndex, batting.length - 1)]
  ];
  const lastBall = orderedBalls.at(-1);
  const currentBowler = lastBall
    ? bowling[Math.floor(Number(lastBall.over || 0)) % bowling.length]
    : null;
  const lastWicketIndex = orderedBalls.map((ball) => Boolean(ball.wicket)).lastIndexOf(true);
  const partnershipBalls = orderedBalls.slice(lastWicketIndex + 1);

  return {
    batting,
    bowling,
    currentBatters,
    currentBowler,
    partnership: {
      runs: partnershipBalls.reduce((total, ball) => total + (Number(ball.runs) || 0), 0),
      balls: partnershipBalls.filter((ball) => ball.legal !== false).length
    }
  };
}
