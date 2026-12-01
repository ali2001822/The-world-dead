import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GENERATOR_VERSION,
  WORLD_SEED,
  generateDeterministicWorld,
  isPointInsideBuilding,
  resolveWorldCollision,
} from './worldGenerator';
import {
  decodeEntityBatch,
  decodeMoveInput,
  encodeEntityBatch,
  encodeMoveInput,
} from './protocol';
import { buildStaticManifest } from './staticCatalog';

test('Deterministic world generator produces identical structure and manifest hash', () => {
  const w1 = generateDeterministicWorld(WORLD_SEED, GENERATOR_VERSION);
  const w2 = generateDeterministicWorld('CAIRO-GIZA-SECTOR-01', '1.0.0');
  assert.equal(w1.manifestHash, w2.manifestHash);
  assert.equal(w1.buildings.length, 10);
  assert.equal(w1.resourceNodes.length, 24);
  assert.equal(w1.vehicles.length, 2);
  assert.equal(w1.zombieSpawns.length, 12);

  const m1 = buildStaticManifest(w1.seed, w1.generatorVersion);
  const m2 = buildStaticManifest(w2.seed, w2.generatorVersion);
  assert.equal(m1.payloadHash, m2.payloadHash);
});

test('Shared world collision blocks walls while leaving building doorways walkable', () => {
  const world = generateDeterministicWorld();
  const starter = world.buildings.find((b) => b.id === 'bld-giza-house-1')!;
  // Doorway is centered on south wall (cx = -18, z = cz - depth/2 = 12)
  const doorwayPass = resolveWorldCollision(world, -18, 12, 0.55);
  assert.ok(Math.abs(doorwayPass.x - -18) < 0.01);
  assert.ok(Math.abs(doorwayPass.z - 12) < 0.01);

  // Solid north wall (cx = -18, z = cz + depth/2 = 22) pushes player out
  const wallHit = resolveWorldCollision(world, -18, 21.9, 0.55);
  assert.ok(Math.abs(wallHit.z - 21.9) > 0.25);

  // Interior center is inside building bounds for roof cutaway
  assert.equal(isPointInsideBuilding(-18, 17, starter), true);
  assert.equal(isPointInsideBuilding(0, 0, starter), false);
});

test('Compact binary protocol encodes move input in 11 bytes and entity batches accurately', () => {
  const moveBuf = encodeMoveInput({ seq: 42, dx: 0.707, dz: -0.707, yaw: 1.57, sprint: true });
  assert.equal(moveBuf.byteLength, 11);
  const decodedMove = decodeMoveInput(moveBuf);
  assert.ok(decodedMove);
  assert.equal(decodedMove.seq, 42);
  assert.ok(Math.abs(decodedMove.dx - 0.707) < 0.002);
  assert.ok(Math.abs(decodedMove.dz - -0.707) < 0.002);
  assert.equal(decodedMove.sprint, true);

  const batchBuf = encodeEntityBatch({
    serverTick: 1200,
    ackSeq: 42,
    entities: [
      { numericId: 100, kind: 0, tierCode: 0, x: -18.24, z: 16.52, yaw: 3.14, hp: 95, maxHp: 100, animState: 1, flags: 0 },
      { numericId: 1011, kind: 1, tierCode: 2, x: 40.0, z: -16.0, yaw: 0.5, hp: 180, maxHp: 180, animState: 2, flags: 2 },
    ],
  });
  assert.equal(batchBuf.byteLength, 11 + 2 * 14);
  const decodedBatch = decodeEntityBatch(batchBuf);
  assert.ok(decodedBatch);
  assert.equal(decodedBatch.serverTick, 1200);
  assert.equal(decodedBatch.ackSeq, 42);
  assert.equal(decodedBatch.entities.length, 2);
  assert.ok(Math.abs(decodedBatch.entities[0].x - -18.24) <= 0.02);
  assert.equal(decodedBatch.entities[1].tierCode, 2);
  assert.equal(decodedBatch.entities[1].hp, 180);
});
