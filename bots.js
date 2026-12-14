const personalities = [
  "strategist",
  "economic",
  "aggressive",
  "galactic",
  "defensive",
  "offensive"
];

function createBot(number, difficulty = "hard") {
  return {
    id: "bot-" + Date.now() + "-" + number,
    name: "Bot " + number,
    bot: true,
    balance: 100,
    squad: [],
    difficulty,
    personality: personalities[(number - 1) % personalities.length]
  };
}

function getRole(position) {
  const p = String(position).toUpperCase();

  if (["GOL", "GK"].includes(p)) return "GK";
  if (["ZAG", "LE", "LD", "CB", "LB", "RB"].includes(p)) return "DEF";
  if (["VOL", "MAT", "MC", "MEI", "CDM", "CM", "CAM"].includes(p)) return "MID";

  return "ATT";
}

function getMaxBid(bot, player, remainingPlayers = []) {
  const squad = bot.squad || [];
  const slots = 5 - squad.length;

  if (slots <= 0 || bot.balance <= 0) return 0;

  const role = getRole(player.position);
  const roles = squad.map(p => getRole(p.position));

  const hasKeeper = roles.includes("GK");

  if (role === "GK" && hasKeeper) return 0;
  if (slots === 1 && !hasKeeper && role !== "GK") return 0;

  const reserve = (slots - 1) * 3;
  const available = bot.balance - reserve;

  if (available <= 0) return 0;

  const overall = Number(player.overall) || 80;

  let value = 8 + Math.max(0, overall - 75) * 1.5;

  // Prioriza posições que faltam.
  if (!roles.includes(role)) value *= 1.25;
  else value *= 0.75;

  // Personalidades.
  switch (bot.personality) {
    case "economic":
      value *= 0.8;
      break;

    case "aggressive":
      value *= 1.25;
      break;

    case "galactic":
      value *= overall >= 88 ? 1.4 : 0.8;
      break;

    case "defensive":
      value *= role === "DEF" || role === "GK" ? 1.25 : 0.9;
      break;

    case "offensive":
      value *= role === "ATT" ? 1.3 : 0.9;
      break;
  }

  // Analisa oportunidades futuras.
  const alternatives = remainingPlayers.filter(p =>
    getRole(p.position) === role &&
    Number(p.overall) >= overall
  );

  if (alternatives.length > 4) value *= 0.85;

  if (role === "GK" && !hasKeeper) {
    value *= 1.15;
  }

  // Níveis de dificuldade.
  if (bot.difficulty === "easy") {
    value *= 0.65 + Math.random() * 0.7;
  }

  if (bot.difficulty === "normal") {
    value *= 0.9 + Math.random() * 0.2;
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

function decideBid(bot, player, currentBid, remainingPlayers) {
  const maxBid = getMaxBid(
    bot,
    player,
    remainingPlayers
  );

  const nextBid = currentBid + 1;

  if (nextBid > maxBid) {
    return { action: "pass" };
  }

  let bid = nextBid;

  if (
    bot.personality === "aggressive" &&
    maxBid >= currentBid + 5 &&
    Math.random() < 0.3
  ) {
    bid = currentBid + 5;
  }

  return {
    action: "bid",
    amount: bid
  };
}

function reactionTime(bot) {
  return bot.difficulty === "legendary"
    ? 700 + Math.random() * 1500
    : 1200 + Math.random() * 2800;
}

module.exports = {
  createBot,
  getRole,
  getMaxBid,
  decideBid,
  reactionTime
};
