const COACHES = [
  { name: "Pep Guardiola", personality: "strategist" },
  { name: "Carlo Ancelotti", personality: "strategist" },
  { name: "José Mourinho", personality: "defensive" },
  { name: "Jürgen Klopp", personality: "aggressive" },
  { name: "Diego Simeone", personality: "defensive" },
  { name: "Abel Ferreira", personality: "economic" },
  { name: "Jorge Jesus", personality: "offensive" },
  { name: "Luis Enrique", personality: "aggressive" },
  { name: "Renato Gaúcho", personality: "galactic" },
  { name: "Xabi Alonso", personality: "strategist" },
  { name: "Unai Emery", personality: "economic" },
  { name: "Marcelo Bielsa", personality: "offensive" }
];

const FORMATIONS = {
  strategist: "2-1-1",
  economic: "2-2",
  aggressive: "1-1-2",
  galactic: "1-3",
  defensive: "3-1",
  offensive: "1-3"
};

function createBot(number, difficulty = "hard", usedNames = []) {
  const available = COACHES.filter(
    c => !usedNames.includes(c.name)
  );

  const coach = usedNames.length
    ? available[Math.floor(Math.random() * available.length)]
    : COACHES[(number - 1) % COACHES.length];

  const selected = coach || COACHES[0];

  return {
    id: "bot-" + Date.now() + "-" + number,
    name: selected.name,
    bot: true,
    balance: 100,
    squad: [],
    difficulty,
    personality: selected.personality,
    formation: FORMATIONS[selected.personality],
    tactic: "balanced"
  };
}

function getRole(position) {
  const p = String(position || "")
    .toUpperCase().trim();

  if (["GK", "GOL"].includes(p)) {
    return "GK";
  }

  if ([
    "CB", "LB", "RB", "LWB", "RWB",
    "ZAG", "LE", "LD"
  ].includes(p)) {
    return "DEF";
  }

  if ([
    "CM", "CAM", "CDM", "MC", "MAT",
    "VOL", "MEI", "LM", "RM", "ME", "MD"
  ].includes(p)) {
    return "MID";
  }

  return "ATT";
}

function getMaxBid(bot, player, remainingPlayers = []) {
  const slots = 5 - bot.squad.length;

  if (slots <= 0) return 0;

  const role = getRole(player.position);

  const roles = bot.squad.map(
    p => getRole(p.position)
  );

  const hasKeeper = roles.includes("GK");

  if (role === "GK" && hasKeeper) return 0;

  if (slots === 1 && !hasKeeper && role !== "GK") {
    return 0;
  }

  const reserve = 3 * (slots - 1);

  const available = bot.balance - reserve;

  if (available < 1) return 0;

  const overall = Number(player.overall) || 80;

  let value = 8 + Math.max(0, overall - 75) * 1.5;

  if (!roles.includes(role)) {
    value *= 1.25;
  } else {
    value *= 0.75;
  }

  switch (bot.personality) {
    case "economic":
      value *= 0.80;
      break;

    case "aggressive":
      value *= 1.15;
      break;

    case "galactic":
      value *= overall >= 88 ? 1.40 : 0.85;
      break;

    case "defensive":
      value *= role === "DEF" || role === "GK"
        ? 1.35 : 0.85;
      break;

    case "offensive":
      value *= role === "ATT" || role === "MID"
        ? 1.30 : 0.85;
      break;

    case "strategist":
      value *= !roles.includes(role)
        ? 1.15 : 0.90;
      break;
  }

  const alternatives = remainingPlayers.filter(p =>
    getRole(p.position) === role &&
    Number(p.overall) >= overall - 2
  ).length;

  if (alternatives > 4) {
    value *= 0.85;
  }

  if (!hasKeeper && role === "GK") {
    value *= 1.20;
  }

  if (bot.difficulty === "easy") {
    value *= 0.65 + Math.random() * 0.70;
  }

  if (bot.difficulty === "normal") {
    value *= 0.90 + Math.random() * 0.20;
  }

  if (bot.difficulty === "legendary") {
    value *= 1.08;
  }

  if (slots === 1) {
    value *= 1.25;
  }

  return Math.max(
    0,
    Math.floor(Math.min(value, available))
  );
}

function decideBid(
  bot,
  player,
  currentBid,
  remainingPlayers = []
) {
  const maximum = getMaxBid(
    bot,
    player,
    remainingPlayers
  );

  const nextBid = currentBid + 1;

  if (nextBid > maximum) {
    return { action: "pass" };
  }

  let amount = nextBid;

  if (
    bot.personality === "aggressive" &&
    Math.random() < 0.30
  ) {
    amount = Math.min(currentBid + 5, maximum);
  }

  if (
    bot.personality === "galactic" &&
    Number(player.overall) >= 88 &&
    Math.random() < 0.25
  ) {
    amount = Math.min(currentBid + 5, maximum);
  }

  return {
    action: "bid",
    amount
  };
}

function reactionTime(bot) {
  switch (bot.difficulty) {
    case "easy":
      return 1200 + Math.random() * 1400;

    case "normal":
      return 900 + Math.random() * 1300;

    case "hard":
      return 600 + Math.random() * 1200;

    case "legendary":
      return 350 + Math.random() * 1000;

    default:
      return 900 + Math.random() * 1000;
  }
}

module.exports = {
  createBot,
  getRole,
  getMaxBid,
  decideBid,
  reactionTime
};
