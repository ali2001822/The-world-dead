import {
  CRAFTING_RECIPES,
  ITEM_DEFINITIONS,
  WEAPON_DEFINITIONS,
  type ItemId,
  type WeaponId,
} from '../src/shared/staticCatalog';
import {
  GENERATOR_VERSION,
  WORLD_SEED,
  generateDeterministicWorld,
  isPointInsideBuilding,
  resolveWorldCollision,
  type DeterministicWorld,
  type ZombieTier,
} from '../src/shared/worldGenerator';
import {
  computeOverallLevel,
  encodeEntityBatch,
  zombieTierToCode,
  type BinaryEntitySnapshot,
  type ClientControlMessage,
  type EntityAnimState,
  type EntityMetaEntry,
  type InventorySlot,
  type MoveInputPacket,
  type PlacedStructureDelta,
  type PlayerSkills,
  type SelfPlayerState,
  type ServerControlMessage,
  type ServerMetricsSnapshot,
  type WorldDeltasState,
} from '../src/shared/protocol';
import { SpatialGrid } from './spatialGrid';
import { InMemoryWorldRepository, type WorldRepository } from './persistence/WorldRepository';

interface ServerPlayer {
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
  kills: number;
  inVehicleId: string | null;
  autoTravelTarget: { x: number; z: number } | null;
  dead: boolean;
  lastSeq: number;
  inputDx: number;
  inputDz: number;
  sprint: boolean;
  lastAttackMs: number;
  hitFlashUntilMs: number;
  knownMetaIds: Set<number>;
  dirtySelf: boolean;
}

interface ServerZombie {
  id: string;
  numericId: number;
  tier: ZombieTier;
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  radius: number;
  aiState: 'patrol' | 'chase' | 'windup' | 'attack' | 'recover' | 'ko';
  stateTimer: number;
  patrolAngle: number;
  alertedUntilMs: number;
  hitFlashUntilMs: number;
  respawnAtMs: number;
}

interface ServerVehicle {
  id: string;
  numericId: number;
  kind: 'bicycle' | 'sedan';
  nameAr: string;
  nameEn: string;
  x: number;
  z: number;
  yaw: number;
  maxSpeed: number;
  requiresFuel: boolean;
  fuel: number;
  maxFuel: number;
  driverNumericId: number | null;
}

interface SpatialRef {
  numericId: number;
  kind: 0 | 1 | 2;
  x: number;
  z: number;
}

export interface TransportCallbacks {
  sendControl: (sessionId: string, msg: ServerControlMessage) => void;
  sendBinary: (sessionId: string, buf: ArrayBuffer) => void;
}

const PLAYER_BASE_SPEED = 6.2; // m/s
const PLAYER_SPRINT_SPEED = 8.4; // m/s
const PLAYER_RADIUS = 0.55;
const AOI_CELL_SIZE = 20; // 3x3 cells = 60m x 60m interest region

export class AuthoritativeWorldServer {
  public readonly world: DeterministicWorld;
  private readonly repo: WorldRepository;
  private readonly transport: TransportCallbacks;
  private readonly grid = new SpatialGrid<SpatialRef>(AOI_CELL_SIZE);

  private readonly players = new Map<string, ServerPlayer>();
  private readonly playersByNumericId = new Map<number, ServerPlayer>();
  private readonly zombies = new Map<number, ServerZombie>();
  private readonly vehicles = new Map<string, ServerVehicle>();
  private readonly vehiclesByNumericId = new Map<number, ServerVehicle>();

  // Persistent World Deltas (saved separately from deterministic base world)
  private deltaVersion = 1;
  private depletedNodes = new Map<string, number>(); // nodeId -> respawnAtEpochMs
  private securedBuildings: Record<string, { ownerName: string; securedAt: number }> = {};
  private structures: PlacedStructureDelta[] = [];
  private turretCooldowns = new Map<string, number>();

  private nextPlayerNumericId = 100;
  private nextStructureSeq = 1;
  private serverTick = 0;
  private lastLowFreqMs = 0;
  private lastBroadcastMs = 0;
  private lastMetricsMs = 0;
  private tickMsRolling = 0.4;

  constructor(
    transport: TransportCallbacks,
    repo: WorldRepository = new InMemoryWorldRepository(),
    seed = WORLD_SEED,
    generatorVersion = GENERATOR_VERSION
  ) {
    this.transport = transport;
    this.repo = repo;
    this.world = generateDeterministicWorld(seed, generatorVersion);

    this.restorePersistedDeltas();
    this.initializeEntities();
  }

  private restorePersistedDeltas(): void {
    const saved = this.repo.load(this.world.seed, this.world.generatorVersion);
    if (!saved) return;
    this.deltaVersion = Math.max(1, saved.deltaVersion);
    this.depletedNodes.clear();
    const now = Date.now();
    for (const [nodeId, respawnAt] of Object.entries(saved.depletedNodes)) {
      if (respawnAt > now) {
        this.depletedNodes.set(nodeId, respawnAt);
      }
    }
    this.securedBuildings = saved.securedBuildings ?? {};
    this.structures = Array.isArray(saved.structures) ? saved.structures : [];
    this.nextStructureSeq = this.structures.length + 1;
  }

  private persistDeltas(): void {
    const depletedObj: Record<string, number> = {};
    for (const [k, v] of this.depletedNodes.entries()) {
      depletedObj[k] = v;
    }
    this.repo.save({
      worldSeed: this.world.seed,
      generatorVersion: this.world.generatorVersion,
      deltaVersion: this.deltaVersion,
      depletedNodes: depletedObj,
      securedBuildings: this.securedBuildings,
      structures: this.structures,
      updatedAt: Date.now(),
    });
  }

