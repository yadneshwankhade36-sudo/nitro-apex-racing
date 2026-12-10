import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAR_CATALOG,
  MAX_UPGRADE_LEVEL,
  UPGRADE_KEYS,
  getCarById,
  getUpgradeCost,
} from './catalog.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

const DEFAULT_DB = {
  players: {},
  leaderboard: [
    {
      id: 'seed-1',
      playerName: 'Razor-X',
      carName: 'Phantom Hyper-X',
      bestTimeMs: 74280,
      mode: 'Multiplayer',
      updatedAt: '2026-12-01T12:00:00.000Z',
    },
    {
      id: 'seed-2',
      playerName: 'DriftQueen',
      carName: 'Midnight Spec-V',
      bestTimeMs: 78640,
      mode: 'Street AI',
      updatedAt: '2026-12-02T15:30:00.000Z',
    },
    {
      id: 'seed-3',
      playerName: 'NeonVortex',
      carName: 'Viper Drift R',
      bestTimeMs: 82110,
      mode: 'Street AI',
      updatedAt: '2026-12-03T19:45:00.000Z',
    },
  ],
};

function defaultUpgrades() {
  return {
    engine: 1,
    turbo: 1,
    nitro: 1,
    handling: 1,
    tires: 1,
  };
}

function readDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(DEFAULT_DB, null, 2), 'utf8');
    return structuredClone(DEFAULT_DB);
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      players: parsed.players || {},
      leaderboard: Array.isArray(parsed.leaderboard) ? parsed.leaderboard : [],
    };
  } catch {
    return structuredClone(DEFAULT_DB);
  }
}

function writeDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

function ensurePlayerRecord(db, playerId, defaultName = 'StreetRacer') {
  if (!db.players[playerId]) {
    const starter = CAR_CATALOG[0];
    db.players[playerId] = {
      playerId,
      name: defaultName,
      cash: 1200,
      selectedCarId: starter.id,
      ownedCars: [starter.id],
      bodyColor: starter.defaultBodyColor,
      neonColor: starter.defaultNeonColor,
      upgradesByCar: {
        [starter.id]: defaultUpgrades(),
      },
      racesFinished: 0,
      wins: 0,
      bestTimeMs: null,
    };
    writeDb(db);
  }
  const p = db.players[playerId];
  if (!p.upgradesByCar[p.selectedCarId]) {
    p.upgradesByCar[p.selectedCarId] = defaultUpgrades();
  }
  return p;
}

export function getProfile(playerId, nameHint) {
  const db = readDb();
  const profile = ensurePlayerRecord(db, playerId, nameHint || 'StreetRacer');
  return profile;
}

export function updateProfile(playerId, patch) {
  const db = readDb();
  const profile = ensurePlayerRecord(db, playerId);

  if (typeof patch.name === 'string' && patch.name.trim()) {
    profile.name = patch.name.trim().slice(0, 18);
  }
  if (typeof patch.bodyColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.bodyColor)) {
    profile.bodyColor = patch.bodyColor;
  }
  if (typeof patch.neonColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.neonColor)) {
    profile.neonColor = patch.neonColor;
  }
  if (typeof patch.selectedCarId === 'string' && profile.ownedCars.includes(patch.selectedCarId)) {
    profile.selectedCarId = patch.selectedCarId;
    if (!profile.upgradesByCar[profile.selectedCarId]) {
      profile.upgradesByCar[profile.selectedCarId] = defaultUpgrades();
    }
  }

  writeDb(db);
  return profile;
}

export function buyOrSelectCar(playerId, carId) {
  const db = readDb();
  const profile = ensurePlayerRecord(db, playerId);
  const car = getCarById(carId);
  if (car.id !== carId) {
    throw new Error('Unknown car');
  }

  if (!profile.ownedCars.includes(carId)) {
    if (profile.cash < car.price) {
      const err = new Error(`Need $${car.price} to unlock ${car.name}`);
      err.statusCode = 400;
      throw err;
    }
    profile.cash -= car.price;
    profile.ownedCars.push(carId);
    profile.upgradesByCar[carId] = defaultUpgrades();
    profile.bodyColor = car.defaultBodyColor;
    profile.neonColor = car.defaultNeonColor;
  }

  profile.selectedCarId = carId;
  writeDb(db);
  return profile;
}

export function upgradePart(playerId, carId, part) {
  if (!UPGRADE_KEYS.includes(part)) {
    const err = new Error('Invalid upgrade part');
    err.statusCode = 400;
    throw err;
  }

  const db = readDb();
  const profile = ensurePlayerRecord(db, playerId);
  if (!profile.ownedCars.includes(carId)) {
    const err = new Error('You do not own this car');
    err.statusCode = 400;
    throw err;
  }

  if (!profile.upgradesByCar[carId]) {
    profile.upgradesByCar[carId] = defaultUpgrades();
  }

  const currentLevel = profile.upgradesByCar[carId][part] || 1;
  if (currentLevel >= MAX_UPGRADE_LEVEL) {
    const err = new Error(`${part} is already maxed`);
    err.statusCode = 400;
    throw err;
  }

  const cost = getUpgradeCost(currentLevel);
  if (profile.cash < cost) {
    const err = new Error(`Need $${cost} to upgrade ${part}`);
    err.statusCode = 400;
    throw err;
  }

  profile.cash -= cost;
  profile.upgradesByCar[carId][part] = currentLevel + 1;
  writeDb(db);
  return profile;
}

export function recordRaceResult({
  playerId,
  playerName,
  carId,
  timeMs,
  position,
  totalRacers,
  driftScore,
  mode,
}) {
  const db = readDb();
  const profile = ensurePlayerRecord(db, playerId, playerName);
  const car = getCarById(carId || profile.selectedCarId);

  if (typeof playerName === 'string' && playerName.trim()) {
    profile.name = playerName.trim().slice(0, 18);
  }

  const pos = Math.max(1, Number(position) || 1);
  const racers = Math.max(1, Number(totalRacers) || 1);
  const baseReward = Math.max(250, (racers - pos + 1) * 320);
  const driftBonus = Math.min(600, Math.floor((Number(driftScore) || 0) / 15));
  const reward = baseReward + driftBonus;

  profile.cash += reward;
  profile.racesFinished += 1;
  if (pos === 1) {
    profile.wins += 1;
  }

  const validTime = Number(timeMs);
  if (Number.isFinite(validTime) && validTime > 5000) {
    if (!profile.bestTimeMs || validTime < profile.bestTimeMs) {
      profile.bestTimeMs = validTime;
    }

    const existing = db.leaderboard.find((entry) => entry.id === playerId);
    if (!existing) {
      db.leaderboard.push({
        id: playerId,
        playerName: profile.name,
        carName: car.name,
        bestTimeMs: validTime,
        mode: mode || 'Street Race',
        updatedAt: new Date().toISOString(),
      });
    } else if (validTime < existing.bestTimeMs) {
      existing.playerName = profile.name;
      existing.carName = car.name;
      existing.bestTimeMs = validTime;
      existing.mode = mode || existing.mode;
      existing.updatedAt = new Date().toISOString();
    } else {
      existing.playerName = profile.name;
    }

    db.leaderboard.sort((a, b) => a.bestTimeMs - b.bestTimeMs);
    db.leaderboard = db.leaderboard.slice(0, 25);
  }

  writeDb(db);
  return {
    profile,
    reward,
    leaderboard: db.leaderboard,
  };
}

export function getLeaderboard() {
  const db = readDb();
  return [...db.leaderboard].sort((a, b) => a.bestTimeMs - b.bestTimeMs).slice(0, 20);
}
