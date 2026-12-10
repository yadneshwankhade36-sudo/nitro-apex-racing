import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  CAR_CATALOG,
  UPGRADE_LABELS,
  computeEffectiveStats,
  getCarDefinition,
} from './cars.js';
import { MAP_CATALOG, getMapDefinition } from './maps.js';
import { SoundEngine } from './audio.js';
import { TOTAL_LAPS, createStreetTrack } from './track.js';
import { createCarMesh } from './carMesh.js';
import {
  computeAIInput,
  createRacerState,
  resolveCarCollisions,
  stepRacerPhysics,
} from './physics.js';
import { GameNetwork } from './network.js';

const net = new GameNetwork();
const sound = new SoundEngine();

// Renderer with Filmic ToneMapping + PBR Studio/Street Reflections
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.3, 700);
scene.add(new THREE.HemisphereLight(0xcbd5e1, 0x0f172a, 0.65));
const keyLight = new THREE.DirectionalLight(0xf8fafc, 1.25);
keyLight.position.set(90, 150, 70);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0x94a3b8, 0.45);
fillLight.position.set(-90, 60, -80);
scene.add(fillLight);

let selectedMapId = localStorage.getItem('nitro_map_id') || 'bayview';
let track = createStreetTrack(scene, selectedMapId);

// Profile & State
let profile = {
  playerId: net.playerId,
  name: 'StreetRacer',
  cash: 1200,
  selectedCarId: 'apex_gt',
  ownedCars: ['apex_gt'],
  bodyColor: '#475569',
  neonColor: '#cbd5e1',
  upgradesByCar: {
    apex_gt: { engine: 1, turbo: 1, nitro: 1, handling: 1, tires: 1 },
  },
};

let appMode = 'menu'; // menu | countdown | racing | finished
let raceMode = 'solo'; // solo | multiplayer
let raceStartTimeMs = 0;
let lastFrameTime = performance.now();
let lastNetSendAt = 0;

let playerRacer = null;
let playerMesh = null;
const aiRacers = [];
const aiMeshes = new Map();
const remotePlayers = new Map();

const keys = {};
const touchState = { left: false, right: false, gas: false, brake: false, drift: false, nitro: false };

const elTopCash = document.getElementById('hud-cash');
const elNetStatus = document.getElementById('net-status');
const elHomeCarTitle = document.getElementById('home-car-title');
const elHomeCarSpec = document.getElementById('home-car-spec');
const elHomeMapLabel = document.getElementById('home-map-label');
const elRaceHud = document.getElementById('race-hud');
const elMenuOverlay = document.getElementById('menu-overlay');
const elCountdownOverlay = document.getElementById('countdown-overlay');
const elCountdownText = document.getElementById('countdown-text');
const elMinimap = document.getElementById('minimap');
const minimapCtx = elMinimap.getContext('2d');
const elTach = document.getElementById('tachometer');
const tachCtx = elTach.getContext('2d');

// Showroom Car on Homepage
let menuOrbitAngle = 0.55;
let showcaseCar = createCarMesh({
  carId: profile.selectedCarId,
  bodyColor: profile.bodyColor,
  neonColor: profile.neonColor,
});
scene.add(showcaseCar.root);

function positionShowcaseCar() {
  const startSlot = track.getGridSlotPose(0);
  showcaseCar.root.position.set(startSlot.x, 0, startSlot.z);
  showcaseCar.root.rotation.y = startSlot.yaw;
}
positionShowcaseCar();

function rebuildShowcaseCar() {
  const vis = showcaseCar.root.visible;
  scene.remove(showcaseCar.root);
  showcaseCar = createCarMesh({
    carId: profile.selectedCarId,
    bodyColor: profile.bodyColor,
    neonColor: profile.neonColor,
  });
  showcaseCar.root.visible = vis;
  scene.add(showcaseCar.root);
  positionShowcaseCar();
}

function switchTrackMap(mapId) {
  selectedMapId = mapId;
  localStorage.setItem('nitro_map_id', mapId);
  if (track) track.dispose();
  track = createStreetTrack(scene, selectedMapId);
  positionShowcaseCar();
  refreshProfileUI();
}

function formatTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '00:00.0';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function getInput() {
  return {
    left: Boolean(keys.KeyA || keys.ArrowLeft || touchState.left),
    right: Boolean(keys.KeyD || keys.ArrowRight || touchState.right),
    gas: Boolean(keys.KeyW || keys.ArrowUp || touchState.gas),
    brake: Boolean(keys.KeyS || keys.ArrowDown || touchState.brake),
    drift: Boolean(keys.Space || touchState.drift),
    nitro: Boolean(keys.ShiftLeft || keys.ShiftRight || touchState.nitro),
  };
}