  private initializeEntities(): void {
    for (const z of this.world.zombieSpawns) {
      const entity: ServerZombie = {
        id: z.id,
        numericId: z.numericId,
        tier: z.tier,
        x: z.x,
        z: z.z,
        homeX: z.x,
        homeZ: z.z,
        yaw: 0,
        hp: z.maxHp,
        maxHp: z.maxHp,
        speed: z.speed,
        damage: z.damage,
        radius: z.radius,
        aiState: 'patrol',
        stateTimer: 1.5,
        patrolAngle: (z.numericId % 7) * 0.9,
        alertedUntilMs: 0,
        hitFlashUntilMs: 0,
        respawnAtMs: 0,
      };
      this.zombies.set(z.numericId, entity);
      this.grid.upsert({ numericId: z.numericId, kind: 1, x: z.x, z: z.z });
    }

    let vehNumId = 2001;
    for (const v of this.world.vehicles) {
      const veh: ServerVehicle = {
        id: v.id,
        numericId: vehNumId++,
        kind: v.kind,
        nameAr: v.nameAr,
        nameEn: v.nameEn,
        x: v.x,
        z: v.z,
        yaw: v.yaw,
        maxSpeed: v.maxSpeed,
        requiresFuel: v.requiresFuel,
        fuel: v.initialFuel,
        maxFuel: 100,
        driverNumericId: null,
      };
      this.vehicles.set(v.id, veh);
      this.vehiclesByNumericId.set(veh.numericId, veh);
      this.grid.upsert({ numericId: veh.numericId, kind: 2, x: veh.x, z: veh.z });
    }
  }

  public getDeltasSnapshot(): WorldDeltasState {
    return {
      deltaVersion: this.deltaVersion,
      depletedNodeIds: Array.from(this.depletedNodes.keys()),
      securedBuildings: { ...this.securedBuildings },
      structures: this.structures.map((s) => ({ ...s })),
    };
  }

  public getMetricsSnapshot(): ServerMetricsSnapshot {
    return {
      connectedPlayers: this.players.size,
      activeAoiCells: this.grid.getActiveCellCount(),
      totalEntities: this.players.size + this.zombies.size + this.vehicles.size,
      serverHeapMb: Math.round((process.memoryUsage().heapUsed / (1024 * 1024)) * 10) / 10,
      tickMsAvg: Math.round(this.tickMsRolling * 100) / 100,
      deltaVersion: this.deltaVersion,
    };
  }

  private toSelfState(p: ServerPlayer): SelfPlayerState {
    return {
      numericId: p.numericId,
      sessionId: p.sessionId,
      name: p.name,
      x: Math.round(p.x * 100) / 100,
      z: Math.round(p.z * 100) / 100,
      yaw: p.yaw,
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      hunger: Math.round(p.hunger),
      thirst: Math.round(p.thirst),
      weapon: p.weapon,
      maxSlots: p.maxSlots,
      inventory: p.inventory.map((s) => ({ ...s })),
      skills: { ...p.skills },
      level: computeOverallLevel(p.skills),
      kills: p.kills,
      inVehicleId: p.inVehicleId,
      autoTravelTarget: p.autoTravelTarget ? { ...p.autoTravelTarget } : null,
      dead: p.dead,
      newbieProtectionDays: 10,
    };
  }

  private getMetaForNumericId(numericId: number): EntityMetaEntry | null {
    const p = this.playersByNumericId.get(numericId);
    if (p) {
      return {
        numericId: p.numericId,
        entityId: p.sessionId,
        kind: 0,
        name: p.name,
        level: computeOverallLevel(p.skills),
      };
    }
    const z = this.zombies.get(numericId);
    if (z) {
      return {
        numericId: z.numericId,
        entityId: z.id,
        kind: 1,
        name: z.tier.toUpperCase(),
        tier: z.tier,
      };
    }
    const v = this.vehiclesByNumericId.get(numericId);
    if (v) {
      return {
        numericId: v.numericId,
        entityId: v.id,
        kind: 2,
        name: v.nameEn,
        vehicleKind: v.kind,
      };
    }
    return null;
  }

  public addPlayer(sessionId: string, rawName: string): ServerPlayer {
    const cleanName = (rawName || 'Survivor').trim().slice(0, 18) || 'Survivor';
    const numericId = this.nextPlayerNumericId++;
    // Spawn on clear central Cairo-Giza boulevard intersection with slight deterministic offset
    const offsetIndex = (numericId - 100) % 6;
    const spawnX = (offsetIndex - 2.5) * 1.4;
    const spawnZ = 0;

    const player: ServerPlayer = {
      numericId,
      sessionId,
      name: cleanName,
      x: spawnX,
      z: spawnZ,
      yaw: 0,
      hp: 100,
      maxHp: 100,
      hunger: 92,
      thirst: 88,
      weapon: 'crowbar',
      maxSlots: 10,
      inventory: [
        { itemId: 'ammo_9mm', count: 18 },
        { itemId: 'ammo_shell', count: 6 },
        { itemId: 'medkit', count: 1 },
        { itemId: 'water', count: 2 },
        { itemId: 'food', count: 2 },
        { itemId: 'wood', count: 3 },
      ],
      skills: {
        combat: 12,
        scavenging: 8,
        medicine: 4,
        building: 4,
        driving: 4,
      },
      kills: 0,
      inVehicleId: null,
      autoTravelTarget: null,
      dead: false,
      lastSeq: 0,
      inputDx: 0,
      inputDz: 0,
      sprint: false,
      lastAttackMs: 0,
      hitFlashUntilMs: 0,
      knownMetaIds: new Set<number>(),
      dirtySelf: false,
    };

    this.players.set(sessionId, player);
    this.playersByNumericId.set(numericId, player);
    this.grid.upsert({ numericId, kind: 0, x: player.x, z: player.z });

    // Send initial AOI entity metas + deterministic world handshake + world deltas ONLY
    const aoiRefs = this.grid.queryNeighborhood(player.x, player.z, 1);
    const metas: EntityMetaEntry[] = [];
    for (const ref of aoiRefs) {
      const m = this.getMetaForNumericId(ref.numericId);
      if (m) {
        metas.push(m);
        player.knownMetaIds.add(ref.numericId);
      }
    }

    this.transport.sendControl(sessionId, {
      type: 'welcome',
      worldSeed: this.world.seed,
      generatorVersion: this.world.generatorVersion,
      manifestHash: this.world.manifestHash,
      self: this.toSelfState(player),
      deltas: this.getDeltasSnapshot(),
      entityMetas: metas,
      metrics: this.getMetricsSnapshot(),
    });

    return player;
  }

