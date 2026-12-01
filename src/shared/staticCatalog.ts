export type ItemId =
  | 'food'
  | 'water'
  | 'petrol'
  | 'medkit'
  | 'bandage'
  | 'wood'
  | 'brick'
  | 'concrete'
  | 'scrap_iron'
  | 'cloth'
  | 'seeds'
  | 'ammo_9mm'
  | 'ammo_shell'
  | 'turret_blueprint'
  | 'backpack_20';

export type WeaponId = 'crowbar' | 'machete' | 'pistol_9mm' | 'shotgun' | 'rifle';

export type StructureKind = 'wood_barricade' | 'concrete_wall' | 'auto_turret';

export interface ItemDefinition {
  id: ItemId;
  nameAr: string;
  nameEn: string;
  category: 'consumable' | 'material' | 'ammo' | 'blueprint' | 'gear' | 'barter';
  maxStack: number;
  healHp?: number;
  restoreHunger?: number;
  restoreThirst?: number;
  colorHex: string;
}

export interface WeaponDefinition {
  id: WeaponId;
  nameAr: string;
  nameEn: string;
  roleAr: string;
  roleEn: string;
  damage: number;
  range: number; // meters
  cooldownMs: number;
  noiseRadius: number; // meters — alerts zombies
  ammoItem?: 'ammo_9mm' | 'ammo_shell';
  isMelee: boolean;
  knockback: number;
}

export interface CraftingRecipe {
  id: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  ingredients: Array<{ itemId: ItemId; count: number }>;
  resultType: 'item' | 'upgrade_backpack' | 'structure';
  resultItemId?: ItemId;
  resultCount?: number;
  structureKind?: StructureKind;
  requiredBlueprint?: ItemId;
}

export const STATIC_CATALOG_VERSION = '1.0.0';
export const REGION_PACK_ID = 'cairo-giza-sector-01';

/**
 * Static item catalog cached locally on the player device (IndexedDB + Cache Storage).
 * Never transmitted per-tick over gameplay WebSockets.
 */
export const ITEM_DEFINITIONS: Record<ItemId, ItemDefinition> = {
  food: {
    id: 'food',
    nameAr: 'معلبات غذائية',
    nameEn: 'Canned Food',
    category: 'consumable',
    maxStack: 10,
    restoreHunger: 35,
    colorHex: '#C27834',
  },
  water: {
    id: 'water',
    nameAr: 'مياه معبأة',
    nameEn: 'Bottled Water',
    category: 'consumable',
    maxStack: 10,
    restoreThirst: 40,
    colorHex: '#2B7A9B',
  },
  petrol: {
    id: 'petrol',
    nameAr: 'جركن بترول',
    nameEn: 'Petrol Jerrycan',
    category: 'barter',
    maxStack: 5,
    colorHex: '#B83B2A',
  },
  medkit: {
    id: 'medkit',
    nameAr: 'حقيبة إسعاف',
    nameEn: 'First-Aid Kit',
    category: 'consumable',
    maxStack: 5,
    healHp: 45,
    colorHex: '#2E7D57',
  },
  bandage: {
    id: 'bandage',
    nameAr: 'ضمادة طبية',
    nameEn: 'Field Bandage',
    category: 'consumable',
    maxStack: 10,
    healHp: 22,
    colorHex: '#D8CFC2',
  },
  wood: {
    id: 'wood',
    nameAr: 'ألواح خشب',
    nameEn: 'Timber Planks',
    category: 'material',
    maxStack: 20,
    colorHex: '#8C6239',
  },
  brick: {
    id: 'brick',
    nameAr: 'طوب بناء',
    nameEn: 'Clay Bricks',
    category: 'material',
    maxStack: 20,
    colorHex: '#A6543E',
  },
  concrete: {
    id: 'concrete',
    nameAr: 'خرسانة مسلحة',
    nameEn: 'Concrete Mix',
    category: 'material',
    maxStack: 20,
    colorHex: '#7A7D82',
  },
  scrap_iron: {
    id: 'scrap_iron',
    nameAr: 'خردة حديد',
    nameEn: 'Scrap Iron',
    category: 'material',
    maxStack: 20,
    colorHex: '#59636E',
  },
  cloth: {
    id: 'cloth',
    nameAr: 'قماش نسيجي',
    nameEn: 'Cloth Scraps',
    category: 'material',
    maxStack: 20,
    colorHex: '#B6A896',
  },
  seeds: {
    id: 'seeds',
    nameAr: 'بذور قمح',
    nameEn: 'Wheat Seeds',
    category: 'material',
    maxStack: 20,
    colorHex: '#A39747',
  },
  ammo_9mm: {
    id: 'ammo_9mm',
    nameAr: 'ذخيرة 9مم',
    nameEn: '9mm Rounds',
    category: 'ammo',
    maxStack: 60,
    colorHex: '#C49A3D',
  },
  ammo_shell: {
    id: 'ammo_shell',
    nameAr: 'طلقات خرطوش',
    nameEn: '12G Shells',
    category: 'ammo',
    maxStack: 30,
    colorHex: '#A63A3A',
  },
  turret_blueprint: {
    id: 'turret_blueprint',
    nameAr: 'مخطط برج آلي',
    nameEn: 'Turret Blueprint',
    category: 'blueprint',
    maxStack: 1,
    colorHex: '#35608C',
  },
  backpack_20: {
    id: 'backpack_20',
    nameAr: 'حقيبة 20 خانة',
    nameEn: '20-Slot Pack',
    category: 'gear',
    maxStack: 1,
    colorHex: '#5A634C',
  },
};

