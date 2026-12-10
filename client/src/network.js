function generatePlayerId() {
  return `racer-${Math.random().toString(36).slice(2, 10)}`;
}

export function resolveDefaultServerUrl() {
  const saved = localStorage.getItem('nitro_server_url');
  if (saved) return saved;
  if (
    typeof window !== 'undefined' &&
    window.location &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:') &&
    window.location.host &&
    !window.location.host.includes('localhost:0')
  ) {
    return window.location.origin;
  }
  return 'http://127.0.0.1:3000';
}

export class GameNetwork {
  constructor() {
    let pid = localStorage.getItem('nitro_player_id');
    if (!pid) {
      pid = generatePlayerId();
      localStorage.setItem('nitro_player_id', pid);
    }
    this.playerId = pid;
    this.serverUrl = resolveDefaultServerUrl();
    this.ws = null;
    this.connected = false;
    this.currentRoom = null;
    this.listeners = new Map();
  }

  setServerUrl(url) {
    const cleaned = String(url || '').trim().replace(/\/+$/, '');
    if (!cleaned) return;
    this.serverUrl = cleaned;
    localStorage.setItem('nitro_server_url', cleaned);
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
  }

  emit(event, data) {
    const list = this.listeners.get(event) || [];
    for (const fn of list) fn(data);
  }

  async api(path, options = {}) {
    const res = await fetch(`${this.serverUrl}${path}`, {
      headers: { 'Content-Type': 'application/json' },
      ...options,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  connectWebSocket() {
    return new Promise((resolve, reject) => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }
      if (this.ws) {
        this.ws.close();
      }
      const wsUrl = this.serverUrl.replace(/^http/, 'ws') + '/ws';
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      const timer = setTimeout(() => {
        if (!this.connected) reject(new Error('WebSocket connection timeout'));
      }, 4500);

      ws.onopen = () => {
        clearTimeout(timer);
        this.connected = true;
        this.emit('ws_status', { connected: true });
        resolve();
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.room) this.currentRoom = msg.room;
          this.emit(msg.type, msg);
        } catch {
          // ignore malformed packet
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this.currentRoom = null;
        this.emit('ws_status', { connected: false });
      };

      ws.onerror = () => {
        clearTimeout(timer);
        this.connected = false;
        this.emit('ws_status', { connected: false });
        reject(new Error('Could not connect to WebSocket server'));
      };
    });
  }

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }
}
