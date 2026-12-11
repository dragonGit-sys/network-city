// Backend lab lokal: WebSocket di 127.0.0.1 yang meneruskan perintah ke CHR.
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { loadLabConfig } from './lab/config.mjs';
import { VirtualBoxDriver } from './lab/vbox-driver.mjs';
import { LabSession } from './lab/session.mjs';
import { installScenarios } from './lab/scenario-handlers.mjs';

const config = loadLabConfig();
const driver = new VirtualBoxDriver(config, {
  log: (message) => console.log(`${new Date().toISOString().slice(11, 19)} ${message}`),
});
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const extraOrigin = process.env.LAB_ALLOW_ORIGIN;

const wss = new WebSocketServer({
  host: '127.0.0.1',
  port: config.wsPort,
  maxPayload: 8 * 1024,
  verifyClient: ({ origin }) => !origin || LOCAL_ORIGIN.test(origin) || origin === extraOrigin,
});

wss.on('connection', (socket) => {
  socket.on('close', (code, reason) => {
    if (process.env.LAB_DEBUG) console.log(`koneksi tertutup ${code} ${String(reason)}`);
  });
  const session = installScenarios(new LabSession({ driver, sessionId: randomUUID() }));
  socket.on('message', async (data) => {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      socket.send(JSON.stringify({ ok: false, code: 'bad-json', message: 'Pesan harus JSON.' }));
      return;
    }
    const debug = process.env.LAB_DEBUG ? (m) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`) : () => {};
    debug(`terima ${msg.type} #${msg.id}`);
    const reply = await session.handle(msg);
    debug(`balas ${msg.type} #${msg.id} ok=${reply.ok}`);
    if (socket.readyState !== socket.OPEN) {
      console.log(`balasan ${msg.type} #${msg.id} dibuang: koneksi sudah tertutup (state ${socket.readyState})`);
      return;
    }
    // `id` amplop selalu id permintaan; tidak boleh tertimpa isi balasan.
    socket.send(JSON.stringify({ ...reply, id: msg.id }));
  });
});

wss.on('listening', () => {
  console.log(`Lab backend siap di ws://127.0.0.1:${config.wsPort} (CHR ${config.host}, VM ${config.vm})`);
});