  public removePlayer(sessionId: string): void {
    const p = this.players.get(sessionId);
    if (!p) return;
    if (p.inVehicleId) {
      const veh = this.vehicles.get(p.inVehicleId);
      if (veh && veh.driverNumericId === p.numericId) {
        veh.driverNumericId = null;
      }
    }
    this.grid.remove(p.numericId);
    this.players.delete(sessionId);
    this.playersByNumericId.delete(p.numericId);
  }

  public handleMoveInput(sessionId: string, pkt: MoveInputPacket): void {
    const p = this.players.get(sessionId);
    if (!p || p.dead) return;
    if (pkt.seq < p.lastSeq) return;
    p.lastSeq = pkt.seq;
    p.inputDx = Math.max(-1, Math.min(1, pkt.dx));
    p.inputDz = Math.max(-1, Math.min(1, pkt.dz));
    p.yaw = pkt.yaw;
    p.sprint = pkt.sprint;
    if (Math.hypot(p.inputDx, p.inputDz) > 0.08 && p.autoTravelTarget) {
      p.autoTravelTarget = null;
      p.dirtySelf = true;
    }
  }

  private getItemCount(p: ServerPlayer, itemId: ItemId): number {
    return p.inventory.reduce((acc, s) => (s.itemId === itemId ? acc + s.count : acc), 0);
  }

  private addItemToInventory(p: ServerPlayer, itemId: ItemId, amount: number): boolean {
    const def = ITEM_DEFINITIONS[itemId];
    if (!def || amount <= 0) return false;

    let remaining = amount;
    // Try stacking into existing slots first
    for (const slot of p.inventory) {
      if (slot.itemId === itemId && slot.count < def.maxStack) {
        const space = def.maxStack - slot.count;
        const add = Math.min(space, remaining);
        slot.count += add;
        remaining -= add;
        if (remaining <= 0) return true;
      }
    }
    // Check free slot capacity
    const slotsNeeded = Math.ceil(remaining / def.maxStack);
    if (p.inventory.length + slotsNeeded > p.maxSlots) {
      return false;
    }
    while (remaining > 0) {
      const add = Math.min(def.maxStack, remaining);
      p.inventory.push({ itemId, count: add });
      remaining -= add;
    }
    return true;
  }

  private consumeItemFromInventory(p: ServerPlayer, itemId: ItemId, amount: number): boolean {
    if (this.getItemCount(p, itemId) < amount) return false;
    let toRemove = amount;
    for (let i = p.inventory.length - 1; i >= 0 && toRemove > 0; i--) {
      const slot = p.inventory[i];
      if (slot.itemId !== itemId) continue;
      const take = Math.min(slot.count, toRemove);
      slot.count -= take;
      toRemove -= take;
      if (slot.count <= 0) {
        p.inventory.splice(i, 1);
      }
    }
    return true;
  }

  private broadcastWorldDelta(reasonAr: string, reasonEn: string): void {
    this.deltaVersion++;
    this.persistDeltas();
    const deltas = this.getDeltasSnapshot();
    for (const sessionId of this.players.keys()) {
      this.transport.sendControl(sessionId, {
        type: 'world_delta',
        deltas,
        reasonAr,
        reasonEn,
      });
    }
  }

  private sendNotice(sessionId: string, level: 'info' | 'warn' | 'success', textAr: string, textEn: string): void {
    this.transport.sendControl(sessionId, { type: 'notice', level, textAr, textEn });
  }

  public handleControlMessage(sessionId: string, msg: ClientControlMessage, nowMs = Date.now()): void {
    if (msg.type === 'join') {
      if (!this.players.has(sessionId)) {
        this.addPlayer(sessionId, msg.name);
      }
      return;
    }

    const p = this.players.get(sessionId);
    if (!p) return;

    if (msg.type === 'resync_request') {
      p.knownMetaIds.clear();
      const aoiRefs = this.grid.queryNeighborhood(p.x, p.z, 1);
      const metas = aoiRefs
        .map((r) => this.getMetaForNumericId(r.numericId))
        .filter((m): m is EntityMetaEntry => m !== null);
      for (const m of metas) p.knownMetaIds.add(m.numericId);

      this.transport.sendControl(sessionId, {
        type: 'welcome',
        worldSeed: this.world.seed,
        generatorVersion: this.world.generatorVersion,
        manifestHash: this.world.manifestHash,
        self: this.toSelfState(p),
        deltas: this.getDeltasSnapshot(),
        entityMetas: metas,
        metrics: this.getMetricsSnapshot(),
      });
      return;
    }

    if (msg.type === 'respawn' && p.dead) {
      p.dead = false;
      p.hp = p.maxHp;
      p.hunger = 80;
      p.thirst = 80;
      p.x = 0;
      p.z = 0;
      p.autoTravelTarget = null;
      p.inVehicleId = null;
      // GDD Section 3: Death loses carried items & minor skill decay; home ownership stays intact!
      p.inventory = [
        { itemId: 'water', count: 1 },
        { itemId: 'food', count: 1 },
        { itemId: 'ammo_9mm', count: 8 },
      ];
      p.skills.combat = Math.max(0, Math.floor(p.skills.combat * 0.9));
      p.skills.scavenging = Math.max(0, Math.floor(p.skills.scavenging * 0.9));
      this.grid.upsert({ numericId: p.numericId, kind: 0, x: p.x, z: p.z });
      p.dirtySelf = true;
      this.sendNotice(
        sessionId,
        'info',
        'عدت للحي بنفس الشخصية — ملكية منزلك المؤمّن ما زالت محفوظة.',
        'Respawned in the district — your secured home ownership remains intact.'
      );
      return;
    }

    if (p.dead) return;

    switch (msg.type) {
      case 'select_weapon': {
        if (WEAPON_DEFINITIONS[msg.weapon]) {
          p.weapon = msg.weapon;
          p.dirtySelf = true;
        }
        break;
      }

      case 'auto_travel': {
        const tx = Math.max(-this.world.halfSize + 3, Math.min(this.world.halfSize - 3, msg.x));
        const tz = Math.max(-this.world.halfSize + 3, Math.min(this.world.halfSize - 3, msg.z));
        p.autoTravelTarget = { x: tx, z: tz };
        p.dirtySelf = true;
        break;
      }

      case 'cancel_auto_travel': {
        p.autoTravelTarget = null;
        p.dirtySelf = true;
        break;
      }

      case 'attack': {
        this.handleAuthoritativeAttack(p, msg.targetNumericId, msg.yaw, nowMs);
        break;
      }

      case 'loot_node': {
        this.handleAuthoritativeLoot(p, msg.nodeId, nowMs);
        break;
      }

      case 'use_item': {
        this.handleUseItem(p, msg.itemId);
        break;
      }

      case 'craft': {
        this.handleCraftOrBuild(p, msg.recipeId, msg.placeX, msg.placeZ, msg.placeYaw);
        break;
      }

      case 'secure_house': {
        this.handleSecureHouse(p, msg.buildingId, nowMs);
        break;
      }

      case 'toggle_vehicle': {
        this.handleToggleVehicle(p, msg.vehicleId);
        break;
      }

      case 'chat': {
        const cleanText = (msg.text || '').trim().slice(0, 180);
        if (!cleanText) return;
        const payload: ServerControlMessage = {
          type: 'chat',
          sender: p.name,
          channel: msg.channel,
          text: cleanText,
          ts: nowMs,
        };
        if (msg.channel === 'global') {
          for (const sid of this.players.keys()) {
            this.transport.sendControl(sid, payload);
          }
        } else {
          // Local proximity chat (within AOI)
          const refs = this.grid.queryNeighborhood(p.x, p.z, 1);
          for (const ref of refs) {
            if (ref.kind !== 0) continue;
            const target = this.playersByNumericId.get(ref.numericId);
            if (target) this.transport.sendControl(target.sessionId, payload);
          }
        }
        break;
      }
    }
  }

