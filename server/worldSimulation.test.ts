import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthoritativeWorldServer } from './worldSimulation';
import { InMemoryWorldRepository } from './persistence/WorldRepository';
import { decodeEntityBatch, type ServerControlMessage } from '../src/shared/protocol';

function createHarness(repo = new InMemoryWorldRepository()) {
  const controlInbox = new Map<string, ServerControlMessage[]>();
  const binaryInbox = new Map<string, ArrayBuffer[]>();

  const server = new AuthoritativeWorldServer(
    {
      sendControl: (sid, msg) => {
        const list = controlInbox.get(sid) ?? [];
        list.push(msg);
        controlInbox.set(sid, list);
      },
      sendBinary: (sid, buf) => {
        const list = binaryInbox.get(sid) ?? [];
        list.push(buf);
        binaryInbox.set(sid, list);
      },
    },
    repo
  );

  return { server, repo, controlInbox, binaryInbox };
}

test('Authoritative server enforces AOI interest management (distant entities excluded)', () => {
  const { server, binaryInbox } = createHarness();
  server.addPlayer('p1', 'Tariq');
  server.step(0.05, Date.now() + 200);

  const frames = binaryInbox.get('p1') ?? [];
  assert.ok(frames.length >= 1);
  const batch = decodeEntityBatch(frames[frames.length - 1]);
  assert.ok(batch);
  // Total world has 1 player + 12 zombies + 2 vehicles = 15 entities,
  // but AOI (60m x 60m around origin) must exclude far-corner zombies (e.g. (-40, 34) and (40, -16))
  assert.ok(batch.entities.length < 15, `Expected AOI filtering (<15), got ${batch.entities.length}`);
  assert.ok(!batch.entities.some((e) => e.numericId === 1011 || e.numericId === 1012));
});

test('Tap-to-loot enforces distance check and prevents double-loot race conditions across two players', () => {
  const { server, controlInbox } = createHarness();
  const p1 = server.addPlayer('p1', 'PlayerOne');
  const p2 = server.addPlayer('p2', 'PlayerTwo');

  // res-03 is at (-7, 8.5). Too far from (0, 0) -> triggers auto-travel instead of remote loot
  server.handleControlMessage('p1', { type: 'loot_node', nodeId: 'res-03' }, 1000);
  assert.equal(server.getDeltasSnapshot().depletedNodeIds.includes('res-03'), false);

  // Move both players next to res-03
  p1.x = -7;
  p1.z = 8.5;
  p2.x = -7;
  p2.z = 8.5;

  // Player 1 claims it atomically
  server.handleControlMessage('p1', { type: 'loot_node', nodeId: 'res-03' }, 2000);
  assert.equal(server.getDeltasSnapshot().depletedNodeIds.includes('res-03'), true);

  // Player 2 attempts duplicate claim -> rejected
  const p2CountBefore = p2.inventory.reduce((s, i) => (i.itemId === 'water' ? s + i.count : s), 0);
  server.handleControlMessage('p2', { type: 'loot_node', nodeId: 'res-03' }, 2010);
  const p2CountAfter = p2.inventory.reduce((s, i) => (i.itemId === 'water' ? s + i.count : s), 0);
  assert.equal(p2CountAfter, p2CountBefore);
  assert.ok((controlInbox.get('p2') ?? []).some((m) => m.type === 'notice' && m.level === 'warn'));
});

test('Crafting wooden barricade persists World Delta across server restarts', () => {
  const repo = new InMemoryWorldRepository();
  const h1 = createHarness(repo);
  h1.server.addPlayer('p1', 'Builder');

  // Starter inventory includes 3 wood -> craft wooden barricade
  h1.server.handleControlMessage(
    'p1',
    { type: 'craft', recipeId: 'build-wood-barricade', placeX: 2.5, placeZ: 2.5, placeYaw: 0 },
    3000
  );
  assert.equal(h1.server.getDeltasSnapshot().structures.length, 1);

  // Simulate server restart with same portable repository
  const h2 = createHarness(repo);
  const deltasAfterRestart = h2.server.getDeltasSnapshot();
  assert.equal(deltasAfterRestart.structures.length, 1);
  assert.equal(deltasAfterRestart.structures[0].kind, 'wood_barricade');
});

test('Securing starter house fails while zombie is inside and succeeds once cleared', () => {
  const { server } = createHarness();
  const p1 = server.addPlayer('p1', 'Defender');
  // Place inside bld-giza-house-1 (-18, 17) where zmb-01 (1001) spawns
  p1.x = -17;
  p1.z = 17;

  server.handleControlMessage('p1', { type: 'secure_house', buildingId: 'bld-giza-house-1' }, 4000);
  assert.equal(Boolean(server.getDeltasSnapshot().securedBuildings['bld-giza-house-1']), false);

  // Eliminate zmb-01 with authoritative crowbar swings
  for (let i = 0; i < 6; i++) {
    server.handleControlMessage('p1', { type: 'attack', targetNumericId: 1001, yaw: 0 }, 5000 + i * 600);
  }

  server.handleControlMessage('p1', { type: 'secure_house', buildingId: 'bld-giza-house-1' }, 10000);
  assert.equal(Boolean(server.getDeltasSnapshot().securedBuildings['bld-giza-house-1']), true);
});
