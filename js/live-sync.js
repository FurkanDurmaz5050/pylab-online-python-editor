// Real-time Live Keyboard Sync (Teacher <-> Student)
// Hybrid dual-transport: MQTT over WSS (works across 4G/5G CGNAT, Safari, iOS, Chrome)
// + PeerJS WebRTC DataChannel over port 443 (P2P backup if non-443 ports are firewalled).
// Zero backend required, works 100% free on static GitHub Pages.

const MQTT_CDN = 'https://cdn.jsdelivr.net/npm/mqtt@5/dist/mqtt.min.js';
const PEERJS_CDN = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js';

const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081'
];

const PEER_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 8) {
  const bytes = new Uint8Array(length);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return code;
}

export function sanitizeRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Load failed: ${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = '1';
      resolve();
    };
    script.onerror = () => reject(new Error(`Load failed: ${src}`));
    document.head.appendChild(script);
  });
}

export class LiveSync {
  constructor({ role, roomCode, getCode, onStatus, onRemoteCode, onRemoteRan }) {
    this.role = role; // 'teacher' | 'student'
    this.roomCode = sanitizeRoomCode(roomCode);
    this.clientId = `${role}-${generateRoomCode(6)}`;
    this.getCode = getCode;
    this.onStatus = onStatus;
    this.onRemoteCode = onRemoteCode;
    this.onRemoteRan = onRemoteRan;

    this.destroyed = false;
    this.seq = 0;
    this.lastSeqBySender = new Map();
    this.peerConnected = false;
    this.lastPeerSeen = 0;

    // MQTT state
    this.mqttClient = null;
    this.mqttConnected = false;
    this.mqttBrokerIdx = 0;
    this.mqttTopic = `pylab-live-v1/room/${this.roomCode}`;

    // PeerJS state
    this.peer = null;
    this.peerConns = new Set();

    // Timers & throttle
    this.heartbeatTimer = null;
    this.throttleTimer = null;
    this.pendingCodePayload = null;
    this.lastSentAt = 0;

    this._onBeforeUnload = () => {
      this._sendRaw({ type: 'bye' });
    };
  }

  async start() {
    if (this.destroyed) return;
    window.addEventListener('beforeunload', this._onBeforeUnload);
    this.onStatus?.('connecting');

    // Boot MQTT-WSS and PeerJS in parallel for maximum network resilience
    this._startMqtt();
    this._startPeerJs();

    this.heartbeatTimer = setInterval(() => {
      if (this.destroyed) return;
      if (this.role === 'student') {
        this._sendRaw({ type: this.peerConnected ? 'ping' : 'hello' });
      } else if (this.role === 'teacher') {
        if (!this.peerConnected) {
          this._sendRaw({ type: 'teacher_ready' });
        } else {
          this._sendRaw({ type: 'ping' });
        }
      }

      // Mark peer offline if silent for > 18s
      if (this.peerConnected && Date.now() - this.lastPeerSeen > 18000) {
        this.peerConnected = false;
        this.onStatus?.(this.role === 'teacher' ? 'waiting' : 'connecting');
      }
    }, 3500);
  }

  async _startMqtt() {
    try {
      await loadScript(MQTT_CDN);
      if (this.destroyed || !window.mqtt) return;
      this._connectMqttBroker(0);
    } catch {
      // PeerJS remains active if MQTT script cannot load
    }
  }