  private handleAuthoritativeAttack(
    p: ServerPlayer,
    targetNumericId: number | undefined,
    yaw: number,
    nowMs: number
  ): void {
    if (p.inVehicleId) {
      this.sendNotice(p.sessionId, 'warn', 'انزل من المركبة أولًا للقتال.', 'Exit the vehicle before attacking.');
      return;
    }
    const weapon = WEAPON_DEFINITIONS[p.weapon];
    if (!weapon) return;
    if (nowMs - p.lastAttackMs < weapon.cooldownMs) return;

    if (weapon.ammoItem) {
      if (!this.consumeItemFromInventory(p, weapon.ammoItem, 1)) {
        this.sendNotice(
          p.sessionId,
          'warn',
          'نفدت الذخيرة — بدّل للعتلة (1) أو ابحث عن ذخيرة.',
          'Out of ammo — switch to Crowbar (1) or scavenge rounds.'
        );
        return;
      }
    }

    p.lastAttackMs = nowMs;
    p.yaw = yaw;
    p.dirtySelf = true;

    // Alert zombies within authoritative noise radius (Section 5 sound detection)
    for (const z of this.zombies.values()) {
      if (z.aiState === 'ko') continue;
      if (Math.hypot(z.x - p.x, z.z - p.z) <= weapon.noiseRadius) {
        z.alertedUntilMs = Math.max(z.alertedUntilMs, nowMs + 7000);
      }
    }

    // Resolve target zombie (authoritative range validation)
    let target: ServerZombie | undefined;
    if (targetNumericId !== undefined) {
      const candidate = this.zombies.get(targetNumericId);
      if (candidate && candidate.aiState !== 'ko') {
        const d = Math.hypot(candidate.x - p.x, candidate.z - p.z);
        if (d <= weapon.range + candidate.radius + 0.6) {
          target = candidate;
        }
      }
    }
    if (!target) {
      let bestDist = Infinity;
      for (const z of this.zombies.values()) {
        if (z.aiState === 'ko') continue;
        const d = Math.hypot(z.x - p.x, z.z - p.z);
        if (d <= weapon.range + z.radius + 0.4 && d < bestDist) {
          bestDist = d;
          target = z;
        }
      }
    }

    let damage = 0;
    let killed = false;
    let fxX = p.x + Math.sin(yaw) * 1.4;
    let fxZ = p.z + Math.cos(yaw) * 1.4;

    if (target) {
      const skillMult = 1 + Math.floor(p.skills.combat / 25) * 0.08;
      damage = Math.round(weapon.damage * skillMult);
      target.hp = Math.max(0, target.hp - damage);
      target.hitFlashUntilMs = nowMs + 120;
      target.alertedUntilMs = nowMs + 10000;
      p.skills.combat += 8;

      const angleToTarget = Math.atan2(target.x - p.x, target.z - p.z);
      p.yaw = angleToTarget;
      const pushed = resolveWorldCollision(
        this.world,
        target.x + Math.sin(angleToTarget) * weapon.knockback,
        target.z + Math.cos(angleToTarget) * weapon.knockback,
        target.radius,
        this.getStructureColliders()
      );
      target.x = pushed.x;
      target.z = pushed.z;
      this.grid.upsert({ numericId: target.numericId, kind: 1, x: target.x, z: target.z });

      fxX = target.x;
      fxZ = target.z;

      if (target.hp <= 0) {
        target.aiState = 'ko';
        target.respawnAtMs = nowMs + 45000;
        p.kills += 1;
        killed = true;
      }
    }

    // Broadcast combat FX strictly to players in AOI
    const aoiRefs = this.grid.queryNeighborhood(p.x, p.z, 1);
    const fxMsg: ServerControlMessage = {
      type: 'combat_fx',
      attackerNumericId: p.numericId,
      targetNumericId: target?.numericId,
      weapon: p.weapon,
      x: fxX,
      z: fxZ,
      damage,
      killed,
    };
    for (const ref of aoiRefs) {
      if (ref.kind !== 0) continue;
      const peer = this.playersByNumericId.get(ref.numericId);
      if (peer) this.transport.sendControl(peer.sessionId, fxMsg);
    }
  }