function refreshProfileUI() {
  elTopCash.textContent = `$${Number(profile.cash || 0).toLocaleString()}`;
  const car = getCarDefinition(profile.selectedCarId);
  const upg = (profile.upgradesByCar && profile.upgradesByCar[profile.selectedCarId]) || {};
  const stats = computeEffectiveStats(profile.selectedCarId, upg);
  const maxKmh = Math.round(stats.topSpeed * 3.15);

  elHomeCarTitle.textContent = car.name.toUpperCase();
  elHomeCarSpec.textContent = `${car.tier.toUpperCase()} CLASS · TOP SPEED ${maxKmh} KM/H`;

  const mapDef = getMapDefinition(selectedMapId);
  elHomeMapLabel.textContent = `${mapDef.name.toUpperCase()} // ${mapDef.timeLabel.split(' // ')[0]}`;

  showcaseCar.setColors(profile.bodyColor, profile.neonColor);

  const pickBody = document.getElementById('pick-body-color');
  const pickNeon = document.getElementById('pick-neon-color');
  if (pickBody) pickBody.value = profile.bodyColor;
  if (pickNeon) pickNeon.value = profile.neonColor;
}

async function loadProfileFromServer() {
  try {
    const data = await net.api(
      `/api/profile?playerId=${encodeURIComponent(net.playerId)}&name=${encodeURIComponent(
        profile.name
      )}`
    );
    if (data.profile) {
      profile = data.profile;
      localStorage.setItem('nitro_profile_backup', JSON.stringify(profile));
      rebuildShowcaseCar();
      refreshProfileUI();
      elNetStatus.textContent = 'ONLINE';
      elNetStatus.classList.add('online');
    }
  } catch {
    const backup = localStorage.getItem('nitro_profile_backup');
    if (backup) {
      try {
        profile = JSON.parse(backup);
      } catch {
        // ignore
      }
    }
    rebuildShowcaseCar();
    refreshProfileUI();
    elNetStatus.textContent = 'SOLO';
    elNetStatus.classList.remove('online');
  }
}

function clearRaceEntities() {
  if (playerMesh) {
    scene.remove(playerMesh.root);
    playerMesh = null;
  }
  for (const m of aiMeshes.values()) {
    scene.remove(m.root);
  }
  aiMeshes.clear();
  aiRacers.length = 0;

  for (const r of remotePlayers.values()) {
    scene.remove(r.mesh.root);
  }
  remotePlayers.clear();
}

function spawnRace({ mode, slotIndex = 0, roomPlayers = [], mapId = selectedMapId }) {
  if (mapId && mapId !== selectedMapId) {
    switchTrackMap(mapId);
  }
  clearRaceEntities();
  showcaseCar.root.visible = false;
  raceMode = mode;

  const upgrades = (profile.upgradesByCar && profile.upgradesByCar[profile.selectedCarId]) || {};
  const stats = computeEffectiveStats(profile.selectedCarId, upgrades);
  const startPose = track.getGridSlotPose(slotIndex);

  playerRacer = createRacerState({
    id: profile.playerId,
    name: profile.name,
    stats,
    pose: startPose,
    isAI: false,
  });
  playerMesh = createCarMesh({
    carId: profile.selectedCarId,
    bodyColor: profile.bodyColor,
    neonColor: profile.neonColor,
  });
  playerMesh.root.position.set(playerRacer.x, 0, playerRacer.z);
  playerMesh.root.rotation.y = playerRacer.yaw;
  scene.add(playerMesh.root);

  if (mode === 'solo') {
    const aiConfigs = [
      { name: 'R. Vance', carId: 'viper_drift', body: '#b91c1c', neon: '#f59e0b', skill: 0.91 },
      { name: 'K. Sato', carId: 'midnight_skyline', body: '#475569', neon: '#38bdf8', skill: 0.94 },
      { name: 'M. Cross', carId: 'phantom_hyper', body: '#ca8a04', neon: '#f59e0b', skill: 0.88 },
    ];
    aiConfigs.forEach((cfg, i) => {
      const slot = track.getGridSlotPose(i + 1);
      const aiStats = computeEffectiveStats(cfg.carId, { engine: 2, turbo: 2, handling: 2 });
      const ai = createRacerState({
        id: `ai-${i}`,
        name: cfg.name,
        stats: aiStats,
        pose: slot,
        isAI: true,
        aiSkill: cfg.skill,
      });
      const mesh = createCarMesh({
        carId: cfg.carId,
        bodyColor: cfg.body,
        neonColor: cfg.neon,
        label: cfg.name,
      });
      mesh.root.position.set(ai.x, 0, ai.z);
      mesh.root.rotation.y = ai.yaw;
      scene.add(mesh.root);
      aiRacers.push(ai);
      aiMeshes.set(ai.id, mesh);
    });
  } else {
    for (const rp of roomPlayers) {
      if (rp.playerId === profile.playerId) continue;
      ensureRemotePlayer(rp);
    }
  }

  hideAllOverlays();
  elRaceHud.classList.remove('hidden');
  appMode = 'countdown';
}

