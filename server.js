// TalkRandom server: matches two strangers, relays text chat,
// and passes the voice-call setup (WebRTC) between them.
// Voice itself goes directly between the two browsers, not through this server.
// No messages are saved anywhere.

const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

// ---- Safety settings (change these as you like) ----
const MAX_MSG_LEN = 500;            // longest chat message
const MSG_LIMIT = 6;                // max messages...
const MSG_WINDOW_MS = 5000;         // ...per 5 seconds (stops spam)
const REPORTS_TO_BAN = 3;           // reports from different people before a ban
const REPORT_WINDOW_MS = 24 * 60 * 60 * 1000;
const BAN_MS = 24 * 60 * 60 * 1000; // ban length: 24 hours
const BLOCKED_WORDS = [];           // add words you want hidden, e.g. ['badword1', 'badword2']

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_req, res) => res.send('ok'));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

let nextId = 1;
let waiting = [];                 // people looking for a partner
const reports = new Map();        // ip -> [{ from, time }]
const bans = new Map();           // ip -> ban end time

function getIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  return (fwd ? fwd.split(',')[0] : req.socket.remoteAddress || '').trim();
}

function send(ws, obj) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function isBanned(ip) {
  const until = bans.get(ip);
  if (!until) return false;
  if (Date.now() > until) { bans.delete(ip); return false; }
  return true;
}

function cleanText(text) {
  let t = String(text).slice(0, MAX_MSG_LEN).trim();
  // Block links (common for scams and spam)
  t = t.replace(/(https?:\/\/|www\.)\S+/gi, '[link removed]');
  t = t.replace(/\b[a-z0-9-]+\.(com|net|org|io|xyz|ru|ly|gg|me|co|app|link|site|online)\b\S*/gi, '[link removed]');
  for (const w of BLOCKED_WORDS) {
    if (!w) continue;
    const re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    t = t.replace(re, '*'.repeat(w.length));
  }
  return t;
}

function broadcastOnline() {
  const count = wss.clients.size;
  for (const c of wss.clients) send(c, { type: 'online', count });
}

function removeFromQueue(ws) {
  waiting = waiting.filter((w) => w !== ws);
}

function endChat(ws, reasonForPartner) {
  const p = ws.partner;
  if (p) {
    p.partner = null;
    send(p, { type: 'partner-left', reason: reasonForPartner || 'left' });
  }
  ws.partner = null;
}

function tryMatch(ws) {
  // Find someone waiting who is not you and not the person you just left
  const idx = waiting.findIndex(
    (w) => w !== ws && w.readyState === 1 && w.id !== ws.lastPartnerId && w.lastPartnerId !== ws.id
  );
  if (idx === -1) {
    if (!waiting.includes(ws)) waiting.push(ws);
    send(ws, { type: 'waiting' });
    return;
  }
  const other = waiting.splice(idx, 1)[0];
  removeFromQueue(ws);
  ws.partner = other;
  other.partner = ws;
  ws.lastPartnerId = other.id;
  other.lastPartnerId = ws.id;
  ws.reportedThisChat = false;
  other.reportedThisChat = false;
  // One side starts the voice connection
  send(ws, { type: 'matched', initiator: true });
  send(other, { type: 'matched', initiator: false });
}

wss.on('connection', (ws, req) => {
  ws.id = nextId++;
  ws.ip = getIp(req);
  ws.partner = null;
  ws.lastPartnerId = null;
  ws.msgTimes = [];
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  if (isBanned(ws.ip)) {
    send(ws, { type: 'banned' });
    ws.close();
    return;
  }
  broadcastOnline();

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'find': {
        if (isBanned(ws.ip)) { send(ws, { type: 'banned' }); return ws.close(); }
        if (ws.partner) endChat(ws, 'left');
        tryMatch(ws);
        break;
      }
      case 'next': {
        endChat(ws, 'left');
        tryMatch(ws);
        break;
      }
      case 'stop': {
        endChat(ws, 'left');
        removeFromQueue(ws);
        send(ws, { type: 'stopped' });
        break;
      }
      case 'chat': {
        if (!ws.partner || typeof msg.text !== 'string') return;
        const now = Date.now();
        ws.msgTimes = ws.msgTimes.filter((t) => now - t < MSG_WINDOW_MS);
        if (ws.msgTimes.length >= MSG_LIMIT) {
          return send(ws, { type: 'notice', text: 'Slow down — you are sending messages too fast.' });
        }
        ws.msgTimes.push(now);
        const text = cleanText(msg.text);
        if (!text) return;
        send(ws.partner, { type: 'chat', text });
        send(ws, { type: 'chat-sent', text });
        break;
      }
      case 'typing': {
        if (ws.partner) send(ws.partner, { type: 'typing' });
        break;
      }
      case 'signal': {
        // Voice call setup data, passed straight to the partner
        if (ws.partner && msg.data) send(ws.partner, { type: 'signal', data: msg.data });
        break;
      }
      case 'report': {
        const p = ws.partner;
        if (!p || ws.reportedThisChat) return;
        ws.reportedThisChat = true;
        const now = Date.now();
        const list = (reports.get(p.ip) || []).filter((r) => now - r.time < REPORT_WINDOW_MS);
        // Count only one report per reporting IP, so one person can't ban someone alone
        if (!list.some((r) => r.from === ws.ip)) list.push({ from: ws.ip, time: now });
        reports.set(p.ip, list);
        console.log(`Report: user ${p.id} reported (${list.length}/${REPORTS_TO_BAN}). Reason: ${String(msg.reason || '').slice(0, 50)}`);

        endChat(ws, 'left');
        send(ws, { type: 'notice', text: 'Thanks. The person was reported and the chat was ended.' });

        if (list.length >= REPORTS_TO_BAN) {
          bans.set(p.ip, now + BAN_MS);
          for (const c of wss.clients) {
            if (c.ip === p.ip) {
              if (c.partner) endChat(c, 'left');
              removeFromQueue(c);
              send(c, { type: 'banned' });
              c.close();
            }
          }
        }
        tryMatch(ws);
        break;
      }
    }
  });

  ws.on('close', () => {
    endChat(ws, 'left');
    removeFromQueue(ws);
    broadcastOnline();
  });
});

// Drop dead connections every 30 seconds
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

server.listen(PORT, () => console.log(`TalkRandom running on http://localhost:${PORT}`));
