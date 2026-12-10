import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { CAR_CATALOG } from './catalog.mjs';
import {
  buyOrSelectCar,
  getLeaderboard,
  getProfile,
  recordRaceResult,
  updateProfile,
  upgradePart,
} from './store.mjs';
import { RaceRoomManager } from './raceRooms.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WWW_DIR = path.join(ROOT_DIR, 'www');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const roomManager = new RaceRoomManager();

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 1024 * 64) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  let filePath = path.join(WWW_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!filePath.startsWith(WWW_DIR)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(WWW_DIR, 'index.html');
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Web bundle not found. Run pnpm build:web first.');
    return;
  }

  const ext = path.extname(filePath);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      const stats = roomManager.getStats();
      sendJson(res, 200, { ok: true, ...stats, serverTime: Date.now() });
      return;
    }

    if (pathname === '/api/catalog' && req.method === 'GET') {
      sendJson(res, 200, { cars: CAR_CATALOG });
      return;
    }

    if (pathname === '/api/rooms' && req.method === 'GET') {
      sendJson(res, 200, { rooms: roomManager.getRoomListSummary() });
      return;
    }

    if (pathname === '/api/profile' && req.method === 'GET') {
      const playerId = url.searchParams.get('playerId') || 'guest-default';
      const nameHint = url.searchParams.get('name') || undefined;
      sendJson(res, 200, { profile: getProfile(playerId, nameHint), cars: CAR_CATALOG });
      return;
    }

    if (pathname === '/api/profile' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const playerId = String(body.playerId || 'guest-default');
      sendJson(res, 200, { profile: updateProfile(playerId, body) });
      return;
    }

    if (pathname === '/api/garage/select' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const profile = buyOrSelectCar(String(body.playerId || 'guest-default'), String(body.carId || ''));
      sendJson(res, 200, { profile });
      return;
    }

    if (pathname === '/api/garage/upgrade' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const profile = upgradePart(
        String(body.playerId || 'guest-default'),
        String(body.carId || ''),
        String(body.part || '')
      );
      sendJson(res, 200, { profile });
      return;
    }

    if (pathname === '/api/leaderboard' && req.method === 'GET') {
      sendJson(res, 200, { leaderboard: getLeaderboard() });
      return;
    }

    if (pathname === '/api/leaderboard' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = recordRaceResult(body);
      sendJson(res, 200, result);
      return;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    serveStatic(req, res, pathname);
  } catch (err) {
    const status = err.statusCode || 500;
    sendJson(res, status, { error: err.message || 'Server error' });
  }
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    roomManager.handleMessage(ws, data);
  });

  ws.on('close', () => {
    roomManager.leaveCurrentRoom(ws);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Nitro Apex 3D server running at http://${HOST}:${PORT}`);
});