function ensureRemotePlayer(rp) {
  if (remotePlayers.has(rp.playerId)) return remotePlayers.get(rp.playerId);
  const pose = track.getGridSlotPose(rp.slotIndex || 1);
  const mesh = createCarMesh({
    carId: rp.carId || 'apex_gt',
    bodyColor: rp.bodyColor || '#dc2626',
    neonColor: rp.neonColor || '#f59e0b',
    label: rp.name || 'Rival',
  });
  mesh.root.position.set(pose.x, 0, pose.z);
  mesh.root.rotation.y = pose.yaw;
  scene.add(mesh.root);

  const entry = {
    playerId: rp.playerId,
    name: rp.name || 'Rival',
    carId: rp.carId || 'apex_gt',
    mesh,
    x: pose.x,
    z: pose.z,
    yaw: pose.yaw,
    targetX: pose.x,
    targetZ: pose.z,
    targetYaw: pose.yaw,
    speed: 0,
    steer: 0,
    drifting: false,
    nitroActive: false,
    lap: 1,
    totalProgress: 0,
    finished: false,
    finishTimeMs: null,
  };
  remotePlayers.set(rp.playerId, entry);
  return entry;
}

function runLocalCountdown() {
  elCountdownOverlay.classList.remove('hidden');
  const steps = ['3', '2', '1', 'GO'];
  let idx = 0;

  const tick = () => {
    if (appMode !== 'countdown') return;
    elCountdownText.textContent = steps[idx];
    sound.beep(idx === 3);
    if (idx === 3) {
      appMode = 'racing';
      raceStartTimeMs = performance.now();
      setTimeout(() => {
        elCountdownOverlay.classList.add('hidden');
      }, 650);
      return;
    }
    idx += 1;
    setTimeout(tick, 850);
  };
  tick();
}

function hideAllOverlays() {
  elMenuOverlay.classList.add('hidden');
  document.getElementById('garage-overlay').classList.add('hidden');
  document.getElementById('maps-overlay').classList.add('hidden');
  document.getElementById('multi-overlay').classList.add('hidden');
  document.getElementById('leaderboard-overlay').classList.add('hidden');
  document.getElementById('results-overlay').classList.add('hidden');
}

function exitToMenu() {
  appMode = 'menu';
  clearRaceEntities();
  showcaseCar.root.visible = true;
  elRaceHud.classList.add('hidden');
  elCountdownOverlay.classList.add('hidden');
  sound.updateRaceAudio({ active: false, speedRatio: 0, drifting: false, nitroActive: false });
  hideAllOverlays();
  elMenuOverlay.classList.remove('hidden');
}

async function finishRace() {
  if (appMode === 'finished') return;
  appMode = 'finished';
  sound.updateRaceAudio({ active: false, speedRatio: 0, drifting: false, nitroActive: false });

  const standings = computeRaceStandings();
  const myRank = standings.findIndex((r) => r.id === playerRacer.id) + 1;
  const totalRacers = standings.length;
  const finishMs = playerRacer.finishTimeMs || performance.now() - raceStartTimeMs;

  if (raceMode === 'multiplayer') {
    net.send({ type: 'player_finished', timeMs: Math.round(finishMs) });
  }

  let reward = Math.max(250, (totalRacers - myRank + 1) * 320);
  try {
    const res = await net.api('/api/leaderboard', {
      method: 'POST',
      body: {
        playerId: profile.playerId,
        playerName: profile.name,
        carId: profile.selectedCarId,
        timeMs: Math.round(finishMs),
        position: myRank,
        totalRacers,
        driftScore: playerRacer.driftScore,
        mode: raceMode === 'multiplayer' ? 'Multiplayer' : getMapDefinition(selectedMapId).name,
      },
    });
    if (res.profile) {
      profile = res.profile;
      reward = res.reward || reward;
      localStorage.setItem('nitro_profile_backup', JSON.stringify(profile));
      refreshProfileUI();
    }
  } catch {
    profile.cash += reward;
    localStorage.setItem('nitro_profile_backup', JSON.stringify(profile));
    refreshProfileUI();
  }

  document.getElementById('results-title').textContent =
    myRank === 1 ? 'P1 VICTORY' : `FINISHED P${myRank}`;
  document.getElementById('results-summary').innerHTML = `
    <strong>TIME:</strong> ${formatTime(finishMs)} ·
    <strong>DRIFT PTS:</strong> ${playerRacer.driftScore} ·
    <strong>PRIZE:</strong> <span class="amber">+$${reward}</span>
  `;

  document.getElementById('results-standings').innerHTML = standings
    .map(
      (r, idx) => `
      <div class="lb-row">
        <span><strong>P${idx + 1}</strong> ${r.name}</span>
        <span>${r.finished ? formatTime(r.finishTimeMs) : `Lap ${r.lap}/${TOTAL_LAPS}`}</span>
      </div>
    `
    )
    .join('');

  document.getElementById('results-overlay').classList.remove('hidden');
}

