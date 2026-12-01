import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { buildStaticManifest } from './src/shared/staticCatalog';
import { GENERATOR_VERSION, WORLD_SEED } from './src/shared/worldGenerator';
import { decodeMoveInput, type ClientControlMessage } from './src/shared/protocol';
import { AuthoritativeWorldServer } from './server/worldSimulation';
import { JsonFileWorldRepository } from './server/persistence/WorldRepository';

const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', 'http://localhost');
      if (url.pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  const socketsBySession = new Map<string, WebSocket>();
  let sessionSeq = 1;

  const worldRepo = new JsonFileWorldRepository();
  const sim = new AuthoritativeWorldServer(
    {
      sendControl: (sessionId, msg) => {
        const ws = socketsBySession.get(sessionId);
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
        }
      },
      sendBinary: (sessionId, buf) => {
        const ws = socketsBySession.get(sessionId);
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(Buffer.from(buf), { binary: true });
        }
      },
    },
    worldRepo,
    WORLD_SEED,
    GENERATOR_VERSION
  );

  // Separated static asset manifest endpoint (Client-Heavy local cache integrity check)
  app.get('/api/manifest', (_req, res) => {
    const manifest = buildStaticManifest(sim.world.seed, sim.world.generatorVersion);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({
      ...manifest,
      worldManifestHash: sim.world.manifestHash,
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      worldSeed: sim.world.seed,
      generatorVersion: sim.world.generatorVersion,
      ...sim.getMetricsSnapshot(),
    });
  });

  // Authoritative WebSocket Multiplayer Endpoint
  wss.on('connection', (ws) => {
    const sessionId = `sess-${Date.now().toString(36)}-${sessionSeq++}`;
    socketsBySession.set(sessionId, ws);

    let msgCountWindow = 0;
    let windowStart = Date.now();

    ws.on('message', (data, isBinary) => {
      // Simple anti-flood rate limiter (max 65 msgs/sec per socket)
      const now = Date.now();
      if (now - windowStart > 1000) {
        windowStart = now;
        msgCountWindow = 0;
      }
      msgCountWindow++;
      if (msgCountWindow > 65) return;

      if (isBinary) {
        const buf = Buffer.isBuffer(data)
          ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
          : new Uint8Array(data as ArrayBuffer);
        const movePkt = decodeMoveInput(buf);
        if (movePkt) {
          sim.handleMoveInput(sessionId, movePkt);
        }
        return;
      }

      try {
        const parsed = JSON.parse(data.toString()) as ClientControlMessage;
        if (parsed && typeof parsed.type === 'string') {
          sim.handleControlMessage(sessionId, parsed, now);
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => {
      sim.removePlayer(sessionId);
      socketsBySession.delete(sessionId);
    });

    ws.on('error', () => {
      sim.removePlayer(sessionId);
      socketsBySession.delete(sessionId);
    });
  });

  // Authoritative 20 Hz Simulation Loop
  let lastTick = performance.now();
  const simInterval = setInterval(() => {
    const now = performance.now();
    const dt = (now - lastTick) / 1000;
    lastTick = now;
    sim.step(dt, Date.now());
  }, 50);

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { maxAge: '7d' }));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Zombie-MMO Server] Authoritative WebSocket + HTTP listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    clearInterval(simInterval);
    wss.close();
    server.close();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[Zombie-MMO Server] Fatal startup error:', err);
  process.exit(1);
});
