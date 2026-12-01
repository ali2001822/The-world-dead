import { computeDeterministicHash, type ItemId } from './staticCatalog';

export const WORLD_SEED = 'CAIRO-GIZA-SECTOR-01';
export const GENERATOR_VERSION = '1.0.0';
export const WORLD_HALF_SIZE = 70; // 140m x 140m playable sector

export type BuildingKind = 'house' | 'supermarket' | 'pharmacy' | 'fuel' | 'workshop' | 'apartment' | 'warehouse' | 'clinic';
export type DoorSide = 'north' | 'south' | 'east' | 'west';
export type ZombieTier = 'gamma' | 'beta' | 'alpha';
export type VehicleKind = 'bicycle' | 'sedan';

export interface WallBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  height: number;
}

export interface GeneratedBuilding {
  id: string;
  nameAr: string;
  nameEn: string;
  kind: BuildingKind;
  cx: number;
  cz: number;
  width: number;
  depth: number;
  height: number;
  floors: number;
  doorSide: DoorSide;
  doorWidth: number;
  claimable: boolean;
  wallColorHex: string;
  roofColorHex: string;
  trimColorHex: string;
  walls: WallBox[];
}

export interface GeneratedResourceNode {
  id: string;
  itemId: ItemId;
  amount: number;
  x: number;
  z: number;
  buildingId?: string;
  respawnSeconds: number;
}

export interface GeneratedVehicleSpawn {
  id: string;
  kind: VehicleKind;
  nameAr: string;
  nameEn: string;
  x: number;
  z: number;
  yaw: number;
  maxSpeed: number;
  requiresFuel: boolean;
  initialFuel: number;
}

export interface GeneratedZombieSpawn {
  id: string;
  numericId: number;
  tier: ZombieTier;
  x: number;
  z: number;
  maxHp: number;
  speed: number;
  damage: number;
  radius: number;
}

export interface GeneratedProp {
  id: string;
  kind: 'palm' | 'lamp' | 'rubble' | 'wreck_car' | 'barrier';
  x: number;
  z: number;
  yaw: number;
  scale: number;
  blocksMovement: boolean;
  radius: number;
}

export interface DeterministicWorld {
  seed: string;
  generatorVersion: string;
  manifestHash: string;
  halfSize: number;
  buildings: GeneratedBuilding[];
  resourceNodes: GeneratedResourceNode[];
  vehicles: GeneratedVehicleSpawn[];
  zombieSpawns: GeneratedZombieSpawn[];
  props: GeneratedProp[];
}

/** Deterministic Mulberry32 PRNG — identical output across Node.js and all browsers */
export function createDeterministicRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildWallSegments(
  cx: number,
  cz: number,
  w: number,
  d: number,
  h: number,
  doorSide: DoorSide,
  doorW: number
): WallBox[] {
  const t = 0.45;
  const hw = w / 2;
  const hd = d / 2;
  const walls: WallBox[] = [];

  // North wall (z = cz + hd)
  if (doorSide === 'north') {
    const segW = (w - doorW) / 2;
    walls.push({ minX: cx - hw, maxX: cx - hw + segW, minZ: cz + hd - t, maxZ: cz + hd, height: h });
    walls.push({ minX: cx + hw - segW, maxX: cx + hw, minZ: cz + hd - t, maxZ: cz + hd, height: h });
  } else {
    walls.push({ minX: cx - hw, maxX: cx + hw, minZ: cz + hd - t, maxZ: cz + hd, height: h });
  }

  // South wall (z = cz - hd)
  if (doorSide === 'south') {
    const segW = (w - doorW) / 2;
    walls.push({ minX: cx - hw, maxX: cx - hw + segW, minZ: cz - hd, maxZ: cz - hd + t, height: h });
    walls.push({ minX: cx + hw - segW, maxX: cx + hw, minZ: cz - hd, maxZ: cz - hd + t, height: h });
  } else {
    walls.push({ minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz - hd + t, height: h });
  }

  // West wall (x = cx - hw)
  if (doorSide === 'west') {
    const segD = (d - doorW) / 2;
    walls.push({ minX: cx - hw, maxX: cx - hw + t, minZ: cz - hd, maxZ: cz - hd + segD, height: h });
    walls.push({ minX: cx - hw, maxX: cx - hw + t, minZ: cz + hd - segD, maxZ: cz + hd, height: h });
  } else {
    walls.push({ minX: cx - hw, maxX: cx - hw + t, minZ: cz - hd, maxZ: cz + hd, height: h });
  }

  // East wall (x = cx + hw)
  if (doorSide === 'east') {
    const segD = (d - doorW) / 2;
    walls.push({ minX: cx + hw - t, maxX: cx + hw, minZ: cz - hd, maxZ: cz - hd + segD, height: h });
    walls.push({ minX: cx + hw - t, maxX: cx + hw, minZ: cz + hd - segD, maxZ: cz + hd, height: h });
  } else {
    walls.push({ minX: cx + hw - t, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd, height: h });
  }

  return walls;
}