function computeRaceStandings() {
  const all = [
    {
      id: playerRacer.id,
      name: `${playerRacer.name} (YOU)`,
      totalProgress: playerRacer.totalProgress,
      finished: playerRacer.finished,
      finishTimeMs: playerRacer.finishTimeMs,
      lap: playerRacer.lap,
    },
    ...aiRacers.map((ai) => ({
      id: ai.id,
      name: ai.name,
      totalProgress: ai.totalProgress,
      finished: ai.finished,
      finishTimeMs: ai.finishTimeMs,
      lap: ai.lap,
    })),
    ...[...remotePlayers.values()].map((rp) => ({
      id: rp.playerId,
      name: rp.name,
      totalProgress: rp.totalProgress,
      finished: rp.finished,
      finishTimeMs: rp.finishTimeMs,
      lap: rp.lap,
    })),
  ];

  all.sort((a, b) => {
    if (a.finished && b.finished) return (a.finishTimeMs || 0) - (b.finishTimeMs || 0);
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
  return all;
}

function drawTachometer(speedRatio, nitroActive) {
  const ctx = tachCtx;
  const w = elTach.width;
  const h = elTach.height;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h - 12;
  const r = 68;
  const startAng = Math.PI * 1.05;
  const endAng = Math.PI * 1.95;

  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAng, endAng);
  ctx.stroke();

  const rpmRatio = Math.min(1, ((speedRatio * 4.5) % 1) * 0.65 + speedRatio * 0.45);
  const valAng = startAng + (endAng - startAng) * rpmRatio;
  ctx.strokeStyle = nitroActive ? '#38bdf8' : rpmRatio > 0.82 ? '#e11d48' : '#f59e0b';
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAng, valAng);
  ctx.stroke();
}