  private handleAuthoritativeLoot(p: ServerPlayer, nodeId: string, nowMs: number): void {
    const node = this.world.resourceNodes.find((n) => n.id === nodeId);
    if (!node) return;
    if (this.depletedNodes.has(nodeId)) {
      this.sendNotice(p.sessionId, 'warn', 'هذا المورد تم جمعه بالفعل.', 'This resource node is already depleted.');
      return;
    }
    const dist = Math.hypot(node.x - p.x, node.z - p.z);
    if (dist > 4.2) {
      // Conquer-style auto-travel toward tapped resource node
      p.autoTravelTarget = { x: node.x, z: node.z };
      p.dirtySelf = true;
      this.sendNotice(
        p.sessionId,
        'info',
        'جارٍ التحرك تلقائيًا نحو المورد للجمع...',
        'Auto-moving to resource node to scavenge...'
      );
      return;
    }

    const added = this.addItemToInventory(p, node.itemId, node.amount);
    if (!added) {
      this.sendNotice(
        p.sessionId,
        'warn',
        `الحقيبة ممتلئة (${p.maxSlots} خانات) — اصنع حقيبة أكبر.`,
        `Inventory full (${p.maxSlots} slots) — craft a 20-slot backpack.`
      );
      return;
    }

    this.depletedNodes.set(nodeId, nowMs + node.respawnSeconds * 1000);
    p.skills.scavenging += 10;
    p.dirtySelf = true;
    const def = ITEM_DEFINITIONS[node.itemId];
    this.sendNotice(
      p.sessionId,
      'success',
      `تم جمع ${node.amount}× ${def.nameAr} (+10 استكشاف)`,
      `Scavenged ${node.amount}× ${def.nameEn} (+10 Scavenging)`
    );
    this.broadcastWorldDelta(`استنزاف مورد ${def.nameAr}`, `Resource node ${node.id} depleted`);
  }

  private handleUseItem(p: ServerPlayer, itemId: ItemId): void {
    const def = ITEM_DEFINITIONS[itemId];
    if (!def || def.category !== 'consumable') return;
    if (!this.consumeItemFromInventory(p, itemId, 1)) {
      this.sendNotice(p.sessionId, 'warn', `لا يوجد ${def.nameAr} في الحقيبة.`, `No ${def.nameEn} in inventory.`);
      return;
    }
    if (def.healHp) {
      p.hp = Math.min(p.maxHp, p.hp + def.healHp);
      p.skills.medicine += 8;
    }
    if (def.restoreHunger) {
      p.hunger = Math.min(100, p.hunger + def.restoreHunger);
    }
    if (def.restoreThirst) {
      p.thirst = Math.min(100, p.thirst + def.restoreThirst);
    }
    p.dirtySelf = true;
    this.sendNotice(p.sessionId, 'success', `تم استخدام ${def.nameAr}.`, `Used ${def.nameEn}.`);
  }

  private handleCraftOrBuild(
    p: ServerPlayer,
    recipeId: string,
    placeX?: number,
    placeZ?: number,
    placeYaw?: number
  ): void {
    const recipe = CRAFTING_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return;

    if (recipe.requiredBlueprint && this.getItemCount(p, recipe.requiredBlueprint) < 1) {
      this.sendNotice(
        p.sessionId,
        'warn',
        'تحتاج إلى مخطط التصنيع المطلوب في الحقيبة أولًا.',
        'Required blueprint missing from inventory.'
      );
      return;
    }
    if (recipe.resultType === 'upgrade_backpack' && p.maxSlots >= 20) {
      this.sendNotice(p.sessionId, 'info', 'حقيبتك تمت ترقيتها بالفعل (20 خانة).', 'Backpack already upgraded to 20 slots.');
      return;
    }

    for (const ing of recipe.ingredients) {
      if (this.getItemCount(p, ing.itemId) < ing.count) {
        const def = ITEM_DEFINITIONS[ing.itemId];
        this.sendNotice(
          p.sessionId,
          'warn',
          `الموارد غير كافية: تحتاج ${ing.count}× ${def.nameAr}.`,
          `Missing materials: need ${ing.count}× ${def.nameEn}.`
        );
        return;
      }
    }

    // Atomic deduction
    for (const ing of recipe.ingredients) {
      this.consumeItemFromInventory(p, ing.itemId, ing.count);
    }

    if (recipe.resultType === 'item' && recipe.resultItemId) {
      this.addItemToInventory(p, recipe.resultItemId, recipe.resultCount ?? 1);
      p.skills.medicine += 6;
      p.dirtySelf = true;
      this.sendNotice(p.sessionId, 'success', `تم تصنيع ${recipe.nameAr}.`, `Crafted ${recipe.nameEn}.`);
      return;
    }

    if (recipe.resultType === 'upgrade_backpack') {
      p.maxSlots = 20;
      p.skills.building += 10;
      p.dirtySelf = true;
      this.sendNotice(p.sessionId, 'success', 'تمت ترقية الحقيبة إلى 20 خانة!', 'Backpack upgraded to 20 slots!');
      return;
    }

    if (recipe.resultType === 'structure' && recipe.structureKind) {
      const targetX = typeof placeX === 'number' ? placeX : p.x + Math.sin(p.yaw) * 2.4;
      const targetZ = typeof placeZ === 'number' ? placeZ : p.z + Math.cos(p.yaw) * 2.4;
      const dist = Math.hypot(targetX - p.x, targetZ - p.z);
      const clampedX = dist > 6 ? p.x + Math.sin(p.yaw) * 2.4 : targetX;
      const clampedZ = dist > 6 ? p.z + Math.cos(p.yaw) * 2.4 : targetZ;

      const maxHp =
        recipe.structureKind === 'concrete_wall' ? 350 : recipe.structureKind === 'auto_turret' ? 220 : 160;
      const structure: PlacedStructureDelta = {
        id: `str-${this.nextStructureSeq++}`,
        kind: recipe.structureKind,
        x: Math.round(clampedX * 10) / 10,
        z: Math.round(clampedZ * 10) / 10,
        yaw: typeof placeYaw === 'number' ? placeYaw : p.yaw,
        hp: maxHp,
        maxHp,
        ownerName: p.name,
      };
      this.structures.push(structure);
      p.skills.building += 14;
      p.dirtySelf = true;
      this.sendNotice(
        p.sessionId,
        'success',
        `تم بناء ${recipe.nameAr} وحفظه في العالم الدائم.`,
        `Placed ${recipe.nameEn} and synced as a persistent World Delta.`
      );
      this.broadcastWorldDelta(`بناء ${recipe.nameAr} بواسطة ${p.name}`, `${p.name} built ${recipe.nameEn}`);
    }
  }