export const WEAPON_DEFINITIONS: Record<WeaponId, WeaponDefinition> = {
  crowbar: {
    id: 'crowbar',
    nameAr: 'عتلة حديدية',
    nameEn: 'Iron Crowbar',
    roleAr: 'قتال قريب صامت',
    roleEn: 'Quiet Melee',
    damage: 24,
    range: 3.0,
    cooldownMs: 460,
    noiseRadius: 6,
    isMelee: true,
    knockback: 1.2,
  },
  machete: {
    id: 'machete',
    nameAr: 'ساطور ميداني',
    nameEn: 'Field Machete',
    roleAr: 'قتال قريب سريع',
    roleEn: 'Fast Melee',
    damage: 32,
    range: 3.1,
    cooldownMs: 380,
    noiseRadius: 7,
    isMelee: true,
    knockback: 0.9,
  },
  pistol_9mm: {
    id: 'pistol_9mm',
    nameAr: 'مسدس 9مم',
    nameEn: '9mm Pistol',
    roleAr: 'مدى متوسط متوازن',
    roleEn: 'Mid-Range Sidearm',
    damage: 36,
    range: 18,
    cooldownMs: 360,
    noiseRadius: 24,
    ammoItem: 'ammo_9mm',
    isMelee: false,
    knockback: 0.8,
  },
  shotgun: {
    id: 'shotgun',
    nameAr: 'بندقية خرطوش',
    nameEn: 'Pump Shotgun',
    roleAr: 'ضرر قريب كثيف',
    roleEn: 'Heavy Close Burst',
    damage: 66,
    range: 11,
    cooldownMs: 820,
    noiseRadius: 32,
    ammoItem: 'ammo_shell',
    isMelee: false,
    knockback: 2.2,
  },
  rifle: {
    id: 'rifle',
    nameAr: 'بندقية تكتيكية',
    nameEn: 'Tactical Rifle',
    roleAr: 'مدى بعيد دقيق',
    roleEn: 'Long-Range Precision',
    damage: 48,
    range: 24,
    cooldownMs: 440,
    noiseRadius: 34,
    ammoItem: 'ammo_9mm',
    isMelee: false,
    knockback: 1.1,
  },
};

