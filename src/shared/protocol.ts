import type { ItemId, StructureKind, WeaponId } from './staticCatalog';
import type { ZombieTier } from './worldGenerator';

/**
 * Compact Binary + Delta Protocol
 * Hot-path movement and AOI entity snapshots use fixed-size binary ArrayBuffers
 * with Int16 quantized positions (0.02m precision) to minimize server egress bandwidth.
 */
export const BIN_OP_C2S_MOVE = 0x01;
export const BIN_OP_S2C_ENTITY_BATCH = 0x02;

export const POS_QUANT_SCALE = 50; // 1 meter = 50 Int16 units (0.02m precision, range +-655m)

export type BinaryEntityKind = 0 | 1 | 2; // 0 = player, 1 = zombie, 2 = vehicle
export type EntityAnimState = 0 | 1 | 2 | 3 | 4; // 0=idle/patrol, 1=move/chase, 2=windup, 3=attack, 4=ko

export interface MoveInputPacket {
  seq: number;
  dx: number; // -1..1
  dz: number; // -1..1
  yaw: number; // radians
  sprint: boolean;
}

export interface BinaryEntitySnapshot {
  numericId: number;
  kind: BinaryEntityKind;
  tierCode: number; // zombie: 0=gamma,1=beta,2=alpha; vehicle: 0=bike,1=sedan
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  animState: EntityAnimState;
  flags: number; // bit 0: inVehicle/occupied, bit 1: hitFlash
}

export interface EntityBatchPacket {
  serverTick: number;
  ackSeq: number;
  entities: BinaryEntitySnapshot[];
}

export function encodeMoveInput(pkt: MoveInputPacket): ArrayBuffer {
  const buf = new ArrayBuffer(11);
  const view = new DataView(buf);
  view.setUint8(0, BIN_OP_C2S_MOVE);
  view.setUint32(1, pkt.seq >>> 0, true);
  view.setInt16(5, Math.max(-1000, Math.min(1000, Math.round(pkt.dx * 1000))), true);
  view.setInt16(7, Math.max(-1000, Math.min(1000, Math.round(pkt.dz * 1000))), true);
  const normYaw = ((pkt.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  view.setUint8(9, Math.round((normYaw / (Math.PI * 2)) * 255) & 0xff);
  view.setUint8(10, pkt.sprint ? 1 : 0);
  return buf;
}

export function decodeMoveInput(buf: ArrayBuffer | Uint8Array): MoveInputPacket | null {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.byteLength < 11) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== BIN_OP_C2S_MOVE) return null;
  return {
    seq: view.getUint32(1, true),
    dx: Math.max(-1, Math.min(1, view.getInt16(5, true) / 1000)),
    dz: Math.max(-1, Math.min(1, view.getInt16(7, true) / 1000)),
    yaw: (view.getUint8(9) / 255) * Math.PI * 2,
    sprint: (view.getUint8(10) & 1) === 1,
  };
}

const ENTITY_STRIDE = 14;

export function encodeEntityBatch(batch: EntityBatchPacket): ArrayBuffer {
  const count = batch.entities.length;
  const buf = new ArrayBuffer(11 + count * ENTITY_STRIDE);
  const view = new DataView(buf);
  view.setUint8(0, BIN_OP_S2C_ENTITY_BATCH);
  view.setUint32(1, batch.serverTick >>> 0, true);
  view.setUint32(5, batch.ackSeq >>> 0, true);
  view.setUint16(9, count, true);

  let offset = 11;
  for (let i = 0; i < count; i++) {
    const e = batch.entities[i];
    view.setUint16(offset, e.numericId & 0xffff, true);
    view.setUint8(offset + 2, ((e.kind & 0x0f) << 4) | (e.tierCode & 0x0f));
    view.setInt16(offset + 3, Math.max(-32767, Math.min(32767, Math.round(e.x * POS_QUANT_SCALE))), true);
    view.setInt16(offset + 5, Math.max(-32767, Math.min(32767, Math.round(e.z * POS_QUANT_SCALE))), true);
    const normYaw = ((e.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    view.setUint8(offset + 7, Math.round((normYaw / (Math.PI * 2)) * 255) & 0xff);
    view.setUint16(offset + 8, Math.max(0, Math.min(65535, Math.round(e.hp))), true);
    view.setUint16(offset + 10, Math.max(1, Math.min(65535, Math.round(e.maxHp))), true);
    view.setUint8(offset + 12, e.animState & 0xff);
    view.setUint8(offset + 13, e.flags & 0xff);
    offset += ENTITY_STRIDE;
  }
  return buf;
}

export function decodeEntityBatch(buf: ArrayBuffer | Uint8Array): EntityBatchPacket | null {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.byteLength < 11) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== BIN_OP_S2C_ENTITY_BATCH) return null;

  const serverTick = view.getUint32(1, true);
  const ackSeq = view.getUint32(5, true);
  const count = view.getUint16(9, true);
  if (bytes.byteLength < 11 + count * ENTITY_STRIDE) return null;

  const entities: BinaryEntitySnapshot[] = [];
  let offset = 11;
  for (let i = 0; i < count; i++) {
    const packedKind = view.getUint8(offset + 2);
    entities.push({
      numericId: view.getUint16(offset, true),
      kind: ((packedKind >> 4) & 0x0f) as BinaryEntityKind,
      tierCode: packedKind & 0x0f,
      x: view.getInt16(offset + 3, true) / POS_QUANT_SCALE,
      z: view.getInt16(offset + 5, true) / POS_QUANT_SCALE,
      yaw: (view.getUint8(offset + 7) / 255) * Math.PI * 2,
      hp: view.getUint16(offset + 8, true),
      maxHp: view.getUint16(offset + 10, true),
      animState: view.getUint8(offset + 12) as EntityAnimState,
      flags: view.getUint8(offset + 13),
    });
    offset += ENTITY_STRIDE;
  }

  return { serverTick, ackSeq, entities };
}