interface BuildingBlueprint {
  id: string;
  nameAr: string;
  nameEn: string;
  kind: BuildingKind;
  cx: number;
  cz: number;
  width: number;
  depth: number;
  height: number;
  floors: number;
  doorSide: DoorSide;
  doorWidth: number;
  claimable: boolean;
  wallColorHex: string;
  roofColorHex: string;
  trimColorHex: string;
}

const CAIRO_GIZA_BLUEPRINTS: BuildingBlueprint[] = [
  // NW Quadrant (near starter spawn)
  {
    id: 'bld-giza-house-1',
    nameAr: 'منزل الجيزة #1',
    nameEn: 'Giza Starter House',
    kind: 'house',
    cx: -18,
    cz: 17,
    width: 12,
    depth: 10,
    height: 4.2,
    floors: 1,
    doorSide: 'south',
    doorWidth: 2.8,
    claimable: true,
    wallColorHex: '#C9B79C',
    roofColorHex: '#8C7A64',
    trimColorHex: '#5C4F42',
  },
  {
    id: 'bld-fajr-market',
    nameAr: 'سوبر ماركت الفجر',
    nameEn: 'Al-Fajr Supermarket',
    kind: 'supermarket',
    cx: -39,
    cz: 19,
    width: 16,
    depth: 12,
    height: 4.8,
    floors: 1,
    doorSide: 'south',
    doorWidth: 3.4,
    claimable: false,
    wallColorHex: '#B6C0C7',
    roofColorHex: '#596975',
    trimColorHex: '#2F5E78',
  },
  {
    id: 'bld-dokki-apts',
    nameAr: 'عمارة الدقي السكنية',
    nameEn: 'Dokki Apartments',
    kind: 'apartment',
    cx: -24,
    cz: 42,
    width: 15,
    depth: 13,
    height: 8.6,
    floors: 2,
    doorSide: 'south',
    doorWidth: 3.0,
    claimable: false,
    wallColorHex: '#C4AA8B',
    roofColorHex: '#7A6855',
    trimColorHex: '#4F4236',
  },
  // NE Quadrant
  {
    id: 'bld-shifa-pharmacy',
    nameAr: 'صيدلية الشفاء',
    nameEn: 'Al-Shifa Pharmacy',
    kind: 'pharmacy',
    cx: 18,
    cz: 17,
    width: 12,
    depth: 10,
    height: 4.4,
    floors: 1,
    doorSide: 'south',
    doorWidth: 2.8,
    claimable: false,
    wallColorHex: '#CFD9D3',
    roofColorHex: '#4E7262',
    trimColorHex: '#2E7D57',
  },
  {
    id: 'bld-zamalek-clinic',
    nameAr: 'عيادة الزمالك',
    nameEn: 'Zamalek Clinic',
    kind: 'clinic',
    cx: 41,
    cz: 20,
    width: 14,
    depth: 12,
    height: 5.4,
    floors: 1,
    doorSide: 'west',
    doorWidth: 3.0,
    claimable: false,
    wallColorHex: '#D6D3C9',
    roofColorHex: '#5A7672',
    trimColorHex: '#2F6F65',
  },
  {
    id: 'bld-imbaba-house-3',
    nameAr: 'منزل إمبابة #3',
    nameEn: 'Imbaba Villa #3',
    kind: 'house',
    cx: 24,
    cz: 42,
    width: 12,
    depth: 11,
    height: 4.4,
    floors: 1,
    doorSide: 'south',
    doorWidth: 2.8,
    claimable: true,
    wallColorHex: '#C8B093',
    roofColorHex: '#846D56',
    trimColorHex: '#574636',
  },
  // SW Quadrant
  {
    id: 'bld-nile-fuel',
    nameAr: 'محطة وقود النيل',
    nameEn: 'Nile Fuel Station',
    kind: 'fuel',
    cx: -20,
    cz: -19,
    width: 14,
    depth: 10,
    height: 4.6,
    floors: 1,
    doorSide: 'north',
    doorWidth: 3.6,
    claimable: false,
    wallColorHex: '#C7B8A6',
    roofColorHex: '#8F4636',
    trimColorHex: '#B83B2A',
  },
  {
    id: 'bld-boulak-warehouse',
    nameAr: 'مخزن بولاق التجاري',
    nameEn: 'Boulak Warehouse',
    kind: 'warehouse',
    cx: -43,
    cz: -36,
    width: 18,
    depth: 14,
    height: 6.2,
    floors: 1,
    doorSide: 'east',
    doorWidth: 4.0,
    claimable: false,
    wallColorHex: '#9FA4A8',
    roofColorHex: '#586068',
    trimColorHex: '#3E464E',
  },
  // SE Quadrant
  {
    id: 'bld-haram-house-2',
    nameAr: 'منزل الهرم المهجور',
    nameEn: 'Abandoned Haram House',
    kind: 'house',
    cx: 19,
    cz: -18,
    width: 12,
    depth: 10,
    height: 4.2,
    floors: 1,
    doorSide: 'north',
    doorWidth: 2.8,
    claimable: true,
    wallColorHex: '#C4AF94',
    roofColorHex: '#7F6E5B',
    trimColorHex: '#4F4438',
  },
  {
    id: 'bld-maadi-workshop',
    nameAr: 'ورشة المعادي',
    nameEn: 'Maadi Workshop',
    kind: 'workshop',
    cx: 41,
    cz: -28,
    width: 15,
    depth: 12,
    height: 5.0,
    floors: 1,
    doorSide: 'north',
    doorWidth: 3.4,
    claimable: false,
    wallColorHex: '#A7A6A0',
    roofColorHex: '#5D5E66',
    trimColorHex: '#9A632A',
  },
];

