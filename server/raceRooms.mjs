import { WebSocket } from 'ws';

const MAX_ROOM_PLAYERS = 6;

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class RaceRoomManager {
  constructor() {
    this.rooms = new Map();
  }

  getRoomListSummary() {
    const list = [];
    for (const room of this.rooms.values()) {
      list.push({
        code: room.code,
        status: room.status,
        playerCount: room.players.size,
        maxPlayers: MAX_ROOM_PLAYERS,
        hostName: room.hostName,
      });
    }
    return list;
  }

  getStats() {
    let playersOnline = 0;
    for (const room of this.rooms.values()) {
      playersOnline += room.players.size;
    }
    return {
      playersOnline,
      activeRooms: this.rooms.size,
    };
  }

  joinOrCreateRoom(ws, payload) {
    this.leaveCurrentRoom(ws);

    const requestedCode = String(payload.roomCode || 'PUBLIC')
      .trim()
      .toUpperCase()
      .slice(0, 8);
    const createNew = Boolean(payload.createNew);

    let code = requestedCode;
    if (createNew) {
      do {
        code = generateRoomCode();
      } while (this.rooms.has(code));
    }

    let room = this.rooms.get(code);
    if (!room) {
      room = {
        code,
        status: 'lobby', // lobby | countdown | racing | finished
        mapId: payload.mapId || 'bayview',
        hostId: payload.playerId,
        hostName: payload.name || 'StreetRacer',
        players: new Map(),
        raceStartedAt: null,
        countdownTimer: null,
        finishOrder: [],
      };
      this.rooms.set(code, room);
    }

    if (room.players.size >= MAX_ROOM_PLAYERS) {
      this.send(ws, {
        type: 'error',
        message: `Room ${code} is full (${MAX_ROOM_PLAYERS}/${MAX_ROOM_PLAYERS}).`,
      });
      return;
    }

    const slotIndex = this.assignSlotIndex(room);
    const player = {
      ws,
      playerId: payload.playerId,
      name: String(payload.name || 'StreetRacer').slice(0, 18),
      carId: payload.carId || 'apex_gt',
      bodyColor: payload.bodyColor || '#00d2ff',
      neonColor: payload.neonColor || '#00f6ff',
      ready: false,
      slotIndex,
      state: {
        x: 0,
        z: 0,
        yaw: 0,
        speed: 0,
        steer: 0,
        drifting: false,
        nitroActive: false,
        lap: 1,
        progress: 0,
        finished: false,
        finishTimeMs: null,
      },
    };

    room.players.set(payload.playerId, player);
    ws._roomCode = code;
    ws._playerId = payload.playerId;

    this.send(ws, {
      type: 'room_joined',
      room: this.serializeRoom(room),
      you: payload.playerId,
      slotIndex,
    });

    this.broadcastRoom(room, {
      type: 'room_update',
      room: this.serializeRoom(room),
    });
  }

  assignSlotIndex(room) {
    const used = new Set();
    for (const p of room.players.values()) {
      used.add(p.slotIndex);
    }
    for (let i = 0; i < MAX_ROOM_PLAYERS; i += 1) {
      if (!used.has(i)) return i;
    }
    return 0;
  }

  leaveCurrentRoom(ws) {
    const code = ws._roomCode;
    const playerId = ws._playerId;
    if (!code || !playerId) return;

    const room = this.rooms.get(code);
    ws._roomCode = null;
    ws._playerId = null;
    if (!room) return;

    room.players.delete(playerId);

    if (room.players.size === 0) {
      if (room.countdownTimer) clearTimeout(room.countdownTimer);
      this.rooms.delete(code);
      return;
    }

    if (room.hostId === playerId) {
      const nextHost = room.players.values().next().value;
      room.hostId = nextHost.playerId;
      room.hostName = nextHost.name;
    }

    this.broadcastRoom(room, {
      type: 'player_left',
      playerId,
      room: this.serializeRoom(room),
    });
  }

  handleMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    switch (msg.type) {
      case 'join_room':
        this.joinOrCreateRoom(ws, msg);
        break;
      case 'leave_room':
        this.leaveCurrentRoom(ws);
        break;
      case 'list_rooms':
        this.send(ws, { type: 'rooms_list', rooms: this.getRoomListSummary() });
        break;
      case 'set_ready':
        this.handleSetReady(ws, Boolean(msg.ready), msg);
        break;
      case 'set_map':
        this.handleSetMap(ws, msg.mapId);
        break;
      case 'start_race':
        this.handleStartRace(ws);
        break;
      case 'car_state':
        this.handleCarState(ws, msg);
        break;
      case 'player_finished':
        this.handlePlayerFinished(ws, msg);
        break;
      case 'ping':
        this.send(ws, { type: 'pong', ts: msg.ts });
        break;
      default:
        break;
    }
  }

  handleSetReady(ws, ready, msg) {
    const room = this.rooms.get(ws._roomCode);
    if (!room) return;
    const player = room.players.get(ws._playerId);
    if (!player) return;

    player.ready = ready;
    if (msg.carId) player.carId = msg.carId;
    if (msg.bodyColor) player.bodyColor = msg.bodyColor;
    if (msg.neonColor) player.neonColor = msg.neonColor;
    if (msg.name) player.name = String(msg.name).slice(0, 18);

    this.broadcastRoom(room, {
      type: 'room_update',
      room: this.serializeRoom(room),
    });
  }

  handleSetMap(ws, mapId) {
    const room = this.rooms.get(ws._roomCode);
    if (!room) return;
    if (room.hostId !== ws._playerId) return;
    if (['bayview', 'redrock', 'harbor'].includes(mapId)) {
      room.mapId = mapId;
      this.broadcastRoom(room, {
        type: 'room_update',
        room: this.serializeRoom(room),
      });
    }
  }

  handleStartRace(ws) {
    const room = this.rooms.get(ws._roomCode);
    if (!room) return;
    if (room.hostId !== ws._playerId && room.players.size > 1) {
      this.send(ws, { type: 'error', message: 'Only the room host can start the race.' });
      return;
    }
    if (room.status === 'countdown' || room.status === 'racing') return;

    room.status = 'countdown';
    room.finishOrder = [];
    for (const p of room.players.values()) {
      p.state.finished = false;
      p.state.finishTimeMs = null;
      p.state.lap = 1;
      p.state.progress = 0;
    }

    const countdownStart = Date.now() + 3400;
    this.broadcastRoom(room, {
      type: 'race_countdown',
      room: this.serializeRoom(room),
      goAt: countdownStart,
    });

    if (room.countdownTimer) clearTimeout(room.countdownTimer);
    room.countdownTimer = setTimeout(() => {
      if (!this.rooms.has(room.code)) return;
      room.status = 'racing';
      room.raceStartedAt = Date.now();
      this.broadcastRoom(room, {
        type: 'race_go',
        startedAt: room.raceStartedAt,
        room: this.serializeRoom(room),
      });
    }, 3400);
  }

  handleCarState(ws, msg) {
    const room = this.rooms.get(ws._roomCode);
    if (!room) return;
    const player = room.players.get(ws._playerId);
    if (!player) return;

    player.state = {
      x: Number(msg.x) || 0,
      z: Number(msg.z) || 0,
      yaw: Number(msg.yaw) || 0,
      speed: Number(msg.speed) || 0,
      steer: Number(msg.steer) || 0,
      drifting: Boolean(msg.drifting),
      nitroActive: Boolean(msg.nitroActive),
      lap: Number(msg.lap) || 1,
      progress: Number(msg.progress) || 0,
      finished: Boolean(msg.finished),
      finishTimeMs: msg.finishTimeMs || null,
    };

    this.broadcastOthers(
      room,
      player.playerId,
      {
        type: 'opponent_state',
        playerId: player.playerId,
        name: player.name,
        carId: player.carId,
        bodyColor: player.bodyColor,
        neonColor: player.neonColor,
        slotIndex: player.slotIndex,
        ...player.state,
      }
    );
  }

  handlePlayerFinished(ws, msg) {
    const room = this.rooms.get(ws._roomCode);
    if (!room) return;
    const player = room.players.get(ws._playerId);
    if (!player) return;

    if (!player.state.finished) {
      player.state.finished = true;
      player.state.finishTimeMs = Number(msg.timeMs) || Date.now() - (room.raceStartedAt || Date.now());
      room.finishOrder.push({
        playerId: player.playerId,
        name: player.name,
        carId: player.carId,
        timeMs: player.state.finishTimeMs,
        position: room.finishOrder.length + 1,
      });
    }

    const allFinished = [...room.players.values()].every((p) => p.state.finished);
    if (allFinished) {
      room.status = 'lobby';
      for (const p of room.players.values()) {
        p.ready = false;
      }
    }

    this.broadcastRoom(room, {
      type: 'race_standings',
      finishOrder: room.finishOrder,
      allFinished,
      room: this.serializeRoom(room),
    });
  }

  serializeRoom(room) {
    return {
      code: room.code,
      status: room.status,
      mapId: room.mapId || 'bayview',
      hostId: room.hostId,
      hostName: room.hostName,
      players: [...room.players.values()].map((p) => ({
        playerId: p.playerId,
        name: p.name,
        carId: p.carId,
        bodyColor: p.bodyColor,
        neonColor: p.neonColor,
        ready: p.ready,
        slotIndex: p.slotIndex,
      })),
    };
  }

  send(ws, data) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data));
    }
  }

  broadcastRoom(room, data) {
    const encoded = JSON.stringify(data);
    for (const p of room.players.values()) {
      if (p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(encoded);
      }
    }
  }

  broadcastOthers(room, senderId, data) {
    const encoded = JSON.stringify(data);
    for (const p of room.players.values()) {
      if (p.playerId !== senderId && p.ws.readyState === WebSocket.OPEN) {
        p.ws.send(encoded);
      }
    }
  }
}