export function zombieTierToCode(tier: ZombieTier): number {
  return tier === 'gamma' ? 0 : tier === 'beta' ? 1 : 2;
}

export function codeToZombieTier(code: number): ZombieTier {
  return code === 2 ? 'alpha' : code === 1 ? 'beta' : 'gamma';
}

// --- Structured JSON Control & World Delta Messages ---

export interface InventorySlot {
  itemId: ItemId;
  count: number;
}

export interface PlayerSkills {
  combat: number;
  scavenging: number;
  medicine: number;
  building: number;
  driving: number;
}

export interface PlacedStructureDelta {
  id: string;
  kind: StructureKind;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  ownerName: string;
}

export interface WorldDeltasState {
  deltaVersion: number;
  depletedNodeIds: string[];
  securedBuildings: Record<string, { ownerName: string; securedAt: number }>;
  structures: PlacedStructureDelta[];
}

export interface SelfPlayerState {
  numericId: number;
  sessionId: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  hunger: number;
  thirst: number;
  weapon: WeaponId;
  maxSlots: number;
  inventory: InventorySlot[];
  skills: PlayerSkills;
  level: number;
  kills: number;
  inVehicleId: string | null;
  autoTravelTarget: { x: number; z: number } | null;
  dead: boolean;
  newbieProtectionDays: number;
}

export interface EntityMetaEntry {
  numericId: number;
  entityId: string;
  kind: BinaryEntityKind;
  name: string;
  level?: number;
  tier?: ZombieTier;
  vehicleKind?: 'bicycle' | 'sedan';
}

export interface ServerMetricsSnapshot {
  connectedPlayers: number;
  activeAoiCells: number;
  totalEntities: number;
  serverHeapMb: number;
  tickMsAvg: number;
  deltaVersion: number;
}

export type ClientControlMessage =
  | { type: 'join'; name: string; lang: 'ar' | 'en'; clientManifestHash: string }
  | { type: 'select_weapon'; weapon: WeaponId }
  | { type: 'attack'; targetNumericId?: number; yaw: number }
  | { type: 'loot_node'; nodeId: string }
  | { type: 'use_item'; itemId: ItemId }
  | { type: 'craft'; recipeId: string; placeX?: number; placeZ?: number; placeYaw?: number }
  | { type: 'secure_house'; buildingId: string }
  | { type: 'toggle_vehicle'; vehicleId?: string }
  | { type: 'auto_travel'; x: number; z: number }
  | { type: 'cancel_auto_travel' }
  | { type: 'respawn' }
  | { type: 'chat'; channel: 'global' | 'local'; text: string }
  | { type: 'resync_request' };

export type ServerControlMessage =
  | {
      type: 'welcome';
      worldSeed: string;
      generatorVersion: string;
      manifestHash: string;
      self: SelfPlayerState;
      deltas: WorldDeltasState;
      entityMetas: EntityMetaEntry[];
      metrics: ServerMetricsSnapshot;
    }
  | { type: 'self_state'; self: SelfPlayerState }
  | { type: 'world_delta'; deltas: WorldDeltasState; reasonAr: string; reasonEn: string }
  | { type: 'entity_meta'; metas: EntityMetaEntry[] }
  | {
      type: 'combat_fx';
      attackerNumericId: number;
      targetNumericId?: number;
      weapon: WeaponId;
      x: number;
      z: number;
      damage: number;
      killed: boolean;
    }
  | { type: 'notice'; level: 'info' | 'warn' | 'success'; textAr: string; textEn: string }
  | { type: 'chat'; sender: string; channel: 'global' | 'local'; text: string; ts: number }
  | { type: 'metrics'; metrics: ServerMetricsSnapshot };

export function computeOverallLevel(skills: PlayerSkills): number {
  const total = skills.combat + skills.scavenging + skills.medicine + skills.building + skills.driving;
  return 1 + Math.floor(total / 40);
}