  private handleSecureHouse(p: ServerPlayer, buildingId: string, nowMs: number): void {
    const b = this.world.buildings.find((bld) => bld.id === buildingId);
    if (!b || !b.claimable) return;
    if (this.securedBuildings[b.id]) {
      this.sendNotice(p.sessionId, 'info', 'هذا المنزل مؤمّن بالفعل.', 'This house is already secured.');
      return;
    }
    if (!isPointInsideBuilding(p.x, p.z, b, -1.2)) {
      this.sendNotice(p.sessionId, 'warn', 'ادخل المنزل أولًا لتأمينه.', 'Step inside the house first to secure it.');
      return;
    }
    const zombiesInside = Array.from(this.zombies.values()).some(
      (z) => z.aiState !== 'ko' && isPointInsideBuilding(z.x, z.z, b, -1.5)
    );
    if (zombiesInside) {
      this.sendNotice(
        p.sessionId,
        'warn',
        'طهّر المنزل من الزومبي أولًا قبل الاستحواذ والتأمين.',
        'Clear all zombies inside the house before securing it.'
      );
      return;
    }

    this.securedBuildings[b.id] = { ownerName: p.name, securedAt: nowMs };
    p.skills.building += 20;
    p.dirtySelf = true;
    this.sendNotice(
      p.sessionId,
      'success',
      `تم تأمين ${b.nameAr} كمنزل آمن للخروج الآمن!`,
      `Secured ${b.nameEn} as your Safe House!`
    );
    this.broadcastWorldDelta(`تأمين ${b.nameAr} بواسطة ${p.name}`, `${b.nameEn} secured by ${p.name}`);
  }

  private handleToggleVehicle(p: ServerPlayer, vehicleId?: string): void {
    if (p.inVehicleId) {
      const current = this.vehicles.get(p.inVehicleId);
      if (current) {
        current.driverNumericId = null;
      }
      p.inVehicleId = null;
      p.dirtySelf = true;
      this.sendNotice(p.sessionId, 'info', 'تم النزول من المركبة.', 'Exited vehicle.');
      return;
    }

    let target: ServerVehicle | undefined;
    if (vehicleId) {
      target = this.vehicles.get(vehicleId);
    } else {
      let bestDist = 4.6;
      for (const v of this.vehicles.values()) {
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        if (d < bestDist) {
          bestDist = d;
          target = v;
        }
      }
    }

    if (!target || Math.hypot(target.x - p.x, target.z - p.z) > 4.6) {
      this.sendNotice(p.sessionId, 'warn', 'اقترب من الدراجة أو السيارة للركوب.', 'Move closer to a vehicle to board.');
      return;
    }
    if (target.driverNumericId !== null && target.driverNumericId !== p.numericId) {
      this.sendNotice(p.sessionId, 'warn', 'المركبة مستخدمة بواسطة لاعب آخر.', 'Vehicle is occupied by another survivor.');
      return;
    }
    if (target.requiresFuel && target.fuel <= 0) {
      if (this.consumeItemFromInventory(p, 'petrol', 1)) {
        target.fuel = target.maxFuel;
        this.sendNotice(p.sessionId, 'success', 'تم تزويد السيارة بجركن بترول.', 'Refueled sedan with 1 Petrol Jerrycan.');
      } else {
        this.sendNotice(
          p.sessionId,
          'warn',
          'الوقود فارغ — اجمع جركن بترول من محطة النيل.',
          'Out of fuel — scavenge a Petrol Jerrycan from Nile Fuel Station.'
        );
        return;
      }
    }

    target.driverNumericId = p.numericId;
    p.inVehicleId = target.id;
    p.x = target.x;
    p.z = target.z;
    p.dirtySelf = true;
    this.sendNotice(p.sessionId, 'success', `تم ركوب ${target.nameAr}.`, `Boarded ${target.nameEn}.`);
  }

  private getStructureColliders() {
    return this.structures.map((s) => ({
      x: s.x,
      z: s.z,
      radius: s.kind === 'auto_turret' ? 0.65 : 1.05,
    }));
  }

  /**
   * Authoritative 20 Hz Simulation Step
   * Implements Tiered Simulation: only zombies inside active player AOIs tick full AI.
   */
  public step(dtSec: number, nowMs = Date.now()): void {
    const startNs = performance.now();
    const dt = Math.min(Math.max(dtSec, 0.001), 0.1);
    this.serverTick++;

    const structureColliders = this.getStructureColliders();

    // 1. Authoritative Player Movement & Auto-Travel
    for (const p of this.players.values()) {
      if (p.dead) continue;

      let moveX = p.inputDx;
      let moveZ = p.inputDz;

      if (Math.hypot(moveX, moveZ) < 0.05 && p.autoTravelTarget) {
        const dx = p.autoTravelTarget.x - p.x;
        const dz = p.autoTravelTarget.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.7) {
          p.autoTravelTarget = null;
          p.dirtySelf = true;
        } else {
          moveX = dx / dist;
          moveZ = dz / dist;
          p.yaw = Math.atan2(moveX, moveZ);
        }
      }

      const len = Math.hypot(moveX, moveZ);
      if (len > 0.01) {
        const nx = moveX / Math.max(1, len);
        const nz = moveZ / Math.max(1, len);
        let speed = p.sprint ? PLAYER_SPRINT_SPEED : PLAYER_BASE_SPEED;
        const vehicle = p.inVehicleId ? this.vehicles.get(p.inVehicleId) : null;
        if (vehicle) {
          speed = !vehicle.requiresFuel || vehicle.fuel > 0 ? vehicle.maxSpeed : 2.5;
        }

        const resolved = resolveWorldCollision(
          this.world,
          p.x + nx * speed * dt,
          p.z + nz * speed * dt,
          PLAYER_RADIUS,
          structureColliders
        );
        p.x = resolved.x;
        p.z = resolved.z;
        this.grid.upsert({ numericId: p.numericId, kind: 0, x: p.x, z: p.z });

        if (vehicle) {
          vehicle.x = p.x;
          vehicle.z = p.z;
          vehicle.yaw = p.yaw;
          if (vehicle.requiresFuel) {
            vehicle.fuel = Math.max(0, vehicle.fuel - dt * 1.4);
          }
          p.skills.driving += dt * 1.2;
          this.grid.upsert({ numericId: vehicle.numericId, kind: 2, x: vehicle.x, z: vehicle.z });
        }
      }
    }