let cachedWorld: DeterministicWorld | null = null;

export function generateDeterministicWorld(
  seed = WORLD_SEED,
  generatorVersion = GENERATOR_VERSION
): DeterministicWorld {
  if (cachedWorld && cachedWorld.seed === seed && cachedWorld.generatorVersion === generatorVersion) {
    return cachedWorld;
  }

  const rng = createDeterministicRng(`${seed}::${generatorVersion}`);

  const buildings: GeneratedBuilding[] = CAIRO_GIZA_BLUEPRINTS.map((bp) => ({
    ...bp,
    walls: buildWallSegments(bp.cx, bp.cz, bp.width, bp.depth, bp.height, bp.doorSide, bp.doorWidth),
  }));

  // 24 deterministic resource nodes placed inside buildings & streets (tap-to-loot only)
  const resourceNodes: GeneratedResourceNode[] = [
    // Starter house & street near spawn
    { id: 'res-01', itemId: 'wood', amount: 3, x: -16, z: 18, buildingId: 'bld-giza-house-1', respawnSeconds: 180 },
    { id: 'res-02', itemId: 'cloth', amount: 2, x: -21, z: 16, buildingId: 'bld-giza-house-1', respawnSeconds: 180 },
    { id: 'res-03', itemId: 'water', amount: 2, x: -7, z: 8.5, respawnSeconds: 150 },
    { id: 'res-04', itemId: 'scrap_iron', amount: 2, x: 8.5, z: -8, respawnSeconds: 180 },
    // Supermarket
    { id: 'res-05', itemId: 'food', amount: 3, x: -35, z: 20, buildingId: 'bld-fajr-market', respawnSeconds: 240 },
    { id: 'res-06', itemId: 'water', amount: 3, x: -43, z: 19, buildingId: 'bld-fajr-market', respawnSeconds: 240 },
    { id: 'res-07', itemId: 'cloth', amount: 3, x: -39, z: 23, buildingId: 'bld-fajr-market', respawnSeconds: 240 },
    { id: 'res-08', itemId: 'seeds', amount: 4, x: -34, z: 16, buildingId: 'bld-fajr-market', respawnSeconds: 300 },
    // Pharmacy & Clinic
    { id: 'res-09', itemId: 'medkit', amount: 2, x: 18, z: 18, buildingId: 'bld-shifa-pharmacy', respawnSeconds: 300 },
    { id: 'res-10', itemId: 'bandage', amount: 3, x: 21, z: 16, buildingId: 'bld-shifa-pharmacy', respawnSeconds: 240 },
    { id: 'res-11', itemId: 'medkit', amount: 2, x: 42, z: 21, buildingId: 'bld-zamalek-clinic', respawnSeconds: 300 },
    // Fuel Station (Petrol Jerrycans — Section 8 barter unit)
    { id: 'res-12', itemId: 'petrol', amount: 2, x: -18, z: -18, buildingId: 'bld-nile-fuel', respawnSeconds: 300 },
    { id: 'res-13', itemId: 'petrol', amount: 2, x: -24, z: -20, buildingId: 'bld-nile-fuel', respawnSeconds: 300 },
    { id: 'res-14', itemId: 'ammo_9mm', amount: 12, x: -15, z: -13, respawnSeconds: 240 },
    // Workshop & Blueprint
    { id: 'res-15', itemId: 'turret_blueprint', amount: 1, x: 43, z: -29, buildingId: 'bld-maadi-workshop', respawnSeconds: 600 },
    { id: 'res-16', itemId: 'scrap_iron', amount: 4, x: 37, z: -27, buildingId: 'bld-maadi-workshop', respawnSeconds: 240 },
    { id: 'res-17', itemId: 'ammo_shell', amount: 6, x: 41, z: -25, buildingId: 'bld-maadi-workshop', respawnSeconds: 260 },
    // Warehouse (Construction Materials)
    { id: 'res-18', itemId: 'wood', amount: 5, x: -40, z: -34, buildingId: 'bld-boulak-warehouse', respawnSeconds: 240 },
    { id: 'res-19', itemId: 'concrete', amount: 4, x: -46, z: -37, buildingId: 'bld-boulak-warehouse', respawnSeconds: 240 },
    { id: 'res-20', itemId: 'brick', amount: 5, x: -42, z: -40, buildingId: 'bld-boulak-warehouse', respawnSeconds: 240 },
    // Abandoned Houses & Apartments
    { id: 'res-21', itemId: 'food', amount: 2, x: 19, z: -19, buildingId: 'bld-haram-house-2', respawnSeconds: 220 },
    { id: 'res-22', itemId: 'ammo_9mm', amount: 10, x: -24, z: 42, buildingId: 'bld-dokki-apts', respawnSeconds: 260 },
    { id: 'res-23', itemId: 'petrol', amount: 1, x: 24, z: 42, buildingId: 'bld-imbaba-house-3', respawnSeconds: 280 },
    { id: 'res-24', itemId: 'wood', amount: 3, x: 11, z: 9, respawnSeconds: 180 },
  ];

  // 2 deterministic vehicles (Bicycle + Sedan per Section 20)
  const vehicles: GeneratedVehicleSpawn[] = [
    {
      id: 'veh-bike-1',
      kind: 'bicycle',
      nameAr: 'دراجة هوائية',
      nameEn: 'Utility Bicycle',
      x: -8.5,
      z: 3.2,
      yaw: 0.25,
      maxSpeed: 10.5,
      requiresFuel: false,
      initialFuel: 100,
    },
    {
      id: 'veh-sedan-1',
      kind: 'sedan',
      nameAr: 'سيارة سيدان',
      nameEn: 'Cairo Sedan',
      x: 11.5,
      z: -3.2,
      yaw: Math.PI,
      maxSpeed: 15.0,
      requiresFuel: true,
      initialFuel: 60,
    },
  ];

  // 12 deterministic zombie spawns (safe >=13m away from origin (0,0) so spawn survives without input)
  const zombieSpawns: GeneratedZombieSpawn[] = [
    { id: 'zmb-01', numericId: 1001, tier: 'gamma', x: -18, z: 17, maxHp: 70, speed: 3.1, damage: 10, radius: 0.65 },
    { id: 'zmb-02', numericId: 1002, tier: 'gamma', x: 15, z: 11, maxHp: 70, speed: 3.2, damage: 10, radius: 0.65 },
    { id: 'zmb-03', numericId: 1003, tier: 'gamma', x: -16, z: -12, maxHp: 70, speed: 3.0, damage: 10, radius: 0.65 },
    { id: 'zmb-04', numericId: 1004, tier: 'gamma', x: 19, z: -18, maxHp: 70, speed: 3.1, damage: 10, radius: 0.65 },
    { id: 'zmb-05', numericId: 1005, tier: 'gamma', x: -37, z: 12, maxHp: 70, speed: 3.2, damage: 10, radius: 0.65 },
    { id: 'zmb-06', numericId: 1006, tier: 'gamma', x: 25, z: 33, maxHp: 70, speed: 3.0, damage: 10, radius: 0.65 },
    // Beta Runners (fast sound-reactive flankers)
    { id: 'zmb-07', numericId: 1007, tier: 'beta', x: -29, z: 6, maxHp: 85, speed: 5.2, damage: 14, radius: 0.6 },
    { id: 'zmb-08', numericId: 1008, tier: 'beta', x: 28, z: -6, maxHp: 85, speed: 5.3, damage: 14, radius: 0.6 },
    { id: 'zmb-09', numericId: 1009, tier: 'beta', x: 10, z: 29, maxHp: 85, speed: 5.2, damage: 14, radius: 0.6 },
    { id: 'zmb-10', numericId: 1010, tier: 'beta', x: -32, z: -26, maxHp: 85, speed: 5.1, damage: 14, radius: 0.6 },
    // Alpha Brutes (heavy telegraphed chargers)
    { id: 'zmb-11', numericId: 1011, tier: 'alpha', x: 40, z: -16, maxHp: 180, speed: 3.7, damage: 24, radius: 0.95 },
    { id: 'zmb-12', numericId: 1012, tier: 'alpha', x: -40, z: 34, maxHp: 180, speed: 3.7, damage: 24, radius: 0.95 },
  ];

  // Deterministic urban Cairo/Giza props (palm trees, street lamps, roadblocks, wrecked cars)
  const props: GeneratedProp[] = [];
  let propIdx = 0;

  // Palm trees lining main avenues (outside road asphalt width [-6, 6])
  const palmSpots: Array<[number, number]> = [
    [-10, 7.8], [-27, 7.8], [-50, 7.8], [10, 7.8], [28, 7.8], [48, 7.8],
    [-10, -7.8], [-31, -7.8], [-52, -7.8], [10, -7.8], [30, -7.8], [50, -7.8],
    [7.8, 28], [-7.8, 28], [7.8, -28], [-7.8, -28],
    [-55, 52], [55, 52], [-55, -52], [55, -52],
  ];
  for (const [x, z] of palmSpots) {
    props.push({
      id: `prop-${++propIdx}`,
      kind: 'palm',
      x,
      z,
      yaw: rng() * Math.PI * 2,
      scale: 0.88 + rng() * 0.28,
      blocksMovement: true,
      radius: 0.55,
    });
  }

  // Street lamps along intersections
  const lampSpots: Array<[number, number]> = [
    [-7.2, 7.2], [7.2, 7.2], [-7.2, -7.2], [7.2, -7.2],
    [-24, 7.2], [24, 7.2], [-24, -7.2], [24, -7.2],
    [7.2, 24], [-7.2, -24],
  ];
  for (const [x, z] of lampSpots) {
    props.push({
      id: `prop-${++propIdx}`,
      kind: 'lamp',
      x,
      z,
      yaw: x < 0 ? 0 : Math.PI,
      scale: 1,
      blocksMovement: true,
      radius: 0.3,
    });
  }

  // Abandoned wrecked cars & concrete rubble barriers for atmospheric urban storytelling
  const wrecks: Array<[number, number, number]> = [
    [-22, 2.2, 0.35],
    [25, -2.5, -0.45],
    [-2.5, 29, 1.3],
    [2.8, -32, -1.2],
    [35, 3, 2.6],
  ];
  for (const [x, z, yaw] of wrecks) {
    props.push({
      id: `prop-${++propIdx}`,
      kind: 'wreck_car',
      x,
      z,
      yaw,
      scale: 1,
      blocksMovement: true,
      radius: 1.6,
    });
  }

  const barriers: Array<[number, number, number]> = [
    [-58, 0, Math.PI / 2],
    [58, 0, Math.PI / 2],
    [0, 58, 0],
    [0, -58, 0],
    [-12, 26, 0.2],
    [32, 12, -0.3],
  ];
  for (const [x, z, yaw] of barriers) {
    props.push({
      id: `prop-${++propIdx}`,
      kind: 'barrier',
      x,
      z,
      yaw,
      scale: 1,
      blocksMovement: true,
      radius: 1.2,
    });
  }

  const manifestPayload = JSON.stringify({
    seed,
    generatorVersion,
    buildings: buildings.map((b) => [b.id, b.cx, b.cz, b.width, b.depth, b.doorSide]),
    resources: resourceNodes.map((r) => [r.id, r.itemId, r.x, r.z]),
    zombies: zombieSpawns.map((z) => [z.id, z.tier, z.x, z.z]),
  });

  const world: DeterministicWorld = {
    seed,
    generatorVersion,
    manifestHash: computeDeterministicHash(manifestPayload),
    halfSize: WORLD_HALF_SIZE,
    buildings,
    resourceNodes,
    vehicles,
    zombieSpawns,
    props,
  };

  if (seed === WORLD_SEED && generatorVersion === GENERATOR_VERSION) {
    cachedWorld = world;
  }
  return world;
}

