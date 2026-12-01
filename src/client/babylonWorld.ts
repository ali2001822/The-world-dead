import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  Engine,
  HemisphericLight,
  Matrix,
  Mesh,
  MeshBuilder,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  TransformNode,
  Vector3,
  Viewport,
} from '@babylonjs/core';
import { ITEM_DEFINITIONS, type ItemId, type WeaponId } from '../shared/staticCatalog';
import {
  isPointInsideBuilding,
  resolveWorldCollision,
  type DeterministicWorld,
  type GeneratedBuilding,
  type ZombieTier,
} from '../shared/worldGenerator';
import {
  codeToZombieTier,
  type BinaryEntitySnapshot,
  type EntityMetaEntry,
  type PlacedStructureDelta,
  type WorldDeltasState,
} from '../shared/protocol';

export interface ProjectedLabel {
  id: string;
  kind: 'player' | 'zombie' | 'building' | 'vehicle';
  x: number;
  y: number;
  label: string;
  sublabel?: string;
  hp?: number;
  maxHp?: number;
  tier?: ZombieTier;
  isSelf?: boolean;
  secured?: boolean;
}

export interface BabylonWorldCallbacks {
  onTapGround: (x: number, z: number) => void;
  onTapZombie: (numericId: number) => void;
  onTapResource: (nodeId: string) => void;
  onTapVehicle: (vehicleId: string) => void;
  onLocalStepSound: () => void;
}

interface ActorRig {
  root: TransformNode;
  body: Mesh;
  leftLeg?: Mesh;
  rightLeg?: Mesh;
  leftArm?: Mesh;
  rightArm?: Mesh;
  weaponMesh?: Mesh;
  backpackMesh?: Mesh;
  telegraphRing?: Mesh;
  kind: 0 | 1 | 2;
  tierCode: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  curX: number;
  curZ: number;
  curYaw: number;
  hp: number;
  maxHp: number;
  animState: number;
  flags: number;
  walkPhase: number;
  lastSeenMs: number;
}

interface BuildingVisual {
  data: GeneratedBuilding;
  roofNode: TransformNode;
  securedBanner: Mesh;
}

interface PooledSpark {
  mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  active: boolean;
}

function detectSoftwareWebGL(canvas: HTMLCanvasElement): boolean {
  try {
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return navigator.webdriver === true;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|Software|Basic Render|Mesa OffScreen/i.test(renderer) || navigator.webdriver === true;
  } catch {
    return true;
  }
}

function createProceduralSandTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('sandTex', 256, scene, false);
  const ctx = tex.getContext();
  ctx.fillStyle = '#B8A487';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = (i * 73) % 256;
    const y = (i * 139) % 256;
    const w = 2 + (i % 5);
    ctx.fillStyle = i % 3 === 0 ? '#A89275' : i % 3 === 1 ? '#C6B398' : '#9C886C';
    ctx.fillRect(x, y, w, 2);
  }
  tex.uScale = 26;
  tex.vScale = 26;
  tex.update();
  return tex;
}

function createProceduralAsphaltTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('asphaltTex', 256, scene, false);
  const ctx = tex.getContext();
  ctx.fillStyle = '#3C3E42';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 650; i++) {
    const x = (i * 97) % 256;
    const y = (i * 53) % 256;
    ctx.fillStyle = i % 2 === 0 ? '#323438' : '#4A4D52';
    ctx.fillRect(x, y, 3, 3);
  }
  // Faded weathered lane stripe
  ctx.fillStyle = '#C9A84C';
  ctx.fillRect(123, 24, 10, 80);
  ctx.fillRect(123, 148, 10, 80);
  tex.uScale = 1;
  tex.vScale = 14;
  tex.update();
  return tex;
}

function createProceduralPlasterTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('plasterTex', 128, scene, false);
  const ctx = tex.getContext();
  ctx.fillStyle = '#D8CFC2';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(70,60,48,0.14)';
  ctx.lineWidth = 1;
  for (let y = 0; y < 128; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
  }
  for (let i = 0; i < 180; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(90,75,55,0.12)' : 'rgba(255,250,240,0.12)';
    ctx.fillRect((i * 41) % 128, (i * 67) % 128, 4, 3);
  }
  tex.uScale = 3;
  tex.vScale = 2;
  tex.update();
  return tex;
}

export class BabylonWorldController {
  public readonly isSoftwareGl: boolean;
  public fps = 60;

  private readonly canvas: HTMLCanvasElement;
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: ArcRotateCamera;
  private readonly shadowGen: ShadowGenerator | null;
  private readonly world: DeterministicWorld;
  private readonly callbacks: BabylonWorldCallbacks;

  private readonly buildingsMap = new Map<string, BuildingVisual>();
  private readonly resourceMeshes = new Map<string, TransformNode>();
  private readonly structureMeshes = new Map<string, TransformNode>();
  private readonly actors = new Map<number, ActorRig>();
  private readonly entityMetas = new Map<number, EntityMetaEntry>();
  private readonly sparks: PooledSpark[] = [];

  private readonly waypointMesh: Mesh;
  private readonly targetRingMesh: Mesh;
  private readonly contactShadowMat: StandardMaterial;
  private readonly flashMat: StandardMaterial;

  private mode: 'title' | 'playing' | 'paused' | 'gameover' = 'title';
  private selfNumericId: number | null = null;
  private selfPredictedX = 0;
  private selfPredictedZ = 0;
  private selfPredictedYaw = 0;
  private selfInVehicle = false;
  private selfWeapon: WeaponId = 'crowbar';
  private selfMaxSlots = 10;
  private selectedZombieNumericId: number | null = null;
  private placedColliders: Array<{ x: number; z: number; radius: number }> = [];

  private camTarget = new Vector3(0, 0.8, 0);
  private titleOrbitAngle = -Math.PI * 0.72;
  private cameraShake = 0;
  private disposed = false;
  private softwareTimer: number | null = null;
  private lastFrameTime = performance.now();
  private stepDistAccum = 0;
  private pointerDownPos: { x: number; y: number } | null = null;
  private activePinchDist: number | null = null;