    // 2. Tiered Zombie Simulation (ONLY zombies within active player AOIs tick full AI!)
    const activeZombieIds = new Set<number>();
    for (const p of this.players.values()) {
      if (p.dead) continue;
      const nearby = this.grid.queryNeighborhood(p.x, p.z, 1);
      for (const ref of nearby) {
        if (ref.kind === 1) activeZombieIds.add(ref.numericId);
      }
    }

    let activeAttackers = 0;
    for (const zId of activeZombieIds) {
      const z = this.zombies.get(zId);
      if (z && (z.aiState === 'windup' || z.aiState === 'attack')) activeAttackers++;
    }

    for (const zId of activeZombieIds) {
      const z = this.zombies.get(zId);
      if (!z) continue;

      if (z.aiState === 'ko') {
        if (nowMs >= z.respawnAtMs) {
          z.hp = z.maxHp;
          z.x = z.homeX;
          z.z = z.homeZ;
          z.aiState = 'patrol';
          z.stateTimer = 1.5;
          this.grid.upsert({ numericId: z.numericId, kind: 1, x: z.x, z: z.z });
        }
        continue;
      }

      // Find nearest living, non-safe-house player
      let targetPlayer: ServerPlayer | null = null;
      let targetDist = Infinity;
      const sightRange = z.tier === 'beta' ? 19 : z.tier === 'alpha' ? 16 : 12.5;
      const effectiveSight = nowMs < z.alertedUntilMs ? sightRange + 14 : sightRange;

      for (const p of this.players.values()) {
        if (p.dead) continue;
        // Players inside a secured house are protected from zombies outside (Section 4 & 7)
        const inSecured = this.world.buildings.some(
          (b) => Boolean(this.securedBuildings[b.id]) && isPointInsideBuilding(p.x, p.z, b, 0.2)
        );
        if (inSecured) continue;
        const d = Math.hypot(p.x - z.x, p.z - z.z);
        if (d < effectiveSight && d < targetDist) {
          targetDist = d;
          targetPlayer = p;
        }
      }

      if (z.aiState === 'windup') {
        z.stateTimer -= dt;
        if (z.stateTimer <= 0) {
          z.aiState = 'attack';
          z.stateTimer = 0.14;
          const strikeRange = z.tier === 'alpha' ? 3.2 : 2.1;
          if (targetPlayer && targetDist <= strikeRange) {
            targetPlayer.hp = Math.max(0, targetPlayer.hp - z.damage);
            targetPlayer.hitFlashUntilMs = nowMs + 150;
            targetPlayer.dirtySelf = true;
            if (targetPlayer.hp <= 0) {
              targetPlayer.dead = true;
              targetPlayer.autoTravelTarget = null;
              if (targetPlayer.inVehicleId) {
                const v = this.vehicles.get(targetPlayer.inVehicleId);
                if (v) v.driverNumericId = null;
                targetPlayer.inVehicleId = null;
              }
            }
          }
        }
        continue;
      }

      if (z.aiState === 'attack') {
        z.stateTimer -= dt;
        if (z.stateTimer <= 0) {
          z.aiState = 'recover';
          z.stateTimer = z.tier === 'alpha' ? 0.95 : 0.55;
        }
        continue;
      }

      if (z.aiState === 'recover') {
        z.stateTimer -= dt;
        if (z.stateTimer <= 0) z.aiState = 'chase';
        continue;
      }

      if (targetPlayer) {
        z.aiState = 'chase';
        const engageRange = z.tier === 'alpha' ? 2.6 : 1.75;
        if (targetDist <= engageRange && activeAttackers < 2) {
          z.aiState = 'windup';
          z.stateTimer = z.tier === 'alpha' ? 0.65 : z.tier === 'beta' ? 0.34 : 0.45;
          z.yaw = Math.atan2(targetPlayer.x - z.x, targetPlayer.z - z.z);
          activeAttackers++;
        } else if (targetDist > 0.4) {
          // 3 Distinct Archetype Movement Policies:
          let speedMult = 1;
          let flankOffset = 0;
          if (z.tier === 'beta') {
            speedMult = Math.sin(nowMs * 0.005 + z.numericId) > -0.15 ? 1.22 : 0.72;
            flankOffset = Math.sin(nowMs * 0.003 + z.numericId) * 0.32;
          } else if (z.tier === 'alpha') {
            speedMult = targetDist < 9 ? 1.18 : 0.85;
          }
          const angle = Math.atan2(targetPlayer.x - z.x, targetPlayer.z - z.z) + flankOffset;
          z.yaw = angle;
          const next = resolveWorldCollision(
            this.world,
            z.x + Math.sin(angle) * z.speed * speedMult * dt,
            z.z + Math.cos(angle) * z.speed * speedMult * dt,
            z.radius,
            structureColliders
          );
          z.x = next.x;
          z.z = next.z;
          this.grid.upsert({ numericId: z.numericId, kind: 1, x: z.x, z: z.z });
        }
      } else {
        z.aiState = 'patrol';
        z.stateTimer -= dt;
        if (z.stateTimer <= 0) {
          z.patrolAngle += 1.35;
          z.stateTimer = 2.0 + (z.numericId % 3) * 0.6;
        }
        const tx = z.homeX + Math.sin(z.patrolAngle) * 3.5;
        const tz = z.homeZ + Math.cos(z.patrolAngle) * 3.5;
        const pdx = tx - z.x;
        const pdz = tz - z.z;
        const pdist = Math.hypot(pdx, pdz);
        if (pdist > 0.3) {
          z.yaw = Math.atan2(pdx, pdz);
          const next = resolveWorldCollision(
            this.world,
            z.x + (pdx / pdist) * (z.speed * 0.32) * dt,
            z.z + (pdz / pdist) * (z.speed * 0.32) * dt,
            z.radius,
            structureColliders
          );
          z.x = next.x;
          z.z = next.z;
          this.grid.upsert({ numericId: z.numericId, kind: 1, x: z.x, z: z.z });
        }
      }
    }

