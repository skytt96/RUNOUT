/* RUNOUT — minimal Discord Rich Presence client over Discord's local IPC
   (Windows named pipe discord-ipc-0…9, a Unix socket elsewhere). No server, no
   OAuth: handshake with the Application ID, then SET_ACTIVITY. Main process only. */
'use strict';
const net = require('net');
const path = require('path');

const OP = { HANDSHAKE: 0, FRAME: 1, CLOSE: 2, PING: 3, PONG: 4 };

function pipePath(i) {
  if (process.platform === 'win32') return `\\\\?\\pipe\\discord-ipc-${i}`;
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || '/tmp';
  return path.join(base.replace(/\/$/, ''), `discord-ipc-${i}`);
}
function encode(op, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0); head.writeInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

class DiscordIPC {
  constructor(clientId) {
    this.clientId = String(clientId);
    this.sock = null; this.ready = false; this.user = null; this.lastError = null;
    this.buf = Buffer.alloc(0); this.waits = new Map(); this.onClose = null;
  }
  // Try pipes 0–9; resolves true once Discord says READY.
  async connect() {
    for (let i = 0; i < 10; i++) {
      try { await this._open(pipePath(i)); return true; } catch (e) { this.lastError = e.message; }
    }
    return false;
  }
  _open(p) {
    return new Promise((resolve, reject) => {
      const s = net.createConnection(p);
      let settled = false;
      const fail = err => { if (settled) return; settled = true; try { s.destroy(); } catch {} reject(err); };
      const timer = setTimeout(() => fail(new Error('Discord did not answer')), 4000);
      s.once('error', fail);
      s.once('connect', () => {
        this.sock = s; this.buf = Buffer.alloc(0);
        s.on('data', d => this._data(d));
        s.write(encode(OP.HANDSHAKE, { v: 1, client_id: this.clientId }));
        this._readyCb = (ok, err) => {
          clearTimeout(timer); if (settled) return; settled = true;
          if (!ok) { try { s.destroy(); } catch {} this.sock = null; return reject(err); }
          s.removeListener('error', fail);
          s.on('error', e => { this.lastError = e.message; });
          s.on('close', () => this._closed());
          resolve();
        };
      });
    });
  }
  _data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 8) {
      const op = this.buf.readInt32LE(0), len = this.buf.readInt32LE(4);
      if (this.buf.length < 8 + len) break;
      let msg = null; try { msg = JSON.parse(this.buf.slice(8, 8 + len).toString('utf8')); } catch {}
      this.buf = this.buf.slice(8 + len);
      this._message(op, msg);
    }
  }
  _message(op, msg) {
    if (op === OP.PING) { try { this.sock.write(encode(OP.PONG, msg)); } catch {} return; }
    if (op === OP.CLOSE) { this.lastError = msg?.message || 'Discord closed the connection'; if (this._readyCb) this._readyCb(false, new Error(this.lastError)); this._readyCb = null; try { this.sock?.destroy(); } catch {} return; }
    if (!msg) return;
    if (msg.cmd === 'DISPATCH' && msg.evt === 'READY') {
      this.ready = true; this.user = msg.data?.user || null; this.lastError = null;
      if (this._readyCb) this._readyCb(true); this._readyCb = null; return;
    }
    if (msg.nonce && this.waits.has(msg.nonce)) {
      const w = this.waits.get(msg.nonce); this.waits.delete(msg.nonce);
      if (msg.evt === 'ERROR') { this.lastError = msg.data?.message || 'Discord rejected the update'; w(false); } else w(true);
    }
  }
  _closed() {
    const was = this.ready;
    this.ready = false; this.sock = null;
    for (const w of this.waits.values()) w(false); this.waits.clear();
    if (was && this.onClose) this.onClose();
  }
  // activity: Discord activity object, or null to clear. Resolves true when accepted.
  setActivity(activity) {
    if (!this.ready || !this.sock) return Promise.resolve(false);
    const nonce = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    return new Promise(resolve => {
      const t = setTimeout(() => { this.waits.delete(nonce); resolve(false); }, 5000);
      this.waits.set(nonce, ok => { clearTimeout(t); resolve(ok); });
      try { this.sock.write(encode(OP.FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: activity || undefined }, nonce })); }
      catch (e) { clearTimeout(t); this.waits.delete(nonce); this.lastError = e.message; resolve(false); }
    });
  }
  close() {
    const s = this.sock; this.ready = false; this.sock = null; this.onClose = null;
    if (!s) return;
    try { s.write(encode(OP.CLOSE, {})); } catch {}
    try { s.end(); } catch {}
    setTimeout(() => { try { s.destroy(); } catch {} }, 300);
  }
}

module.exports = { DiscordIPC, encode, pipePath };