  _connectMqttBroker(idx) {
    if (this.destroyed || idx >= MQTT_BROKERS.length) return;
    this.mqttBrokerIdx = idx;

    if (this.mqttClient) {
      try { this.mqttClient.end(true); } catch { /* ignore */ }
      this.mqttClient = null;
    }

    const url = MQTT_BROKERS[idx];
    let switched = false;

    const client = window.mqtt.connect(url, {
      clientId: `pylab_${this.clientId}_${Math.floor(Math.random() * 9999)}`,
      clean: true,
      connectTimeout: 5500,
      reconnectPeriod: 4000,
      keepalive: 30,
    });
    this.mqttClient = client;

    const fallbackTimer = setTimeout(() => {
      if (!this.mqttConnected && !this.destroyed && !switched) {
        switched = true;
        this._connectMqttBroker(idx + 1);
      }
    }, 6000);

    client.on('connect', () => {
      clearTimeout(fallbackTimer);
      if (this.destroyed) return;
      this.mqttConnected = true;
      client.subscribe(this.mqttTopic, { qos: 0 }, (err) => {
        if (err || this.destroyed) return;
        this._onTransportReady();
      });
    });

    client.on('message', (_topic, payload) => {
      if (this.destroyed) return;
      try {
        const msg = JSON.parse(payload.toString());
        this._handleIncoming(msg);
      } catch {
        // ignore malformed packets
      }
    });

    client.on('error', () => {
      if (!this.mqttConnected && !this.destroyed && !switched) {
        switched = true;
        clearTimeout(fallbackTimer);
        this._connectMqttBroker(idx + 1);
      }
    });

    client.on('close', () => {
      this.mqttConnected = false;
    });
  }

  async _startPeerJs() {
    try {
      await loadScript(PEERJS_CDN);
      if (this.destroyed || typeof window.Peer !== 'function') return;

      const hostPeerId = `pylab-host-${this.roomCode.toLowerCase()}`;
      const myPeerId = this.role === 'teacher' ? hostPeerId : undefined;
      const peer = new window.Peer(myPeerId, {
        config: { iceServers: PEER_ICE_SERVERS }
      });
      this.peer = peer;

      peer.on('open', () => {
        if (this.destroyed) return;
        if (this.role === 'teacher') {
          this._onTransportReady();
        } else {
          this._dialTeacherPeer(hostPeerId);
        }
      });

      peer.on('connection', (conn) => {
        if (this.destroyed) return;
        this._attachPeerConn(conn);
      });

      peer.on('error', () => {
        // MQTT-WSS seamlessly handles traffic if WebRTC/PeerJS fails
      });
    } catch {
      // MQTT-WSS remains active
    }
  }

  _dialTeacherPeer(hostPeerId) {
    if (!this.peer || this.destroyed) return;
    try {
      const conn = this.peer.connect(hostPeerId, { reliable: true });
      this._attachPeerConn(conn);
    } catch {
      // ignore
    }
  }

  _attachPeerConn(conn) {
    conn.on('open', () => {
      if (this.destroyed) return;
      this.peerConns.add(conn);
      this._onTransportReady();
      if (this.role === 'student') {
        this._sendRaw({ type: 'hello' });
      } else {
        this._sendRaw({ type: 'welcome', code: this.getCode?.() ?? '' });
      }
    });

    conn.on('data', (data) => {
      if (this.destroyed) return;
      if (data && typeof data === 'object') {
        this._handleIncoming(data);
      }
    });

    conn.on('close', () => {
      this.peerConns.delete(conn);
    });

    conn.on('error', () => {
      this.peerConns.delete(conn);
    });
  }

  _onTransportReady() {
    if (!this.peerConnected) {
      this.onStatus?.(this.role === 'teacher' ? 'waiting' : 'connecting');
    }
    if (this.role === 'student') {
      this._sendRaw({ type: 'hello' });
    } else {
      this._sendRaw({ type: 'teacher_ready' });
    }
  }