export const CRAFTING_RECIPES: CraftingRecipe[] = [
  {
    id: 'craft-bandage',
    nameAr: 'صناعة ضمادة طبية',
    nameEn: 'Craft Field Bandage',
    descriptionAr: 'تستعيد 22 نقطة صحة من قماش مستكشف.',
    descriptionEn: 'Restores 22 HP from scavenged cloth.',
    ingredients: [{ itemId: 'cloth', count: 2 }],
    resultType: 'item',
    resultItemId: 'bandage',
    resultCount: 1,
  },
  {
    id: 'craft-backpack-20',
    nameAr: 'ترقية الحقيبة (20 خانة)',
    nameEn: 'Upgrade Backpack (20 Slots)',
    descriptionAr: 'توسيع المخزون من 10 خانات إلى 20 خانة (مثل Conquer).',
    descriptionEn: 'Expands slot-based inventory from 10 to 20 slots.',
    ingredients: [
      { itemId: 'cloth', count: 3 },
      { itemId: 'scrap_iron', count: 2 },
    ],
    resultType: 'upgrade_backpack',
  },
  {
    id: 'build-wood-barricade',
    nameAr: 'بناء متراس خشبي',
    nameEn: 'Build Wooden Barricade',
    descriptionAr: 'يُبنى في العالم ويُحفظ كـ World Delta لكل اللاعبين.',
    descriptionEn: 'Placed in world and persisted as an authoritative World Delta.',
    ingredients: [{ itemId: 'wood', count: 3 }],
    resultType: 'structure',
    structureKind: 'wood_barricade',
  },
  {
    id: 'build-concrete-wall',
    nameAr: 'بناء جدار خرساني',
    nameEn: 'Build Concrete Wall',
    descriptionAr: 'دفاع عالي المتانة حول المنازل المؤمنة.',
    descriptionEn: 'High-durability defensive barrier around secured properties.',
    ingredients: [
      { itemId: 'concrete', count: 3 },
      { itemId: 'scrap_iron', count: 2 },
    ],
    resultType: 'structure',
    structureKind: 'concrete_wall',
  },
  {
    id: 'build-auto-turret',
    nameAr: 'تركيب برج دفاع آلي',
    nameEn: 'Deploy Auto-Turret',
    descriptionAr: 'يتطلب مخطط برج آلي + خردة حديد + جركن بترول للطاقة.',
    descriptionEn: 'Requires Turret Blueprint + Scrap Iron + Petrol for power.',
    ingredients: [
      { itemId: 'scrap_iron', count: 4 },
      { itemId: 'petrol', count: 1 },
    ],
    requiredBlueprint: 'turret_blueprint',
    resultType: 'structure',
    structureKind: 'auto_turret',
  },
];

export interface StaticRegionManifest {
  regionPackId: string;
  catalogVersion: string;
  worldSeed: string;
  generatorVersion: string;
  itemCount: number;
  weaponCount: number;
  recipeCount: number;
  payloadHash: string;
}

export function computeDeterministicHash(input: string): string {
  // FNV-1a 32-bit hex digest (fast, synchronous, identical in Node and Browser)
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildStaticManifest(worldSeed: string, generatorVersion: string): StaticRegionManifest {
  const canonical = JSON.stringify({
    regionPackId: REGION_PACK_ID,
    catalogVersion: STATIC_CATALOG_VERSION,
    worldSeed,
    generatorVersion,
    items: Object.keys(ITEM_DEFINITIONS),
    weapons: Object.keys(WEAPON_DEFINITIONS),
    recipes: CRAFTING_RECIPES.map((r) => r.id),
  });
  return {
    regionPackId: REGION_PACK_ID,
    catalogVersion: STATIC_CATALOG_VERSION,
    worldSeed,
    generatorVersion,
    itemCount: Object.keys(ITEM_DEFINITIONS).length,
    weaponCount: Object.keys(WEAPON_DEFINITIONS).length,
    recipeCount: CRAFTING_RECIPES.length,
    payloadHash: computeDeterministicHash(canonical),
  };
}
