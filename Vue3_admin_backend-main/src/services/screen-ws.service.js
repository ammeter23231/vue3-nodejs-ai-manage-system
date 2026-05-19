const { WebSocketServer } = require('ws');
const { verifyAccessToken } = require('../../utils/tokenService');
const { buildScreenOverview, buildRecentLogs } = require('./screen-data.service');

const BROADCAST_MS = Number(process.env.SCREEN_WS_INTERVAL_MS || 4000);
const PATH = '/ws/screen';

/** @type {WebSocketServer | null} */
let wss = null;
/** @type {ReturnType<typeof setInterval> | null} */
let broadcastTimer = null;
let lastLogId = 0;

function attachScreenWebSocket(server) {
  if (wss) return wss;

  wss = new WebSocketServer({ server, path: PATH });

  wss.on('connection', (socket, req) => {
    const url = new URL(req.url || PATH, 'http://localhost');
    const token =
      url.searchParams.get('token') ||
      (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim() ||
      req.headers.token;

    if (!token) {
      socket.close(4401, '未提供认证令牌');
      return;
    }

    try {
      verifyAccessToken(token);
    } catch {
      socket.close(4401, '认证令牌无效');
      return;
    }

    socket.isAlive = true;
    socket.on('pong', () => {
      socket.isAlive = true;
    });

    sendOverview(socket).catch((err) => {
      console.error('[screen-ws] initial push failed', err);
    });
  });

  const heartbeat = setInterval(() => {
    if (!wss) return;
    wss.clients.forEach((ws) => {
      if (ws.isAlive === false) return ws.terminate();
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);

  wss.on('close', () => clearInterval(heartbeat));

  broadcastTimer = setInterval(() => {
    broadcastOverview().catch((err) => console.error('[screen-ws] broadcast', err));
  }, BROADCAST_MS);

  console.log(`[screen-ws] WebSocket 已挂载 ${PATH}，推送间隔 ${BROADCAST_MS}ms`);
  return wss;
}

async function sendOverview(socket) {
  const data = await buildScreenOverview();
  if (socket.readyState === 1) {
    socket.send(JSON.stringify({ type: 'overview', data }));
  }
  if (data.recentLogs?.length) {
    const maxId = Math.max(...data.recentLogs.map((l) => Number(l.log_id) || 0));
    if (maxId > lastLogId) lastLogId = maxId;
  }
}

async function broadcastOverview() {
  if (!wss || wss.clients.size === 0) return;

  const data = await buildScreenOverview();
  const payload = JSON.stringify({ type: 'overview', data });

  const newLogs = (data.recentLogs || []).filter((l) => Number(l.log_id) > lastLogId);
  if (newLogs.length) {
    lastLogId = Math.max(lastLogId, ...newLogs.map((l) => Number(l.log_id)));
  }

  wss.clients.forEach((client) => {
    if (client.readyState === 1) {
      client.send(payload);
      if (newLogs.length) {
        client.send(JSON.stringify({ type: 'logs_append', data: newLogs }));
      }
    }
  });
}

function shutdownScreenWebSocket() {
  if (broadcastTimer) {
    clearInterval(broadcastTimer);
    broadcastTimer = null;
  }
  if (wss) {
    wss.close();
    wss = null;
  }
}

module.exports = {
  attachScreenWebSocket,
  shutdownScreenWebSocket,
  SCREEN_WS_PATH: PATH
};