  _sendRaw(payload) {
    if (this.destroyed) return;
    const envelope = {
      ...payload,
      from: this.clientId,
      role: this.role,
      seq: ++this.seq,
      ts: Date.now()
    };

    // Prefer open P2P DataChannel(s) when available
    let sentViaPeer = false;
    for (const conn of this.peerConns) {
      if (conn.open) {
        try {
          conn.send(envelope);
          sentViaPeer = true;
        } catch {
          // ignore
        }
      }
    }

    // Also publish via MQTT-WSS when no P2P channel is open (or for handshake messages)
    const isHandshake = payload.type === 'hello' || payload.type === 'welcome' || payload.type === 'teacher_ready' || payload.type === 'bye';
    if ((!sentViaPeer || isHandshake) && this.mqttConnected && this.mqttClient) {
      try {
        this.mqttClient.publish(this.mqttTopic, JSON.stringify(envelope), { qos: 0 });
      } catch {
        // ignore
      }
    }
  }

  _handleIncoming(msg) {
    if (!msg || !msg.from || msg.from === this.clientId) return;

    // Deduplicate messages delivered across multiple transports
    const prevSeq = this.lastSeqBySender.get(msg.from) || 0;
    if (typeof msg.seq === 'number' && msg.seq <= prevSeq) return;
    if (typeof msg.seq === 'number') this.lastSeqBySender.set(msg.from, msg.seq);

    const isOppositeRole = msg.role && msg.role !== this.role;
    if (isOppositeRole) {
      this.lastPeerSeen = Date.now();
      if (!this.peerConnected && msg.type !== 'bye') {
        this.peerConnected = true;
        this.onStatus?.('connected');
      }
    }

    if (this.role === 'teacher' && msg.role === 'student') {
      if (msg.type === 'hello') {
        this._sendRaw({ type: 'welcome', code: this.getCode?.() ?? '' });
      } else if (msg.type === 'code' && typeof msg.code === 'string') {
        this.onRemoteCode?.(msg.code, true);
      } else if (msg.type === 'bye') {
        this.peerConnected = false;
        this.onStatus?.('waiting');
      }
    } else if (this.role === 'student' && msg.role === 'teacher') {
      if (msg.type === 'teacher_ready') {
        this._sendRaw({ type: 'hello' });
      } else if (msg.type === 'welcome' && typeof msg.code === 'string') {
        this.onRemoteCode?.(msg.code, { isWelcome: true });
      } else if (msg.type === 'code' && typeof msg.code === 'string') {
        this.onRemoteCode?.(msg.code, { isWelcome: false });
      } else if (msg.type === 'ran') {
        this.onRemoteRan?.();
      } else if (msg.type === 'bye') {
        this.peerConnected = false;
        this.onStatus?.('connecting');
      }
    }
  }

  // Send live code updates (30ms leading + trailing throttle for instant, smooth typing)
  sendCode(code) {
    if (this.destroyed) return;
    const now = Date.now();
    this.pendingCodePayload = code;

    const flush = () => {
      if (this.destroyed || this.pendingCodePayload === null) return;
      const toSend = this.pendingCodePayload;
      this.pendingCodePayload = null;
      this.lastSentAt = Date.now();
      this._sendRaw({ type: 'code', code: toSend });
    };

    if (now - this.lastSentAt >= 35) {
      clearTimeout(this.throttleTimer);
      this.throttleTimer = null;
      flush();
    } else if (!this.throttleTimer) {
      this.throttleTimer = setTimeout(() => {
        this.throttleTimer = null;
        flush();
      }, 35);
    }
  }

  notifyTeacherRan() {
    if (this.destroyed || this.role !== 'teacher') return;
    this._sendRaw({ type: 'ran' });
  }

  destroy() {
    if (this.destroyed) return;
    this._sendRaw({ type: 'bye' });
    this.destroyed = true;
    this.peerConnected = false;

    window.removeEventListener('beforeunload', this._onBeforeUnload);
    clearInterval(this.heartbeatTimer);
    clearTimeout(this.throttleTimer);

    for (const conn of this.peerConns) {
      try { conn.close(); } catch { /* ignore */ }
    }
    this.peerConns.clear();

    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
      this.peer = null;
    }

    if (this.mqttClient) {
      try { this.mqttClient.end(true); } catch { /* ignore */ }
      this.mqttClient = null;
    }
  }
}