  constructor(canvas: HTMLCanvasElement, world: DeterministicWorld, callbacks: BabylonWorldCallbacks) {
    this.canvas = canvas;
    this.world = world;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL(canvas);

    this.engine = new Engine(canvas, !this.isSoftwareGl, {
      preserveDrawingBuffer: false,
      stencil: false,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false,
    });
    this.engine.setHardwareScalingLevel(this.isSoftwareGl ? 1.25 : 1 / Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new Scene(this.engine);
    // Warm sunlit Cairo atmospheric sky/dust horizon continuity
    this.scene.clearColor = new Color4(0.76, 0.7, 0.6, 1);
    this.scene.fogMode = Scene.FOGMODE_EXP2;
    this.scene.fogColor = new Color3(0.76, 0.7, 0.6);
    this.scene.fogDensity = 0.0085;

    // Tilted Fixed-Angle Isometric Camera (Dead Zone Revive / Last Day on Earth feel)
    this.camera = new ArcRotateCamera('isoCam', -Math.PI * 0.75, 0.86, 29, this.camTarget.clone(), this.scene);
    this.camera.minZ = 0.5;
    this.camera.maxZ = 240;
    this.camera.lowerRadiusLimit = 16;
    this.camera.upperRadiusLimit = 44;
    this.camera.fov = 0.72;

    // Warm desert key sun + cool sky/ground hemisphere fill
    const hemi = new HemisphericLight('hemiFill', new Vector3(0.15, 1, 0.25), this.scene);
    hemi.intensity = 0.78;
    hemi.diffuse = new Color3(0.92, 0.94, 0.98);
    hemi.groundColor = new Color3(0.45, 0.39, 0.31);

    const sun = new DirectionalLight('cairoSun', new Vector3(-0.55, -0.88, -0.45), this.scene);
    sun.position = new Vector3(45, 68, 38);
    sun.intensity = 1.15;
    sun.diffuse = new Color3(1.0, 0.92, 0.78);
    sun.specular = new Color3(0.45, 0.4, 0.32);

    if (!this.isSoftwareGl) {
      this.shadowGen = new ShadowGenerator(1024, sun);
      this.shadowGen.useBlurExponentialShadowMap = true;
      this.shadowGen.blurKernel = 12;
      this.shadowGen.bias = 0.0005;
    } else {
      this.shadowGen = null;
    }

    this.contactShadowMat = new StandardMaterial('contactShadowMat', this.scene);
    this.contactShadowMat.diffuseColor = new Color3(0.06, 0.05, 0.04);
    this.contactShadowMat.alpha = 0.42;
    this.contactShadowMat.specularColor = Color3.Black();

    this.flashMat = new StandardMaterial('flashMat', this.scene);
    this.flashMat.emissiveColor = new Color3(1, 0.88, 0.72);
    this.flashMat.diffuseColor = new Color3(1, 0.95, 0.85);

    this.waypointMesh = this.createGroundRing('waypointRing', 0.9, new Color3(0.18, 0.75, 0.46));
    this.waypointMesh.setEnabled(false);

    this.targetRingMesh = this.createGroundRing('targetRing', 1.15, new Color3(0.86, 0.22, 0.18));
    this.targetRingMesh.setEnabled(false);

    this.buildStaticEnvironment();
    this.initParticlePool();
    this.bindInputHandlers();
    this.startLoop();
  }

  private createGroundRing(name: string, diameter: number, color: Color3): Mesh {
    const ring = MeshBuilder.CreateTorus(name, { diameter, thickness: 0.12, tessellation: 24 }, this.scene);
    ring.position.y = 0.08;
    const mat = new StandardMaterial(`${name}Mat`, this.scene);
    mat.emissiveColor = color;
    mat.diffuseColor = color;
    mat.specularColor = Color3.Black();
    ring.material = mat;
    ring.isPickable = false;
    return ring;
  }

  private buildStaticEnvironment(): void {
    // Extended wasteland terrain (340m x 340m so horizon never exposes a floating void!)
    const ground = MeshBuilder.CreateGround('cairoGround', { width: 340, height: 340, subdivisions: 2 }, this.scene);
    const groundMat = new StandardMaterial('groundMat', this.scene);
    groundMat.diffuseTexture = createProceduralSandTexture(this.scene);
    groundMat.specularColor = new Color3(0.05, 0.05, 0.05);
    ground.material = groundMat;
    ground.receiveShadows = true;
    ground.metadata = { pickKind: 'ground' };

    // Paved Asphalt Crossroads (offset y=0.03 to eliminate Z-fighting)
    const roadMat = new StandardMaterial('roadMat', this.scene);
    roadMat.diffuseTexture = createProceduralAsphaltTexture(this.scene);
    roadMat.specularColor = new Color3(0.08, 0.08, 0.08);

    const ewRoad = MeshBuilder.CreateBox('ewRoad', { width: 152, height: 0.06, depth: 11.4 }, this.scene);
    ewRoad.position.set(0, 0.03, 0);
    ewRoad.material = roadMat;
    ewRoad.receiveShadows = true;
    ewRoad.metadata = { pickKind: 'ground' };

    const nsRoad = MeshBuilder.CreateBox('nsRoad', { width: 11.4, height: 0.06, depth: 152 }, this.scene);
    nsRoad.position.set(0, 0.025, 0);
    nsRoad.material = roadMat;
    nsRoad.receiveShadows = true;
    nsRoad.metadata = { pickKind: 'ground' };

    // Crisp weathered road centerlines & Cairo crosswalk markings (offset y=0.068 to avoid Z-fighting)
    const yellowPaintMat = new StandardMaterial('yellowPaintMat', this.scene);
    yellowPaintMat.diffuseColor = Color3.FromHexString('#C9A44C');
    yellowPaintMat.specularColor = Color3.Black();
    const whitePaintMat = new StandardMaterial('whitePaintMat', this.scene);
    whitePaintMat.diffuseColor = Color3.FromHexString('#D6D2C9');
    whitePaintMat.specularColor = Color3.Black();

    for (let pos = -58; pos <= 58; pos += 8) {
      if (Math.abs(pos) < 10) continue;
      const dashEW = MeshBuilder.CreateBox(`dashEW-${pos}`, { width: 3.4, height: 0.02, depth: 0.24 }, this.scene);
      dashEW.position.set(pos, 0.068, 0);
      dashEW.material = yellowPaintMat;
      dashEW.isPickable = false;

      const dashNS = MeshBuilder.CreateBox(`dashNS-${pos}`, { width: 0.24, height: 0.02, depth: 3.4 }, this.scene);
      dashNS.position.set(0, 0.068, pos);
      dashNS.material = yellowPaintMat;
      dashNS.isPickable = false;
    }

    // Pedestrian crosswalk stripes around central intersection
    for (let s = -4; s <= 4; s += 2) {
      const cwN = MeshBuilder.CreateBox(`cwN-${s}`, { width: 0.65, height: 0.02, depth: 2.2 }, this.scene);
      cwN.position.set(s, 0.068, 7.6);
      cwN.material = whitePaintMat;
      cwN.isPickable = false;

      const cwS = MeshBuilder.CreateBox(`cwS-${s}`, { width: 0.65, height: 0.02, depth: 2.2 }, this.scene);
      cwS.position.set(s, 0.068, -7.6);
      cwS.material = whitePaintMat;
      cwS.isPickable = false;
    }

    // Concrete Sidewalk Curbs around central avenues
    const curbMat = new StandardMaterial('curbMat', this.scene);
    curbMat.diffuseColor = Color3.FromHexString('#9E9587');
    curbMat.specularColor = Color3.Black();

    const curbCoords: Array<[number, number, number, number]> = [
      [-40, 6.4, 67, 1.3],
      [40, 6.4, 67, 1.3],
      [-40, -6.4, 67, 1.3],
      [40, -6.4, 67, 1.3],
      [-6.4, 40, 1.3, 67],
      [6.4, 40, 1.3, 67],
      [-6.4, -40, 1.3, 67],
      [6.4, -40, 1.3, 67],
    ];
    curbCoords.forEach(([x, z, w, d], i) => {
      const curb = MeshBuilder.CreateBox(`curb-${i}`, { width: w, height: 0.14, depth: d }, this.scene);
      curb.position.set(x, 0.07, z);
      curb.material = curbMat;
      curb.receiveShadows = true;
      curb.metadata = { pickKind: 'ground' };
    });

    // Shared Cairo limestone plaster texture for buildings
    const plasterTex = createProceduralPlasterTexture(this.scene);

    // Build all 10 deterministic Cairo/Giza buildings with roof cutaway support
    for (const b of this.world.buildings) {
      this.buildBuildingVisual(b, plasterTex);
    }

    // Build all 24 tap-to-loot resource nodes
    for (const node of this.world.resourceNodes) {
      this.buildResourceNodeMesh(node.id, node.itemId, node.x, node.z);
    }

    // Build urban props (palms, street lamps, wrecked cars, concrete perimeter barriers)
    this.buildUrbanProps();
  }

  private buildBuildingVisual(b: GeneratedBuilding, plasterTex: DynamicTexture): void {
    const root = new TransformNode(`bld-${b.id}`, this.scene);

    // Interior tiled floor slab
    const floor = MeshBuilder.CreateBox(
      `floor-${b.id}`,
      { width: b.width - 0.3, height: 0.1, depth: b.depth - 0.3 },
      this.scene
    );
    floor.position.set(b.cx, 0.05, b.cz);
    const floorMat = new StandardMaterial(`floorMat-${b.id}`, this.scene);
    floorMat.diffuseColor = Color3.FromHexString('#CFC7BA');
    floorMat.specularColor = new Color3(0.06, 0.06, 0.06);
    floor.material = floorMat;
    floor.receiveShadows = true;
    floor.metadata = { pickKind: 'ground' };
    floor.parent = root;

    // Wall material
    const wallMat = new StandardMaterial(`wallMat-${b.id}`, this.scene);
    wallMat.diffuseTexture = plasterTex;
    wallMat.diffuseColor = Color3.FromHexString(b.wallColorHex);
    wallMat.specularColor = new Color3(0.05, 0.05, 0.05);

    // Exact collision-matched perimeter wall segments (leaves open doorway!)
    b.walls.forEach((w, idx) => {
      const segW = Math.max(0.2, w.maxX - w.minX);
      const segD = Math.max(0.2, w.maxZ - w.minZ);
      const wallMesh = MeshBuilder.CreateBox(
        `wall-${b.id}-${idx}`,
        { width: segW, height: w.height, depth: segD },
        this.scene
      );
      wallMesh.position.set((w.minX + w.maxX) / 2, w.height / 2, (w.minZ + w.maxZ) / 2);
      wallMesh.material = wallMat;
      wallMesh.receiveShadows = true;
      wallMesh.isPickable = false;
      wallMesh.parent = root;
      this.shadowGen?.addShadowCaster(wallMesh);
    });

    // Architectural trim & fascia sign band
    const trimMat = new StandardMaterial(`trimMat-${b.id}`, this.scene);
    trimMat.diffuseColor = Color3.FromHexString(b.trimColorHex);
    trimMat.specularColor = new Color3(0.1, 0.1, 0.1);

    const fascia = MeshBuilder.CreateBox(
      `fascia-${b.id}`,
      { width: b.width + 0.25, height: 0.45, depth: b.depth + 0.25 },
      this.scene
    );
    fascia.position.set(b.cx, b.height - 0.15, b.cz);
    fascia.material = trimMat;
    fascia.isPickable = false;
    fascia.parent = root;

    // Recessed dark window shutters on front/side facades for semi-realistic detail
    const winMat = new StandardMaterial(`winMat-${b.id}`, this.scene);
    winMat.diffuseColor = new Color3(0.14, 0.17, 0.2);
    winMat.specularColor = new Color3(0.25, 0.28, 0.32);

    const winY = Math.min(2.4, b.height * 0.56);
    const winOffsets = [-b.width * 0.28, b.width * 0.28];
    winOffsets.forEach((ox, idx) => {
      const win = MeshBuilder.CreateBox(`win-${b.id}-${idx}`, { width: 1.5, height: 1.25, depth: b.depth + 0.12 }, this.scene);
      win.position.set(b.cx + ox, winY, b.cz);
      win.material = winMat;
      win.isPickable = false;
      win.parent = root;
    });

    // Cutaway Roof Assembly (hides smoothly when local player steps inside!)
    const roofNode = new TransformNode(`roofNode-${b.id}`, this.scene);
    const roofMat = new StandardMaterial(`roofMat-${b.id}`, this.scene);
    roofMat.diffuseColor = Color3.FromHexString(b.roofColorHex);
    roofMat.specularColor = new Color3(0.04, 0.04, 0.04);

    const roofSlab = MeshBuilder.CreateBox(
      `roof-${b.id}`,
      { width: b.width + 0.4, height: 0.35, depth: b.depth + 0.4 },
      this.scene
    );
    roofSlab.position.set(b.cx, b.height + 0.15, b.cz);
    roofSlab.material = roofMat;
    roofSlab.isPickable = false;
    roofSlab.parent = roofNode;
    this.shadowGen?.addShadowCaster(roofSlab);

    // Rooftop Egyptian water tank / AC unit detail (adds silhouette variety)
    const tank = MeshBuilder.CreateCylinder(
      `tank-${b.id}`,
      { diameter: 1.35, height: 1.55, tessellation: 12 },
      this.scene
    );
    tank.position.set(b.cx + b.width * 0.24, b.height + 1.05, b.cz - b.depth * 0.2);
    const tankMat = new StandardMaterial(`tankMat-${b.id}`, this.scene);
    tankMat.diffuseColor = Color3.FromHexString('#5A6772');
    tank.material = tankMat;
    tank.isPickable = false;
    tank.parent = roofNode;

    // Secured Safe-House beacon flag (visible once player clears & secures building)
    const securedBanner = MeshBuilder.CreateBox(`sec-${b.id}`, { width: 1.4, height: 0.9, depth: 0.14 }, this.scene);
    securedBanner.position.set(b.cx - b.width * 0.35, b.height + 1.4, b.cz + b.depth * 0.35);
    const secMat = new StandardMaterial(`secMat-${b.id}`, this.scene);
    secMat.diffuseColor = Color3.FromHexString('#1E824C');
    secMat.emissiveColor = Color3.FromHexString('#145A32');
    securedBanner.material = secMat;
    securedBanner.isPickable = false;
    securedBanner.setEnabled(false);

    this.buildingsMap.set(b.id, { data: b, roofNode, securedBanner });
  }

  private buildResourceNodeMesh(nodeId: string, itemId: ItemId, x: number, z: number): void {
    const def = ITEM_DEFINITIONS[itemId];
    const root = new TransformNode(`resNode-${nodeId}`, this.scene);
    root.position.set(x, 0, z);

    const mat = new StandardMaterial(`resMat-${nodeId}`, this.scene);
    mat.diffuseColor = Color3.FromHexString(def.colorHex);
    mat.specularColor = new Color3(0.18, 0.18, 0.18);

    // Distinct silhouette by resource category (Jerrycan, Medkit, Supply Crate, Blueprint)
    let mainMesh: Mesh;
    if (itemId === 'petrol') {
      mainMesh = MeshBuilder.CreateBox(`resMain-${nodeId}`, { width: 0.62, height: 0.85, depth: 0.36 }, this.scene);
      mainMesh.position.y = 0.44;
      const cap = MeshBuilder.CreateCylinder(`resCap-${nodeId}`, { diameter: 0.16, height: 0.18, tessellation: 8 }, this.scene);
      cap.position.set(0.14, 0.92, 0);
      cap.parent = root;
      cap.material = mat;
      cap.metadata = { pickKind: 'resource', nodeId };
    } else if (itemId === 'medkit' || itemId === 'bandage') {
      mainMesh = MeshBuilder.CreateBox(`resMain-${nodeId}`, { width: 0.8, height: 0.44, depth: 0.56 }, this.scene);
      mainMesh.position.y = 0.24;
      const crossMat = new StandardMaterial(`crossMat-${nodeId}`, this.scene);
      crossMat.diffuseColor = Color3.White();
      const cross1 = MeshBuilder.CreateBox(`resC1-${nodeId}`, { width: 0.34, height: 0.06, depth: 0.12 }, this.scene);
      cross1.position.y = 0.47;
      cross1.material = crossMat;
      cross1.parent = root;
      cross1.isPickable = false;
    } else if (itemId === 'turret_blueprint') {
      mainMesh = MeshBuilder.CreateCylinder(`resMain-${nodeId}`, { diameter: 0.35, height: 0.95, tessellation: 10 }, this.scene);
      mainMesh.rotation.z = Math.PI / 2;
      mainMesh.position.y = 0.25;
    } else {
      mainMesh = MeshBuilder.CreateBox(`resMain-${nodeId}`, { width: 0.86, height: 0.62, depth: 0.86 }, this.scene);
      mainMesh.position.y = 0.32;
    }
    mainMesh.material = mat;
    mainMesh.parent = root;
    mainMesh.metadata = { pickKind: 'resource', nodeId };

    // Subtle ground highlight halo so player spots tappable crates cleanly
    const halo = MeshBuilder.CreateDisc(`resHalo-${nodeId}`, { radius: 0.72, tessellation: 16 }, this.scene);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.09;
    const haloMat = new StandardMaterial(`resHaloMat-${nodeId}`, this.scene);
    haloMat.diffuseColor = Color3.FromHexString(def.colorHex);
    haloMat.emissiveColor = Color3.FromHexString(def.colorHex).scale(0.45);
    haloMat.alpha = 0.45;
    halo.material = haloMat;
    halo.parent = root;
    halo.metadata = { pickKind: 'resource', nodeId };

    this.resourceMeshes.set(nodeId, root);
  }

  private buildUrbanProps(): void {
    const trunkMat = new StandardMaterial('palmTrunkMat', this.scene);
    trunkMat.diffuseColor = Color3.FromHexString('#7A5C43');
    const frondMat = new StandardMaterial('palmFrondMat', this.scene);
    frondMat.diffuseColor = Color3.FromHexString('#4C6B3C');
    const metalMat = new StandardMaterial('poleMat', this.scene);
    metalMat.diffuseColor = Color3.FromHexString('#52575E');
    const wreckMat = new StandardMaterial('wreckMat', this.scene);
    wreckMat.diffuseColor = Color3.FromHexString('#6E493A');
    const barrierMat = new StandardMaterial('barrierMat', this.scene);
    barrierMat.diffuseColor = Color3.FromHexString('#8C8B84');

    for (const prop of this.world.props) {
      const root = new TransformNode(prop.id, this.scene);
      root.position.set(prop.x, 0, prop.z);
      root.rotation.y = prop.yaw;
      root.scaling.setAll(prop.scale);

      if (prop.kind === 'palm') {
        const trunk = MeshBuilder.CreateCylinder(`${prop.id}-t`, { diameterBottom: 0.55, diameterTop: 0.32, height: 5.4, tessellation: 8 }, this.scene);
        trunk.position.y = 2.7;
        trunk.material = trunkMat;
        trunk.isPickable = false;
        trunk.parent = root;
        for (let f = 0; f < 5; f++) {
          const frond = MeshBuilder.CreateBox(`${prop.id}-f${f}`, { width: 0.5, height: 0.14, depth: 2.4 }, this.scene);
          const ang = (Math.PI * 2 * f) / 5;
          frond.position.set(Math.sin(ang) * 1.1, 5.4, Math.cos(ang) * 1.1);
          frond.rotation.y = ang;
          frond.rotation.x = 0.32;
          frond.material = frondMat;
          frond.isPickable = false;
          frond.parent = root;
        }
        this.shadowGen?.addShadowCaster(trunk);
      } else if (prop.kind === 'lamp') {
        const pole = MeshBuilder.CreateCylinder(`${prop.id}-p`, { diameter: 0.18, height: 5.2, tessellation: 8 }, this.scene);
        pole.position.y = 2.6;
        pole.material = metalMat;
        pole.isPickable = false;
        pole.parent = root;
        const arm = MeshBuilder.CreateBox(`${prop.id}-a`, { width: 1.2, height: 0.12, depth: 0.16 }, this.scene);
        arm.position.set(0.55, 5.1, 0);
        arm.material = metalMat;
        arm.isPickable = false;
        arm.parent = root;
      } else if (prop.kind === 'wreck_car') {
        const hull = MeshBuilder.CreateBox(`${prop.id}-h`, { width: 1.9, height: 0.72, depth: 3.9 }, this.scene);
        hull.position.y = 0.5;
        hull.material = wreckMat;
        hull.isPickable = false;
        hull.parent = root;
        const cab = MeshBuilder.CreateBox(`${prop.id}-c`, { width: 1.65, height: 0.62, depth: 1.9 }, this.scene);
        cab.position.set(0, 1.08, -0.1);
        cab.material = wreckMat;
        cab.isPickable = false;
        cab.parent = root;
        this.shadowGen?.addShadowCaster(hull);
      } else if (prop.kind === 'barrier') {
        const blk = MeshBuilder.CreateBox(`${prop.id}-b`, { width: 2.6, height: 1.05, depth: 0.75 }, this.scene);
        blk.position.y = 0.52;
        blk.material = barrierMat;
        blk.isPickable = false;
        blk.parent = root;
      }
    }
  }

  private createActorRig(snap: BinaryEntitySnapshot): ActorRig {
    const root = new TransformNode(`actor-${snap.numericId}`, this.scene);
    root.position.set(snap.x, 0, snap.z);

    // Contact shadow disc
    const shadowDisc = MeshBuilder.CreateDisc(`sh-${snap.numericId}`, { radius: snap.kind === 2 ? 1.5 : 0.72, tessellation: 14 }, this.scene);
    shadowDisc.rotation.x = Math.PI / 2;
    shadowDisc.position.y = 0.07;
    shadowDisc.material = this.contactShadowMat;
    shadowDisc.isPickable = false;
    shadowDisc.parent = root;

    if (snap.kind === 2) {
      // Composite Vehicle (Bicycle vs Cairo Sedan)
      const isSedan = snap.tierCode === 1;
      const bodyMat = new StandardMaterial(`vMat-${snap.numericId}`, this.scene);
      bodyMat.diffuseColor = Color3.FromHexString(isSedan ? '#C29A47' : '#3E7A91');
      const wheelMat = new StandardMaterial(`vWMat-${snap.numericId}`, this.scene);
      wheelMat.diffuseColor = new Color3(0.1, 0.1, 0.12);

      const meta = this.entityMetas.get(snap.numericId);
      const vehicleId = meta?.entityId ?? (isSedan ? 'veh-sedan-1' : 'veh-bike-1');

      let body: Mesh;
      if (isSedan) {
        body = MeshBuilder.CreateBox(`vBody-${snap.numericId}`, { width: 2.0, height: 0.75, depth: 4.1 }, this.scene);
        body.position.y = 0.62;
        body.material = bodyMat;
        body.parent = root;
        body.metadata = { pickKind: 'vehicle', vehicleId };

        const cabin = MeshBuilder.CreateBox(`vCab-${snap.numericId}`, { width: 1.72, height: 0.65, depth: 2.0 }, this.scene);
        cabin.position.set(0, 1.25, -0.15);
        const glassMat = new StandardMaterial(`vGMat-${snap.numericId}`, this.scene);
        glassMat.diffuseColor = new Color3(0.22, 0.3, 0.36);
        cabin.material = glassMat;
        cabin.parent = root;
        cabin.metadata = { pickKind: 'vehicle', vehicleId };

        const wheelOffsets: Array<[number, number]> = [
          [-0.95, 1.25],
          [0.95, 1.25],
          [-0.95, -1.25],
          [0.95, -1.25],
        ];
        wheelOffsets.forEach(([wx, wz], i) => {
          const w = MeshBuilder.CreateCylinder(`vWh-${snap.numericId}-${i}`, { diameter: 0.64, height: 0.28, tessellation: 10 }, this.scene);
          w.rotation.z = Math.PI / 2;
          w.position.set(wx, 0.34, wz);
          w.material = wheelMat;
          w.isPickable = false;
          w.parent = root;
        });
      } else {
        body = MeshBuilder.CreateBox(`vBody-${snap.numericId}`, { width: 0.36, height: 0.7, depth: 1.75 }, this.scene);
        body.position.y = 0.68;
        body.material = bodyMat;
        body.parent = root;
        body.metadata = { pickKind: 'vehicle', vehicleId };

        const bar = MeshBuilder.CreateBox(`vBar-${snap.numericId}`, { width: 0.86, height: 0.1, depth: 0.12 }, this.scene);
        bar.position.set(0, 1.15, 0.65);
        bar.material = wheelMat;
        bar.isPickable = false;
        bar.parent = root;

        [-0.68, 0.68].forEach((wz, i) => {
          const w = MeshBuilder.CreateCylinder(`vWh-${snap.numericId}-${i}`, { diameter: 0.68, height: 0.14, tessellation: 10 }, this.scene);
          w.rotation.z = Math.PI / 2;
          w.position.set(0, 0.36, wz);
          w.material = wheelMat;
          w.isPickable = false;
          w.parent = root;
        });
      }

      this.shadowGen?.addShadowCaster(body);
      return {
        root,
        body,
        kind: 2,
        tierCode: snap.tierCode,
        targetX: snap.x,
        targetZ: snap.z,
        targetYaw: snap.yaw,
        curX: snap.x,
        curZ: snap.z,
        curYaw: snap.yaw,
        hp: snap.hp,
        maxHp: snap.maxHp,
        animState: snap.animState,
        flags: snap.flags,
        walkPhase: 0,
        lastSeenMs: performance.now(),
      };
    }

    // Humanoid Composite Mesh (Survivor Player vs 3 Zombie Tiers)
    const isPlayer = snap.kind === 0;
    const isAlpha = !isPlayer && snap.tierCode === 2;
    const isBeta = !isPlayer && snap.tierCode === 1;
    const scale = isAlpha ? 1.42 : isBeta ? 0.96 : 1.0;

    const torsoMat = new StandardMaterial(`tMat-${snap.numericId}`, this.scene);
    const skinMat = new StandardMaterial(`sMat-${snap.numericId}`, this.scene);
    const legMat = new StandardMaterial(`lMat-${snap.numericId}`, this.scene);

    if (isPlayer) {
      const isSelf = snap.numericId === this.selfNumericId;
      torsoMat.diffuseColor = Color3.FromHexString(isSelf ? '#2B5E78' : '#4C6B49');
      skinMat.diffuseColor = Color3.FromHexString('#CFA27E');
      legMat.diffuseColor = Color3.FromHexString('#343940');
    } else if (isAlpha) {
      torsoMat.diffuseColor = Color3.FromHexString('#4D2322');
      skinMat.diffuseColor = Color3.FromHexString('#6B7A62');
      legMat.diffuseColor = Color3.FromHexString('#2E2B2A');
    } else if (isBeta) {
      torsoMat.diffuseColor = Color3.FromHexString('#8C2E2B');
      skinMat.diffuseColor = Color3.FromHexString('#839476');
      legMat.diffuseColor = Color3.FromHexString('#363332');
    } else {
      torsoMat.diffuseColor = Color3.FromHexString('#636854');
      skinMat.diffuseColor = Color3.FromHexString('#8A9B7E');
      legMat.diffuseColor = Color3.FromHexString('#3E3B35');
    }

    const body = MeshBuilder.CreateBox(`torso-${snap.numericId}`, { width: 0.64 * scale, height: 0.78 * scale, depth: 0.38 * scale }, this.scene);
    body.position.y = 1.15 * scale;
    body.material = torsoMat;
    body.parent = root;
    body.metadata = isPlayer ? { pickKind: 'player', numericId: snap.numericId } : { pickKind: 'zombie', numericId: snap.numericId };

    const head = MeshBuilder.CreateBox(`head-${snap.numericId}`, { width: 0.42 * scale, height: 0.42 * scale, depth: 0.42 * scale }, this.scene);
    head.position.y = 1.78 * scale;
    head.material = skinMat;
    head.parent = root;
    head.metadata = body.metadata;

    const leftLeg = MeshBuilder.CreateBox(`lLeg-${snap.numericId}`, { width: 0.22 * scale, height: 0.74 * scale, depth: 0.24 * scale }, this.scene);
    leftLeg.position.set(-0.16 * scale, 0.38 * scale, 0);
    leftLeg.material = legMat;
    leftLeg.isPickable = false;
    leftLeg.parent = root;

    const rightLeg = MeshBuilder.CreateBox(`rLeg-${snap.numericId}`, { width: 0.22 * scale, height: 0.74 * scale, depth: 0.24 * scale }, this.scene);
    rightLeg.position.set(0.16 * scale, 0.38 * scale, 0);
    rightLeg.material = legMat;
    rightLeg.isPickable = false;
    rightLeg.parent = root;

    const leftArm = MeshBuilder.CreateBox(`lArm-${snap.numericId}`, { width: 0.18 * scale, height: 0.66 * scale, depth: 0.2 * scale }, this.scene);
    leftArm.position.set(-0.44 * scale, 1.15 * scale, isPlayer ? 0.08 : 0.28 * scale);
    leftArm.rotation.x = isPlayer ? 0.15 : -1.2;
    leftArm.material = torsoMat;
    leftArm.isPickable = false;
    leftArm.parent = root;

    const rightArm = MeshBuilder.CreateBox(`rArm-${snap.numericId}`, { width: 0.18 * scale, height: 0.66 * scale, depth: 0.2 * scale }, this.scene);
    rightArm.position.set(0.44 * scale, 1.15 * scale, isPlayer ? 0.18 : 0.28 * scale);
    rightArm.rotation.x = isPlayer ? -0.45 : -1.2;
    rightArm.material = torsoMat;
    rightArm.isPickable = false;
    rightArm.parent = root;

    let backpackMesh: Mesh | undefined;
    let weaponMesh: Mesh | undefined;
    let telegraphRing: Mesh | undefined;

      if (isPlayer) {
        const packMat = new StandardMaterial(`packMat-${snap.numericId}`, this.scene);
        packMat.diffuseColor = Color3.FromHexString('#6B5A43');
        backpackMesh = MeshBuilder.CreateBox(`pack-${snap.numericId}`, { width: 0.48, height: 0.54, depth: 0.26 }, this.scene);
        backpackMesh.position.set(0, 1.18, -0.3);
        const initialPackScale = snap.numericId === this.selfNumericId && this.selfMaxSlots >= 20 ? 1.38 : 1.0;
        backpackMesh.scaling.setAll(initialPackScale);
        backpackMesh.material = packMat;
        backpackMesh.isPickable = false;
        backpackMesh.parent = root;

        const wepMat = new StandardMaterial(`wepMat-${snap.numericId}`, this.scene);
        wepMat.diffuseColor = Color3.FromHexString('#2A2D32');
        weaponMesh = MeshBuilder.CreateBox(`wep-${snap.numericId}`, { width: 0.12, height: 0.14, depth: 0.95 }, this.scene);
        weaponMesh.position.set(0.46, 1.08, 0.56);
        if (snap.numericId === this.selfNumericId) {
          weaponMesh.scaling.z = this.selfWeapon === 'rifle' ? 1.35 : this.selfWeapon === 'shotgun' ? 1.15 : this.selfWeapon === 'pistol_9mm' ? 0.55 : 0.95;
        }
        weaponMesh.material = wepMat;
        weaponMesh.isPickable = false;
        weaponMesh.parent = root;
      } else {
      // Attack windup telegraph ring (critical readable cue for Alpha & Beta attacks!)
      telegraphRing = MeshBuilder.CreateTorus(
        `tele-${snap.numericId}`,
        { diameter: isAlpha ? 4.8 : 2.4, thickness: 0.14, tessellation: 20 },
        this.scene
      );
      telegraphRing.position.y = 0.11;
      const tRingMat = new StandardMaterial(`teleMat-${snap.numericId}`, this.scene);
      tRingMat.emissiveColor = new Color3(0.95, 0.22, 0.15);
      tRingMat.diffuseColor = new Color3(0.95, 0.22, 0.15);
      telegraphRing.material = tRingMat;
      telegraphRing.isPickable = false;
      telegraphRing.setEnabled(false);
      telegraphRing.parent = root;
    }

    this.shadowGen?.addShadowCaster(body);

    return {
      root,
      body,
      leftLeg,
      rightLeg,
      leftArm,
      rightArm,
      weaponMesh,
      backpackMesh,
      telegraphRing,
      kind: snap.kind,
      tierCode: snap.tierCode,
      targetX: snap.x,
      targetZ: snap.z,
      targetYaw: snap.yaw,
      curX: snap.x,
      curZ: snap.z,
      curYaw: snap.yaw,
      hp: snap.hp,
      maxHp: snap.maxHp,
      animState: snap.animState,
      flags: snap.flags,
      walkPhase: 0,
      lastSeenMs: performance.now(),
    };
  }

  private initParticlePool(): void {
    const mat = new StandardMaterial('sparkMat', this.scene);
    mat.emissiveColor = new Color3(0.95, 0.45, 0.18);
    mat.diffuseColor = new Color3(0.95, 0.45, 0.18);

    for (let i = 0; i < 36; i++) {
      const m = MeshBuilder.CreateBox(`spk-${i}`, { size: 0.16 }, this.scene);
      m.material = mat;
      m.isPickable = false;
      m.setEnabled(false);
      this.sparks.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0, active: false });
    }
  }

  public spawnImpactBurst(x: number, z: number, count = 8, isKill = false): void {
    this.cameraShake = Math.min(1, this.cameraShake + (isKill ? 0.5 : 0.22));
    let spawned = 0;
    for (const s of this.sparks) {
      if (s.active) continue;
      const ang = (Math.PI * 2 * spawned) / count + Math.random() * 0.4;
      const spd = 2.6 + Math.random() * 3.4;
      s.active = true;
      s.life = 0.32 + Math.random() * 0.16;
      s.vx = Math.cos(ang) * spd;
      s.vy = 2.8 + Math.random() * 2.5;
      s.vz = Math.sin(ang) * spd;
      s.mesh.position.set(x, 1.1, z);
      s.mesh.setEnabled(true);
      spawned++;
      if (spawned >= count) break;
    }
  }

  public setMode(mode: 'title' | 'playing' | 'paused' | 'gameover'): void {
    this.mode = mode;
    if (mode === 'playing') {
      this.camera.alpha = -Math.PI * 0.75;
      this.camera.beta = 0.86;
      this.camera.radius = 27;
    }
  }

  public setSelfIdentity(numericId: number, x: number, z: number, weapon: WeaponId, maxSlots: number, inVehicle: boolean): void {
    this.selfNumericId = numericId;
    this.selfPredictedX = x;
    this.selfPredictedZ = z;
    this.selfWeapon = weapon;
    this.selfMaxSlots = maxSlots;
    this.selfInVehicle = inVehicle;
    this.camTarget.set(x, 0.8, z);
  }

  public updateSelfGear(weapon: WeaponId, maxSlots: number, inVehicle: boolean): void {
    this.selfWeapon = weapon;
    this.selfMaxSlots = maxSlots;
    this.selfInVehicle = inVehicle;
    if (this.selfNumericId !== null) {
      const rig = this.actors.get(this.selfNumericId);
      if (rig?.backpackMesh) {
        const packScale = maxSlots >= 20 ? 1.38 : 1.0;
        rig.backpackMesh.scaling.set(packScale, packScale, packScale);
      }
      if (rig?.weaponMesh) {
        rig.weaponMesh.scaling.z = weapon === 'rifle' ? 1.35 : weapon === 'shotgun' ? 1.15 : weapon === 'pistol_9mm' ? 0.55 : 0.95;
      }
    }
  }

  public predictLocalMovement(dx: number, dz: number, sprint: boolean, dt: number): { x: number; z: number; yaw: number } {
    const len = Math.hypot(dx, dz);
    if (len > 0.01) {
      const nx = dx / Math.max(1, len);
      const nz = dz / Math.max(1, len);
      const speed = this.selfInVehicle ? 11.5 : sprint ? 8.4 : 6.2;
      const next = resolveWorldCollision(
        this.world,
        this.selfPredictedX + nx * speed * dt,
        this.selfPredictedZ + nz * speed * dt,
        0.55,
        this.placedColliders
      );
      const moved = Math.hypot(next.x - this.selfPredictedX, next.z - this.selfPredictedZ);
      this.selfPredictedX = next.x;
      this.selfPredictedZ = next.z;
      this.selfPredictedYaw = Math.atan2(nx, nz);

      this.stepDistAccum += moved;
      if (this.stepDistAccum > 2.2) {
        this.stepDistAccum = 0;
        this.callbacks.onLocalStepSound();
      }
    }
    return { x: this.selfPredictedX, z: this.selfPredictedZ, yaw: this.selfPredictedYaw };
  }

  public getLocalPosition(): { x: number; z: number; yaw: number } {
    return { x: this.selfPredictedX, z: this.selfPredictedZ, yaw: this.selfPredictedYaw };
  }

  public getSelectedZombieId(): number | null {
    return this.selectedZombieNumericId;
  }

  public setWaypointMarker(target: { x: number; z: number } | null): void {
    if (!target) {
      this.waypointMesh.setEnabled(false);
    } else {
      this.waypointMesh.position.set(target.x, 0.09, target.z);
      this.waypointMesh.setEnabled(true);
    }
  }

  public upsertEntityMetas(metas: EntityMetaEntry[]): void {
    for (const m of metas) {
      this.entityMetas.set(m.numericId, m);
    }
  }

  public applyWorldDeltas(deltas: WorldDeltasState): void {
    const depletedSet = new Set(deltas.depletedNodeIds);
    for (const [nodeId, meshRoot] of this.resourceMeshes.entries()) {
      meshRoot.setEnabled(!depletedSet.has(nodeId));
    }

    for (const [bldId, vis] of this.buildingsMap.entries()) {
      vis.securedBanner.setEnabled(Boolean(deltas.securedBuildings[bldId]));
    }

    // Reconcile player-built structures
    const incomingIds = new Set(deltas.structures.map((s) => s.id));
    for (const [id, mesh] of this.structureMeshes.entries()) {
      if (!incomingIds.has(id)) {
        mesh.dispose();
        this.structureMeshes.delete(id);
      }
    }
    for (const s of deltas.structures) {
      if (!this.structureMeshes.has(s.id)) {
        this.structureMeshes.set(s.id, this.createStructureVisual(s));
      }
    }
    this.placedColliders = deltas.structures.map((s) => ({
      x: s.x,
      z: s.z,
      radius: s.kind === 'auto_turret' ? 0.65 : 1.05,
    }));
  }

  private createStructureVisual(s: PlacedStructureDelta): TransformNode {
    const root = new TransformNode(`struct-${s.id}`, this.scene);
    root.position.set(s.x, 0, s.z);
    root.rotation.y = s.yaw;

    const mat = new StandardMaterial(`stMat-${s.id}`, this.scene);
    if (s.kind === 'wood_barricade') {
      mat.diffuseColor = Color3.FromHexString('#8C6239');
      const plank1 = MeshBuilder.CreateBox(`st1-${s.id}`, { width: 2.2, height: 0.34, depth: 0.2 }, this.scene);
      plank1.position.y = 0.55;
      plank1.material = mat;
      plank1.parent = root;
      const plank2 = MeshBuilder.CreateBox(`st2-${s.id}`, { width: 2.2, height: 0.34, depth: 0.2 }, this.scene);
      plank2.position.y = 1.08;
      plank2.material = mat;
      plank2.parent = root;
      [-0.85, 0.85].forEach((px, i) => {
        const post = MeshBuilder.CreateBox(`stP-${s.id}-${i}`, { width: 0.22, height: 1.4, depth: 0.26 }, this.scene);
        post.position.set(px, 0.7, 0);
        post.material = mat;
        post.parent = root;
      });
    } else if (s.kind === 'concrete_wall') {
      mat.diffuseColor = Color3.FromHexString('#868A8E');
      const wall = MeshBuilder.CreateBox(`stW-${s.id}`, { width: 2.5, height: 1.65, depth: 0.6 }, this.scene);
      wall.position.y = 0.82;
      wall.material = mat;
      wall.parent = root;
    } else {
      // Auto-turret
      mat.diffuseColor = Color3.FromHexString('#46505A');
      const base = MeshBuilder.CreateCylinder(`stB-${s.id}`, { diameterBottom: 1.1, diameterTop: 0.5, height: 0.9, tessellation: 8 }, this.scene);
      base.position.y = 0.45;
      base.material = mat;
      base.parent = root;
      const head = MeshBuilder.CreateBox(`stH-${s.id}`, { width: 0.52, height: 0.42, depth: 0.95 }, this.scene);
      head.position.set(0, 1.12, 0.12);
      head.material = mat;
      head.parent = root;
      const lens = MeshBuilder.CreateSphere(`stL-${s.id}`, { diameter: 0.18 }, this.scene);
      lens.position.set(0, 1.15, 0.62);
      const lMat = new StandardMaterial(`stLMat-${s.id}`, this.scene);
      lMat.emissiveColor = new Color3(0.95, 0.22, 0.16);
      lens.material = lMat;
      lens.parent = root;
    }
    return root;
  }

  public applyBinaryEntityBatch(entities: BinaryEntitySnapshot[]): void {
    const now = performance.now();
    const seen = new Set<number>();

    for (const snap of entities) {
      seen.add(snap.numericId);

      // Server reconciliation for local player
      if (snap.numericId === this.selfNumericId) {
        const err = Math.hypot(snap.x - this.selfPredictedX, snap.z - this.selfPredictedZ);
        if (err > 2.2) {
          this.selfPredictedX = snap.x;
          this.selfPredictedZ = snap.z;
        } else if (err > 0.08) {
          this.selfPredictedX += (snap.x - this.selfPredictedX) * 0.22;
          this.selfPredictedZ += (snap.z - this.selfPredictedZ) * 0.22;
        }
      }

      let rig = this.actors.get(snap.numericId);
      if (!rig) {
        rig = this.createActorRig(snap);
        this.actors.set(snap.numericId, rig);
      }

      rig.targetX = snap.x;
      rig.targetZ = snap.z;
      rig.targetYaw = snap.yaw;
      rig.hp = snap.hp;
      rig.maxHp = snap.maxHp;
      rig.animState = snap.animState;
      rig.flags = snap.flags;
      rig.lastSeenMs = now;
    }

    // Despawn actors that left AOI
    for (const [id, rig] of this.actors.entries()) {
      if (!seen.has(id) && now - rig.lastSeenMs > 900) {
        rig.root.dispose();
        this.actors.delete(id);
        if (this.selectedZombieNumericId === id) {
          this.selectedZombieNumericId = null;
          this.targetRingMesh.setEnabled(false);
        }
      }
    }
  }

  public getProjectedLabels(): ProjectedLabel[] {
    if (this.mode !== 'playing') return [];
    const width = this.engine.getRenderWidth();
    const height = this.engine.getRenderHeight();
    if (width <= 0 || height <= 0) return [];

    const transform = this.scene.getTransformMatrix();
    const viewport = this.camera.viewport.toGlobal(width, height);
    const labels: ProjectedLabel[] = [];

    for (const [id, rig] of this.actors.entries()) {
      if (rig.kind === 2) continue;
      if (rig.animState === 4) continue; // KO hidden

      const worldPos = new Vector3(rig.curX, rig.kind === 1 && rig.tierCode === 2 ? 3.2 : 2.35, rig.curZ);
      const proj = Vector3.Project(worldPos, Matrix.Identity(), transform, viewport);
      if (proj.z < 0 || proj.z > 1) continue;
      if (proj.x < -60 || proj.x > width + 60 || proj.y < -40 || proj.y > height + 40) continue;

      const meta = this.entityMetas.get(id);
      if (rig.kind === 0) {
        // GDD Section 13: Above players show Name + Level ONLY (NO HP bar!)
        labels.push({
          id: `p-${id}`,
          kind: 'player',
          x: proj.x,
          y: proj.y,
          label: meta?.name ?? 'Survivor',
          sublabel: `Lv.${meta?.level ?? 1}`,
          isSelf: id === this.selfNumericId,
        });
      } else if (rig.kind === 1) {
        // GDD Section 13: Zombies show visible HP bars
        const tier = codeToZombieTier(rig.tierCode);
        labels.push({
          id: `z-${id}`,
          kind: 'zombie',
          x: proj.x,
          y: proj.y,
          label: tier.toUpperCase(),
          hp: rig.hp,
          maxHp: rig.maxHp,
          tier,
        });
      }
    }

    return labels;
  }

  public getCurrentBuildingForPlayer(): GeneratedBuilding | null {
    for (const b of this.world.buildings) {
      if (isPointInsideBuilding(this.selfPredictedX, this.selfPredictedZ, b, -0.4)) {
        return b;
      }
    }
    return null;
  }

  private bindInputHandlers(): void {
    const onPointerDown = (e: PointerEvent) => {
      if (this.mode !== 'playing') return;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (this.mode !== 'playing' || !this.pointerDownPos) return;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      this.pointerDownPos = null;
      if (dist > 10) return; // Dragged rather than tapped

      const rect = this.canvas.getBoundingClientRect();
      const pick = this.scene.pick(e.clientX - rect.left, e.clientY - rect.top);
      if (!pick || !pick.hit) return;

      const meta = pick.pickedMesh?.metadata as
        | { pickKind?: string; nodeId?: string; numericId?: number; vehicleId?: string }
        | undefined;

      if (meta?.pickKind === 'resource' && meta.nodeId) {
        this.callbacks.onTapResource(meta.nodeId);
        return;
      }
      if (meta?.pickKind === 'zombie' && typeof meta.numericId === 'number') {
        this.selectedZombieNumericId = meta.numericId;
        this.callbacks.onTapZombie(meta.numericId);
        return;
      }
      if (meta?.pickKind === 'vehicle' && meta.vehicleId) {
        this.callbacks.onTapVehicle(meta.vehicleId);
        return;
      }
      if (pick.pickedPoint) {
        this.setWaypointMarker({ x: pick.pickedPoint.x, z: pick.pickedPoint.z });
        this.callbacks.onTapGround(pick.pickedPoint.x, pick.pickedPoint.z);
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (this.mode !== 'playing') return;
      e.preventDefault();
      this.camera.radius = Math.max(16, Math.min(44, this.camera.radius + e.deltaY * 0.02));
    };

    const onTouchMove = (e: TouchEvent) => {
      if (this.mode !== 'playing' || e.touches.length !== 2) {
        this.activePinchDist = null;
        return;
      }
      const d = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      if (this.activePinchDist !== null) {
        const delta = this.activePinchDist - d;
        this.camera.radius = Math.max(16, Math.min(44, this.camera.radius + delta * 0.05));
      }
      this.activePinchDist = d;
    };

    const onTouchEnd = () => {
      this.activePinchDist = null;
    };

    const onResize = () => {
      this.engine.resize();
    };

    this.canvas.addEventListener('pointerdown', onPointerDown);
    this.canvas.addEventListener('pointerup', onPointerUp);
    this.canvas.addEventListener('wheel', onWheel, { passive: false });
    this.canvas.addEventListener('touchmove', onTouchMove, { passive: true });
    this.canvas.addEventListener('touchend', onTouchEnd);
    window.addEventListener('resize', onResize);

    this.scene.onDisposeObservable.add(() => {
      this.canvas.removeEventListener('pointerdown', onPointerDown);
      this.canvas.removeEventListener('pointerup', onPointerUp);
      this.canvas.removeEventListener('wheel', onWheel);
      this.canvas.removeEventListener('touchmove', onTouchMove);
      this.canvas.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('resize', onResize);
    });
  }

  private renderFrame(): void {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.fps = Math.round(this.fps * 0.9 + (1 / dt) * 0.1);

    // 1. Camera update (Title flyover vs smooth isometric gameplay follow)
    if (this.mode === 'title') {
      this.titleOrbitAngle += dt * 0.11;
      this.camera.alpha = this.titleOrbitAngle;
      this.camera.beta = 0.96;
      this.camera.radius = 36;
      this.camera.target.set(Math.sin(this.titleOrbitAngle * 0.5) * 6, 1.5, Math.cos(this.titleOrbitAngle * 0.5) * 6);
    } else {
      const damp = 1 - Math.exp(-8 * dt);
      this.camTarget.x += (this.selfPredictedX - this.camTarget.x) * damp;
      this.camTarget.z += (this.selfPredictedZ - this.camTarget.z) * damp;

      this.cameraShake = Math.max(0, this.cameraShake - dt * 3.0);
      const shakeAmp = this.cameraShake * this.cameraShake * 0.55;
      const sx = shakeAmp > 0.002 ? (Math.random() - 0.5) * shakeAmp : 0;
      const sz = shakeAmp > 0.002 ? (Math.random() - 0.5) * shakeAmp : 0;
      this.camera.target.set(this.camTarget.x + sx, 0.8, this.camTarget.z + sz);
    }

    // 2. Building Roof Cutaway when player steps indoors (Section 13!)
    for (const vis of this.buildingsMap.values()) {
      const inside =
        this.mode === 'playing' &&
        isPointInsideBuilding(this.selfPredictedX, this.selfPredictedZ, vis.data, -0.35);
      vis.roofNode.setEnabled(!inside);
    }

    // 3. Entity Interpolation, Gait Animation & Telegraph Rings
    const interp = 1 - Math.exp(-12 * dt);
    for (const [id, rig] of this.actors.entries()) {
      if (id === this.selfNumericId) {
        rig.curX = this.selfPredictedX;
        rig.curZ = this.selfPredictedZ;
        rig.curYaw = this.selfPredictedYaw;
      } else {
        rig.curX += (rig.targetX - rig.curX) * interp;
        rig.curZ += (rig.targetZ - rig.curZ) * interp;
        rig.curYaw = rig.targetYaw;
      }

      const hiddenInVeh = rig.kind === 0 && (rig.flags & 1) === 1;
      rig.root.setEnabled(!hiddenInVeh);

      rig.root.position.set(rig.curX, 0, rig.curZ);
      rig.root.rotation.y = rig.curYaw;

      if (rig.animState === 4) {
        // KO topple transition
        rig.root.rotation.x = Math.min(Math.PI / 2, rig.root.rotation.x + dt * 6);
      } else {
        rig.root.rotation.x = 0;
      }

      if (rig.leftLeg && rig.rightLeg) {
        if (rig.animState === 1) {
          rig.walkPhase += dt * (rig.kind === 1 && rig.tierCode === 1 ? 14 : 9.5);
          const swing = Math.sin(rig.walkPhase) * 0.55;
          rig.leftLeg.rotation.x = swing;
          rig.rightLeg.rotation.x = -swing;
        } else {
          rig.leftLeg.rotation.x *= 0.8;
          rig.rightLeg.rotation.x *= 0.8;
        }
      }

      if (rig.telegraphRing) {
        const windingUp = rig.animState === 2;
        rig.telegraphRing.setEnabled(windingUp);
        if (windingUp) {
          const pulse = 0.88 + Math.sin(now * 0.025) * 0.14;
          rig.telegraphRing.scaling.set(pulse, 1, pulse);
        }
      }

      if (id === this.selectedZombieNumericId && rig.animState !== 4) {
        this.targetRingMesh.position.set(rig.curX, 0.09, rig.curZ);
        this.targetRingMesh.setEnabled(true);
      }
    }

    if (this.selectedZombieNumericId !== null) {
      const sel = this.actors.get(this.selectedZombieNumericId);
      if (!sel || sel.animState === 4) {
        this.selectedZombieNumericId = null;
        this.targetRingMesh.setEnabled(false);
      }
    }

    // 4. Pooled Impact Sparks
    for (const s of this.sparks) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.setEnabled(false);
      } else {
        s.vy -= 9.5 * dt;
        s.mesh.position.x += s.vx * dt;
        s.mesh.position.y = Math.max(0.08, s.mesh.position.y + s.vy * dt);
        s.mesh.position.z += s.vz * dt;
      }
    }

    this.scene.render();
  }

  private startLoop(): void {
    if (this.isSoftwareGl) {
      const tickSoftware = () => {
        if (this.disposed) return;
        this.renderFrame();
        this.softwareTimer = window.setTimeout(tickSoftware, 65);
      };
      tickSoftware();
    } else {
      this.engine.runRenderLoop(() => {
        if (!this.disposed) this.renderFrame();
      });
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.softwareTimer !== null) {
      clearTimeout(this.softwareTimer);
      this.softwareTimer = null;
    }
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}

export { Viewport };