function drawMinimap() {
  const ctx = minimapCtx;
  const w = elMinimap.width;
  const h = elMinimap.height;
  ctx.clearRect(0, 0, w, h);

  const mapX = (x) => ((x + 175) / 620) * (w - 20) + 10;
  const mapY = (z) => ((z + 295) / 640) * (h - 20) + 10;

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  track.samples.forEach((s, i) => {
    const px = mapX(s.point.x);
    const py = mapY(s.point.z);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();

  for (const ai of aiRacers) {
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(mapX(ai.x), mapY(ai.z), 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const rp of remotePlayers.values()) {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(mapX(rp.x), mapY(rp.z), 3.8, 0, Math.PI * 2);
    ctx.fill();
  }
  if (playerRacer) {
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc(mapX(playerRacer.x), mapY(playerRacer.z), 4.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function renderGarage() {
  const carList = document.getElementById('car-list');
  const upgradeList = document.getElementById('upgrade-list');

  carList.innerHTML = CAR_CATALOG.map((car) => {
    const owned = profile.ownedCars.includes(car.id);
    const selected = profile.selectedCarId === car.id;
    return `
      <div class="car-item ${selected ? 'active' : ''}">
        <div>
          <strong>${car.name}</strong> <small style="color:#94a3b8">[${car.tier}]</small>
          <div style="font-size:0.74rem;color:#94a3b8">
            SPD ${Math.round(car.baseStats.topSpeed * 3.15)} KM/H · ACC ${car.baseStats.accel}
          </div>
        </div>
        <button class="btn-action ${selected ? 'primary' : ''}" data-select-car="${car.id}">
          ${selected ? 'ACTIVE' : owned ? 'SELECT' : `BUY $${car.price}`}
        </button>
      </div>
    `;
  }).join('');

  const curUpgrades = (profile.upgradesByCar && profile.upgradesByCar[profile.selectedCarId]) || {};
  upgradeList.innerHTML = Object.entries(UPGRADE_LABELS)
    .map(([part, label]) => {
      const lvl = curUpgrades[part] || 1;
      const maxed = lvl >= 5;
      const cost = 450 * lvl;
      return `
        <div class="upgrade-item">
          <div>
            <strong>${label}</strong>
            <div style="font-size:0.74rem;color:#f59e0b">STAGE ${lvl} / 5</div>
          </div>
          <button class="btn-action" data-upgrade-part="${part}" ${maxed ? 'disabled' : ''}>
            ${maxed ? 'MAX' : `$${cost}`}
          </button>
        </div>
      `;
    })
    .join('');

  carList.querySelectorAll('[data-select-car]').forEach((btn) => {
    btn.onclick = async () => {
      const carId = btn.dataset.selectCar;
      try {
        const res = await net.api('/api/garage/select', {
          method: 'POST',
          body: { playerId: profile.playerId, carId },
        });
        profile = res.profile;
      } catch {
        const car = getCarDefinition(carId);
        if (!profile.ownedCars.includes(carId)) {
          if (profile.cash < car.price) return;
          profile.cash -= car.price;
          profile.ownedCars.push(carId);
          profile.upgradesByCar[carId] = { engine: 1, turbo: 1, nitro: 1, handling: 1, tires: 1 };
        }
        profile.selectedCarId = carId;
      }
      localStorage.setItem('nitro_profile_backup', JSON.stringify(profile));
      rebuildShowcaseCar();
      refreshProfileUI();
      renderGarage();
    };
  });

  upgradeList.querySelectorAll('[data-upgrade-part]').forEach((btn) => {
    btn.onclick = async () => {
      const part = btn.dataset.upgradePart;
      try {
        const res = await net.api('/api/garage/upgrade', {
          method: 'POST',
          body: { playerId: profile.playerId, carId: profile.selectedCarId, part },
        });
        profile = res.profile;
      } catch {
        const upg = profile.upgradesByCar[profile.selectedCarId];
        const lvl = upg[part] || 1;
        const cost = 450 * lvl;
        if (lvl >= 5 || profile.cash < cost) return;
        profile.cash -= cost;
        upg[part] = lvl + 1;
      }
      localStorage.setItem('nitro_profile_backup', JSON.stringify(profile));
      refreshProfileUI();
      renderGarage();
    };
  });
}

function renderMaps() {
  const list = document.getElementById('map-list');
  list.innerHTML = MAP_CATALOG.map((m) => {
    const active = m.id === selectedMapId;
    return `
      <div class="map-card ${active ? 'active' : ''}">
        <div>
          <span class="map-time">${m.timeLabel}</span>
          <h4>${m.name.toUpperCase()}</h4>
          <p>${m.description}</p>
        </div>
        <button class="btn-action ${active ? 'primary' : ''}" data-pick-map="${m.id}">
          ${active ? 'SELECTED CIRCUIT' : 'SELECT LOCATION'}
        </button>
      </div>
    `;
  }).join('');

  list.querySelectorAll('[data-pick-map]').forEach((btn) => {
    btn.onclick = () => {
      switchTrackMap(btn.dataset.pickMap);
      if (net.connected && net.currentRoom) {
        net.send({ type: 'set_map', mapId: btn.dataset.pickMap });
      }
      renderMaps();
    };
  });
}

async function renderLeaderboard() {
  const table = document.getElementById('leaderboard-table');
  table.innerHTML = '<div class="lb-row">Loading timing records...</div>';
  try {
    const res = await net.api('/api/leaderboard');
    const rows = res.leaderboard || [];
    table.innerHTML = rows
      .map(
        (row, idx) => `
        <div class="lb-row">
          <span><strong>#${idx + 1}</strong> ${row.playerName} <small style="color:#94a3b8">(${row.carName} · ${row.mode || 'Circuit'})</small></span>
          <span><strong class="amber mono">${formatTime(row.bestTimeMs)}</strong></span>
        </div>
      `
      )
      .join('');
  } catch {
    table.innerHTML = '<div class="lb-row">Connect to the Node server to view global standings.</div>';
  }
}

function renderRoomLobby(room) {
  const box = document.getElementById('room-lobby-box');
  if (!room) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');
  document.getElementById('lobby-room-code').textContent = room.code;
  document.getElementById('lobby-map-name').textContent = getMapDefinition(room.mapId).name.toUpperCase();
  document.getElementById('lobby-status').textContent = room.status.toUpperCase();

  document.getElementById('lobby-players').innerHTML = room.players
    .map(
      (p) => `
      <div class="lobby-row">
        <span>${p.name} ${p.playerId === room.hostId ? '[HOST]' : ''}</span>
        <span style="color:${p.ready ? '#22c55e' : '#94a3b8'}">${p.ready ? 'READY' : 'WAITING'}</span>
      </div>
    `
    )
    .join('');

  const startBtn = document.getElementById('btn-start-multi-race');
  const isHost = room.hostId === profile.playerId;
  startBtn.disabled = !isHost && room.players.length > 1;
  startBtn.textContent = isHost ? 'LAUNCH RACE' : 'WAITING FOR HOST';
}

// Network Events
net.on('ws_status', ({ connected }) => {
  if (connected) {
    elNetStatus.textContent = 'LIVE WS';
    elNetStatus.classList.add('online');
  } else {
    elNetStatus.textContent = 'ONLINE';
    elNetStatus.classList.remove('online');
  }
});

net.on('room_joined', ({ room }) => {
  document.getElementById('multi-msg').textContent = `Connected to room ${room.code}`;
  renderRoomLobby(room);
});

net.on('room_update', ({ room }) => {
  renderRoomLobby(room);
});

net.on('player_left', ({ playerId, room }) => {
  const rp = remotePlayers.get(playerId);
  if (rp) {
    scene.remove(rp.mesh.root);
    remotePlayers.delete(playerId);
  }
  renderRoomLobby(room);
});

net.on('race_countdown', ({ room }) => {
  const me = room.players.find((p) => p.playerId === profile.playerId);
  spawnRace({
    mode: 'multiplayer',
    slotIndex: me ? me.slotIndex : 0,
    roomPlayers: room.players,
    mapId: room.mapId || selectedMapId,
  });
  elCountdownOverlay.classList.remove('hidden');
  let count = 3;
  elCountdownText.textContent = String(count);
  sound.beep(false);
  const iv = setInterval(() => {
    count -= 1;
    if (count > 0) {
      elCountdownText.textContent = String(count);
      sound.beep(false);
    } else {
      clearInterval(iv);
    }
  }, 1000);
});

net.on('race_go', () => {
  if (appMode === 'countdown') {
    elCountdownText.textContent = 'GO';
    sound.beep(true);
    appMode = 'racing';
    raceStartTimeMs = performance.now();
    setTimeout(() => {
      elCountdownOverlay.classList.add('hidden');
    }, 650);
  }
});

net.on('opponent_state', (msg) => {
  if (appMode !== 'racing' && appMode !== 'countdown') return;
  const rp = ensureRemotePlayer(msg);
  rp.targetX = msg.x;
  rp.targetZ = msg.z;
  rp.targetYaw = msg.yaw;
  rp.speed = msg.speed;
  rp.steer = msg.steer;
  rp.drifting = msg.drifting;
  rp.nitroActive = msg.nitroActive;
  rp.lap = msg.lap;
  rp.totalProgress = msg.progress + (msg.lap - 1);
  rp.finished = msg.finished;
  rp.finishTimeMs = msg.finishTimeMs;
});

net.on('error', ({ message }) => {
  document.getElementById('multi-msg').textContent = message;
});

// UI Wiring
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});

document.querySelectorAll('#touch-controls .touch-btn').forEach((btn) => {
  const ctrl = btn.dataset.ctrl;
  const setFlag = (v) => (ev) => {
    ev.preventDefault();
    sound.unlock();
    touchState[ctrl] = v;
    btn.classList.toggle('active', v);
  };
  btn.addEventListener('pointerdown', setFlag(true));
  btn.addEventListener('pointerup', setFlag(false));
  btn.addEventListener('pointercancel', setFlag(false));
  btn.addEventListener('pointerleave', setFlag(false));
});

document.getElementById('btn-sound').onclick = () => {
  sound.setEnabled(!sound.enabled);
  document.getElementById('btn-sound').textContent = sound.enabled ? 'AUDIO ON' : 'AUDIO OFF';
};

function lockLandscapeMode() {
  try {
    const el = document.documentElement;
    if (el.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    }
    if (screen.orientation && screen.orientation.lock) {
      screen.orientation.lock('landscape').catch(() => {});
    }
  } catch {
    // ignore if browser blocks orientation lock
  }
}

document.getElementById('btn-solo-race').onclick = () => {
  sound.unlock();
  lockLandscapeMode();
  spawnRace({ mode: 'solo', slotIndex: 0, mapId: selectedMapId });
  runLocalCountdown();
};

document.getElementById('btn-open-garage').onclick = () => {
  renderGarage();
  document.getElementById('garage-overlay').classList.remove('hidden');
};

document.getElementById('btn-open-maps').onclick = () => {
  renderMaps();
  document.getElementById('maps-overlay').classList.remove('hidden');
};

document.getElementById('btn-open-leaderboard').onclick = () => {
  renderLeaderboard();
  document.getElementById('leaderboard-overlay').classList.remove('hidden');
};

document.getElementById('btn-open-multi').onclick = () => {
  document.getElementById('input-driver-name').value = profile.name;
  document.getElementById('input-server-url').value = net.serverUrl;
  document.getElementById('multi-overlay').classList.remove('hidden');
};

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.onclick = () => {
    document.getElementById(btn.dataset.close).classList.add('hidden');
  };
});

document.getElementById('pick-body-color').onchange = async (e) => {
  profile.bodyColor = e.target.value;
  refreshProfileUI();
  try {
    await net.api('/api/profile', {
      method: 'POST',
      body: { playerId: profile.playerId, bodyColor: profile.bodyColor },
    });
  } catch {
    localStorage.setItem('nitro_profile_backup', JSON.stringify(profile));
  }
};

document.getElementById('pick-neon-color').onchange = async (e) => {
  profile.neonColor = e.target.value;
  refreshProfileUI();
  try {
    await net.api('/api/profile', {
      method: 'POST',
      body: { playerId: profile.playerId, neonColor: profile.neonColor },
    });
  } catch {
    localStorage.setItem('nitro_profile_backup', JSON.stringify(profile));
  }
};

async function ensureConnectedForLobby() {
  const nameInput = document.getElementById('input-driver-name').value.trim();
  const urlInput = document.getElementById('input-server-url').value.trim();
  if (urlInput) net.setServerUrl(urlInput);
  if (nameInput && nameInput !== profile.name) {
    profile.name = nameInput;
    try {
      await net.api('/api/profile', {
        method: 'POST',
        body: { playerId: profile.playerId, name: profile.name },
      });
    } catch {
      // offline
    }
  }
  await net.connectWebSocket();
}

document.getElementById('btn-connect-server').onclick = async () => {
  try {
    await ensureConnectedForLobby();
    await loadProfileFromServer();
    document.getElementById('multi-msg').textContent = `Connected to ${net.serverUrl}`;
  } catch (err) {
    document.getElementById('multi-msg').textContent = err.message;
  }
};

document.getElementById('btn-quick-room').onclick = async () => {
  try {
    await ensureConnectedForLobby();
    net.send({
      type: 'join_room',
      roomCode: 'PUBLIC',
      mapId: selectedMapId,
      playerId: profile.playerId,
      name: profile.name,
      carId: profile.selectedCarId,
      bodyColor: profile.bodyColor,
      neonColor: profile.neonColor,
    });
  } catch (err) {
    document.getElementById('multi-msg').textContent = err.message;
  }
};

document.getElementById('btn-create-room').onclick = async () => {
  try {
    await ensureConnectedForLobby();
    net.send({
      type: 'join_room',
      createNew: true,
      mapId: selectedMapId,
      playerId: profile.playerId,
      name: profile.name,
      carId: profile.selectedCarId,
      bodyColor: profile.bodyColor,
      neonColor: profile.neonColor,
    });
  } catch (err) {
    document.getElementById('multi-msg').textContent = err.message;
  }
};

document.getElementById('btn-join-code').onclick = async () => {
  const code = document.getElementById('input-room-code').value.trim().toUpperCase();
  if (!code) return;
  try {
    await ensureConnectedForLobby();
    net.send({
      type: 'join_room',
      roomCode: code,
      playerId: profile.playerId,
      name: profile.name,
      carId: profile.selectedCarId,
      bodyColor: profile.bodyColor,
      neonColor: profile.neonColor,
    });
  } catch (err) {
    document.getElementById('multi-msg').textContent = err.message;
  }
};

let myReady = false;
document.getElementById('btn-ready-toggle').onclick = () => {
  myReady = !myReady;
  net.send({
    type: 'set_ready',
    ready: myReady,
    name: profile.name,
    carId: profile.selectedCarId,
    bodyColor: profile.bodyColor,
    neonColor: profile.neonColor,
  });
};

document.getElementById('btn-start-multi-race').onclick = () => {
  sound.unlock();
  net.send({ type: 'start_race' });
};

document.getElementById('btn-leave-room').onclick = () => {
  net.send({ type: 'leave_room' });
  renderRoomLobby(null);
};

document.getElementById('btn-quit-race').onclick = exitToMenu;
document.getElementById('btn-results-menu').onclick = exitToMenu;
document.getElementById('btn-race-again').onclick = () => {
  if (raceMode === 'solo') {
    spawnRace({ mode: 'solo', slotIndex: 0, mapId: selectedMapId });
    runLocalCountdown();
  } else {
    exitToMenu();
    document.getElementById('multi-overlay').classList.remove('hidden');
  }
};

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Main Render & Physics Loop
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  if (appMode === 'menu') {
    menuOrbitAngle += dt * 0.28;
    const camX = showcaseCar.root.position.x + Math.sin(menuOrbitAngle) * 7.6;
    const camZ = showcaseCar.root.position.z + Math.cos(menuOrbitAngle) * 7.6;
    camera.position.set(camX, 2.35, camZ);
    camera.lookAt(showcaseCar.root.position.x, 0.85, showcaseCar.root.position.z);
    renderer.render(scene, camera);
    return;
  }

  const elapsedMs = appMode === 'racing' ? now - raceStartTimeMs : 0;

  if (appMode === 'racing' && playerRacer) {
    const input = getInput();
    stepRacerPhysics(playerRacer, input, track.samples, dt, elapsedMs);

    for (const ai of aiRacers) {
      const aiInput = computeAIInput(ai, track.samples, playerRacer.totalProgress);
      stepRacerPhysics(ai, aiInput, track.samples, dt, elapsedMs);
    }

    // Solid Car-to-Car Collision Resolution (never pass through another car!)
    resolveCarCollisions([playerRacer, ...aiRacers], [...remotePlayers.values()]);

    if (playerRacer.finished) {
      finishRace();
    }

    if (raceMode === 'multiplayer' && now - lastNetSendAt > 40) {
      lastNetSendAt = now;
      net.send({
        type: 'car_state',
        x: playerRacer.x,
        z: playerRacer.z,
        yaw: playerRacer.yaw,
        speed: playerRacer.speed,
        steer: playerRacer.steer,
        drifting: playerRacer.drifting,
        nitroActive: playerRacer.nitroActive,
        lap: playerRacer.lap,
        progress: playerRacer.progress,
        finished: playerRacer.finished,
        finishTimeMs: playerRacer.finishTimeMs,
      });
    }
  }

  if (playerRacer && playerMesh) {
    playerMesh.root.position.set(playerRacer.x, 0, playerRacer.z);
    playerMesh.root.rotation.order = 'YXZ';
    playerMesh.root.rotation.y = playerRacer.yaw + playerRacer.driftSlip;
    playerMesh.root.rotation.x = playerRacer.bodyPitch || 0;
    playerMesh.root.rotation.z = playerRacer.bodyRoll || 0;
    playerMesh.updateVisuals({
      speed: playerRacer.speed,
      steer: playerRacer.steer,
      braking: playerRacer.braking,
      nitroActive: playerRacer.nitroActive,
      drifting: playerRacer.drifting,
      dt,
    });

    const speedNorm = Math.min(1, Math.abs(playerRacer.speed) / 100);
    const targetFov = 64 + speedNorm * 13 + (playerRacer.nitroActive ? 10 : 0);
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();

    const camBack = 8.4 + speedNorm * 2.0;
    const camUp = 3.2 + speedNorm * 0.45;
    const camYaw = playerRacer.yaw + playerRacer.driftSlip * 0.35;
    const shake = playerRacer.nitroActive ? (Math.random() - 0.5) * 0.08 : 0;
    const targetCamX = playerRacer.x - Math.sin(camYaw) * camBack + shake;
    const targetCamZ = playerRacer.z - Math.cos(camYaw) * camBack + shake;
    camera.position.x += (targetCamX - camera.position.x) * Math.min(1, dt * 11);
    camera.position.y += (camUp - camera.position.y) * Math.min(1, dt * 8);
    camera.position.z += (targetCamZ - camera.position.z) * Math.min(1, dt * 11);
    camera.lookAt(
      playerRacer.x + Math.sin(playerRacer.yaw) * 12,
      1.1,
      playerRacer.z + Math.cos(playerRacer.yaw) * 12
    );

    const kmh = Math.round(Math.abs(playerRacer.speed) * 3.15);
    document.getElementById('hud-speed').textContent = String(kmh);
    document.getElementById('hud-gear').textContent =
      kmh < 4 ? 'N' : `G${Math.min(6, Math.max(1, Math.ceil(kmh / 46)))}`;
    document.getElementById('hud-nitro-pct').textContent = `${Math.round(playerRacer.nitro)}%`;
    document.getElementById('hud-nitro-fill').style.width = `${playerRacer.nitro}%`;
    document.getElementById('hud-lap').textContent = String(playerRacer.lap);
    document.getElementById('hud-time').textContent = formatTime(elapsedMs);
    document.getElementById('hud-drift').textContent = String(playerRacer.driftScore);
    drawTachometer(speedNorm, playerRacer.nitroActive);

    const standings = computeRaceStandings();
    const myRank = standings.findIndex((r) => r.id === playerRacer.id) + 1;
    document.getElementById('hud-pos').textContent = String(myRank);
    document.querySelector('#hud-pos + small').textContent = `/${standings.length}`;

    sound.updateRaceAudio({
      active: appMode === 'racing',
      speedRatio: speedNorm,
      drifting: playerRacer.drifting,
      nitroActive: playerRacer.nitroActive,
    });
  }

  for (const ai of aiRacers) {
    const m = aiMeshes.get(ai.id);
    if (!m) continue;
    m.root.position.set(ai.x, 0, ai.z);
    m.root.rotation.order = 'YXZ';
    m.root.rotation.y = ai.yaw + ai.driftSlip;
    m.root.rotation.x = ai.bodyPitch || 0;
    m.root.rotation.z = ai.bodyRoll || 0;
    m.updateVisuals({
      speed: ai.speed,
      steer: ai.steer,
      braking: ai.braking,
      nitroActive: ai.nitroActive,
      drifting: ai.drifting,
      dt,
    });
  }

  for (const rp of remotePlayers.values()) {
    rp.x += (rp.targetX - rp.x) * Math.min(1, dt * 15);
    rp.z += (rp.targetZ - rp.z) * Math.min(1, dt * 15);
    rp.yaw += (rp.targetYaw - rp.yaw) * Math.min(1, dt * 15);
    rp.mesh.root.position.set(rp.x, 0, rp.z);
    rp.mesh.root.rotation.y = rp.yaw;
    rp.mesh.updateVisuals({
      speed: rp.speed,
      steer: rp.steer,
      braking: false,
      nitroActive: rp.nitroActive,
      drifting: rp.drifting,
      dt,
    });
  }

  drawMinimap();
  renderer.render(scene, camera);
}

loadProfileFromServer();
requestAnimationFrame(animate);