export function isPointInsideBuilding(x: number, z: number, b: GeneratedBuilding, margin = 0): boolean {
  return (
    x >= b.cx - b.width / 2 + margin &&
    x <= b.cx + b.width / 2 - margin &&
    z >= b.cz - b.depth / 2 + margin &&
    z <= b.cz + b.depth / 2 - margin
  );
}

export interface PlacedStructureCollider {
  x: number;
  z: number;
  radius: number;
}

/**
 * Shared deterministic circle-vs-AABB/circle collision solver used identically by
 * client-side movement prediction and server-authoritative movement validation.
 */
export function resolveWorldCollision(
  world: DeterministicWorld,
  x: number,
  z: number,
  actorRadius: number,
  placedStructures: PlacedStructureCollider[] = []
): { x: number; z: number } {
  let rx = Math.max(-world.halfSize + 2, Math.min(world.halfSize - 2, x));
  let rz = Math.max(-world.halfSize + 2, Math.min(world.halfSize - 2, z));

  // Push out of building walls (leaving doorways cleanly walkable)
  for (const b of world.buildings) {
    // Quick broadphase AABB check
    if (
      rx + actorRadius < b.cx - b.width / 2 - 1 ||
      rx - actorRadius > b.cx + b.width / 2 + 1 ||
      rz + actorRadius < b.cz - b.depth / 2 - 1 ||
      rz - actorRadius > b.cz + b.depth / 2 + 1
    ) {
      continue;
    }
    for (const w of b.walls) {
      const closestX = Math.max(w.minX, Math.min(rx, w.maxX));
      const closestZ = Math.max(w.minZ, Math.min(rz, w.maxZ));
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < actorRadius * actorRadius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = actorRadius - dist;
          rx += (dx / dist) * push;
          rz += (dz / dist) * push;
        } else {
          // Center inside wall — push out along shallowest axis
          const penLeft = Math.abs(rx - w.minX);
          const penRight = Math.abs(w.maxX - rx);
          const penSouth = Math.abs(rz - w.minZ);
          const penNorth = Math.abs(w.maxZ - rz);
          const minPen = Math.min(penLeft, penRight, penSouth, penNorth);
          if (minPen === penLeft) rx = w.minX - actorRadius;
          else if (minPen === penRight) rx = w.maxX + actorRadius;
          else if (minPen === penSouth) rz = w.minZ - actorRadius;
          else rz = w.maxZ + actorRadius;
        }
      }
    }
  }

  // Push out of solid props
  for (const prop of world.props) {
    if (!prop.blocksMovement) continue;
    const minDist = actorRadius + prop.radius;
    const dx = rx - prop.x;
    const dz = rz - prop.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist && distSq > 0.00001) {
      const dist = Math.sqrt(distSq);
      const push = minDist - dist;
      rx += (dx / dist) * push;
      rz += (dz / dist) * push;
    }
  }

  // Push out of player-built world delta structures
  for (const s of placedStructures) {
    const minDist = actorRadius + s.radius;
    const dx = rx - s.x;
    const dz = rz - s.z;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist && distSq > 0.00001) {
      const dist = Math.sqrt(distSq);
      const push = minDist - dist;
      rx += (dx / dist) * push;
      rz += (dz / dist) * push;
    }
  }

  return { x: rx, z: rz };
}