    // 3. Server-Authoritative Auto-Turret Defense (works even while owner is away!)
    for (const s of this.structures) {
      if (s.kind !== 'auto_turret') continue;
      const nextReady = this.turretCooldowns.get(s.id) ?? 0;
      if (nowMs < nextReady) continue;
      const nearby = this.grid.queryNeighborhood(s.x, s.z, 1);
      let target: ServerZombie | null = null;
      let bestDist = 14;
      for (const ref of nearby) {
        if (ref.kind !== 1) continue;
        const z = this.zombies.get(ref.numericId);
        if (!z || z.aiState === 'ko') continue;
        const d = Math.hypot(z.x - s.x, z.z - s.z);
        if (d < bestDist) {
          bestDist = d;
          target = z;
        }
      }
      if (target) {
        this.turretCooldowns.set(s.id, nowMs + 1150);
        target.hp = Math.max(0, target.hp - 22);
        target.hitFlashUntilMs = nowMs + 100;
        const killed = target.hp <= 0;
        if (killed) {
          target.aiState = 'ko';
          target.respawnAtMs = nowMs + 45000;
        }
        for (const ref of nearby) {
          if (ref.kind !== 0) continue;
          const peer = this.playersByNumericId.get(ref.numericId);
          if (peer) {
            this.transport.sendControl(peer.sessionId, {
              type: 'combat_fx',
              attackerNumericId: 0,
              targetNumericId: target.numericId,
              weapon: 'rifle',
              x: target.x,
              z: target.z,
              damage: 22,
              killed,
            });
          }
        }
      }
    }

    // 4. Low-Frequency 1 Hz Pass: Timestamp Resource Respawns & Survival Needs
    if (nowMs - this.lastLowFreqMs >= 1000) {
      this.lastLowFreqMs = nowMs;

      let nodeRespawned = false;
      for (const [nodeId, respawnAt] of this.depletedNodes.entries()) {
        if (nowMs >= respawnAt) {
          this.depletedNodes.delete(nodeId);
          nodeRespawned = true;
        }
      }
      if (nodeRespawned) {
        this.broadcastWorldDelta('تجدد مورد في الحي', 'Resource node respawned');
      }

      for (const p of this.players.values()) {
        if (p.dead) continue;
        p.hunger = Math.max(0, p.hunger - 0.14);
        p.thirst = Math.max(0, p.thirst - 0.2);
        p.dirtySelf = true;
      }
    }

    // 5. Adaptive 12 Hz Compact Binary AOI Entity Broadcast
    if (nowMs - this.lastBroadcastMs >= 80) {
      this.lastBroadcastMs = nowMs;
      this.broadcastAoiSnapshots(nowMs);
    }

    // 6. Real Measured Server Metrics every 2.5s
    if (nowMs - this.lastMetricsMs >= 2500) {
      this.lastMetricsMs = nowMs;
      const metrics = this.getMetricsSnapshot();
      for (const sid of this.players.keys()) {
        this.transport.sendControl(sid, { type: 'metrics', metrics });
      }
    }

    const elapsedMs = performance.now() - startNs;
    this.tickMsRolling = this.tickMsRolling * 0.9 + elapsedMs * 0.1;
  }

  private broadcastAoiSnapshots(nowMs: number): void {
    for (const p of this.players.values()) {
      const refs = this.grid.queryNeighborhood(p.x, p.z, 1);
      const batchEntities: BinaryEntitySnapshot[] = [];
      const newMetas: EntityMetaEntry[] = [];

      for (const ref of refs) {
        if (!p.knownMetaIds.has(ref.numericId)) {
          const meta = this.getMetaForNumericId(ref.numericId);
          if (meta) {
            newMetas.push(meta);
            p.knownMetaIds.add(ref.numericId);
          }
        }

        if (ref.kind === 0) {
          const pl = this.playersByNumericId.get(ref.numericId);
          if (!pl) continue;
          const moving = Math.hypot(pl.inputDx, pl.inputDz) > 0.05 || pl.autoTravelTarget !== null;
          const animState: EntityAnimState = pl.dead ? 4 : moving ? 1 : 0;
          const flags = (pl.inVehicleId ? 1 : 0) | (nowMs < pl.hitFlashUntilMs ? 2 : 0);
          batchEntities.push({
            numericId: pl.numericId,
            kind: 0,
            tierCode: 0,
            x: pl.x,
            z: pl.z,
            yaw: pl.yaw,
            hp: pl.hp,
            maxHp: pl.maxHp,
            animState,
            flags,
          });
        } else if (ref.kind === 1) {
          const z = this.zombies.get(ref.numericId);
          if (!z) continue;
          const animState: EntityAnimState =
            z.aiState === 'ko'
              ? 4
              : z.aiState === 'attack'
                ? 3
                : z.aiState === 'windup'
                  ? 2
                  : z.aiState === 'chase'
                    ? 1
                    : 0;
          const flags = nowMs < z.hitFlashUntilMs ? 2 : 0;
          batchEntities.push({
            numericId: z.numericId,
            kind: 1,
            tierCode: zombieTierToCode(z.tier),
            x: z.x,
            z: z.z,
            yaw: z.yaw,
            hp: z.hp,
            maxHp: z.maxHp,
            animState,
            flags,
          });
        } else if (ref.kind === 2) {
          const v = this.vehiclesByNumericId.get(ref.numericId);
          if (!v) continue;
          batchEntities.push({
            numericId: v.numericId,
            kind: 2,
            tierCode: v.kind === 'sedan' ? 1 : 0,
            x: v.x,
            z: v.z,
            yaw: v.yaw,
            hp: Math.round(v.fuel),
            maxHp: v.maxFuel,
            animState: v.driverNumericId !== null ? 1 : 0,
            flags: v.driverNumericId !== null ? 1 : 0,
          });
        }
      }

      if (newMetas.length > 0) {
        this.transport.sendControl(p.sessionId, { type: 'entity_meta', metas: newMetas });
      }

      const bin = encodeEntityBatch({
        serverTick: this.serverTick,
        ackSeq: p.lastSeq,
        entities: batchEntities,
      });
      this.transport.sendBinary(p.sessionId, bin);

      if (p.dirtySelf) {
        p.dirtySelf = false;
        this.transport.sendControl(p.sessionId, {
          type: 'self_state',
          self: this.toSelfState(p),
        });
      }
    }
  }
}
