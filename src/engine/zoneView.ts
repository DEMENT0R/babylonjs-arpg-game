import {
  Color3,
  Color4,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import { CELL_SIZE, THEMES, type PropKind, type ZoneTheme } from '../content/zones';
import type { GenZone, PropPlacement } from './zoneGen';
import type { SharedAssets } from './textures';
import type { PropVisual, SkinManager } from './skins';
import {
  createBumpTexture,
  createGroundTextures,
  createNeonTexture,
  createSkylineTextures,
  createSkyTexture,
  createWallTextures,
  rgba,
  shadeHex,
} from './textures';

interface SkyDrone {
  node: TransformNode;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  baseY: number;
  speed: number;
  phase: number;
}

// Визуальная часть зоны: пол, стены (тонкие инстансы), небо и скайлайн,
// объёмный свет, неон и пропсы. Полностью пересоздаётся при смене зоны.
export class ZoneView {
  readonly root: TransformNode;
  private readonly scene: Scene;
  private readonly assets: SharedAssets;
  private readonly skins?: SkinManager;
  private readonly mats: StandardMaterial[] = [];
  private readonly texs: DynamicTexture[] = [];
  private readonly propMatCache = new Map<string, StandardMaterial>();
  private readonly modelVisuals: PropVisual[] = [];
  private readonly signs: { mesh: Mesh; phase: number }[] = [];
  private readonly drones: SkyDrone[] = [];
  private time = 0;

  constructor(scene: Scene, assets: SharedAssets, zone: GenZone, themeOverride?: ZoneTheme, skins?: SkinManager) {
    this.scene = scene;
    this.assets = assets;
    this.skins = skins;
    this.root = new TransformNode(`zone_${zone.seed}`, scene);
    const theme = themeOverride ?? THEMES[zone.theme];
    this.buildSky(zone, theme);
    this.buildGround(zone, theme);
    this.buildWalls(zone, theme);
    for (const p of zone.props) this.buildProp(p, theme);
  }

  update(dt: number): void {
    this.time += dt;
    for (const s of this.signs) {
      const flicker = Math.sin(this.time * 11 + s.phase) > 0.93 ? 0.45 : 1;
      const mat = s.mesh.material as StandardMaterial | null;
      if (mat) mat.alpha = 0.94 * flicker;
    }
    for (const d of this.drones) {
      const a = this.time * d.speed + d.phase;
      d.node.position.set(
        d.cx + Math.cos(a) * d.rx,
        d.baseY + Math.sin(this.time * 0.6 + d.phase * 1.7) * 1.4,
        d.cz + Math.sin(a) * d.rz,
      );
    }
  }

  dispose(): void {
    for (const v of this.modelVisuals) v.dispose();
    this.modelVisuals.length = 0;
    this.root.dispose(false, false);
    for (const m of this.mats) m.dispose();
    for (const t of this.texs) t.dispose();
    for (const m of this.propMatCache.values()) m.dispose();
    this.mats.length = 0;
    this.texs.length = 0;
    this.propMatCache.clear();
    this.signs.length = 0;
    this.drones.length = 0;
  }

  private own<T extends StandardMaterial>(m: T): T {
    this.mats.push(m);
    return m;
  }

  private propMat(color: string, emissive = 0): StandardMaterial {
    const key = `${color}|${emissive}`;
    let m = this.propMatCache.get(key);
    if (!m) {
      m = new StandardMaterial(`zmat_${key}`, this.scene);
      m.diffuseColor = Color3.FromHexString(color);
      m.specularColor = new Color3(0.16, 0.16, 0.2);
      m.specularPower = 36;
      if (emissive > 0) {
        m.emissiveColor = Color3.FromHexString(color).scale(emissive);
        m.diffuseColor = Color3.FromHexString(color).scale(0.4);
      }
      this.propMatCache.set(key, m);
    }
    return m;
  }

  private additiveMat(color: string, alpha: number, tex: Texture): StandardMaterial {
    const m = this.assets.additiveMaterial(`zadd_${color}_${this.mats.length}`, color, alpha, tex);
    this.mats.push(m);
    return m;
  }

  private box(parent: TransformNode, name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: StandardMaterial): Mesh {
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    m.parent = parent;
    m.position.set(x, y, z);
    m.material = mat;
    m.isPickable = false;
    m.receiveShadows = true;
    m.metadata = { castShadow: true };
    return m;
  }

  private cyl(parent: TransformNode, name: string, h: number, dTop: number, dBottom: number, x: number, y: number, z: number, mat: StandardMaterial, tess = 10): Mesh {
    const m = MeshBuilder.CreateCylinder(name, { height: h, diameterTop: dTop, diameterBottom: dBottom, tessellation: tess }, this.scene);
    m.parent = parent;
    m.position.set(x, y, z);
    m.material = mat;
    m.isPickable = false;
    m.receiveShadows = true;
    m.metadata = { castShadow: true };
    return m;
  }

  private sph(parent: TransformNode, name: string, dia: number, x: number, y: number, z: number, mat: StandardMaterial, seg = 10): Mesh {
    const m = MeshBuilder.CreateSphere(name, { diameter: dia, segments: seg }, this.scene);
    m.parent = parent;
    m.position.set(x, y, z);
    m.material = mat;
    m.isPickable = false;
    m.receiveShadows = true;
    m.metadata = { castShadow: true };
    return m;
  }

  private lightCone(parent: TransformNode, x: number, z: number, topY: number, height: number, topD: number, bottomD: number, color: string, alpha = 0.32): void {
    const cone = MeshBuilder.CreateCylinder('light_cone', { height, diameterTop: topD, diameterBottom: bottomD, tessellation: 18 }, this.scene);
    cone.parent = parent;
    cone.position.set(x, topY - height / 2, z);
    cone.material = this.additiveMat(color, alpha, this.assets.coneTex);
    cone.isPickable = false;
    cone.metadata = { noShadow: true };
  }

  private glowPool(parent: TransformNode, x: number, z: number, size: number, color: string, alpha = 0.3): void {
    const plane = MeshBuilder.CreatePlane('glowpool', { size }, this.scene);
    plane.parent = parent;
    plane.rotation.x = Math.PI / 2;
    plane.position.set(x, 0.045, z);
    plane.material = this.additiveMat(color, alpha * 0.62, this.assets.glowTex);
    plane.isPickable = false;
  }

  private groundShadow(parent: TransformNode, x: number, z: number, w: number, d: number): void {
    const plane = MeshBuilder.CreatePlane('propshadow', { width: w, height: d }, this.scene);
    plane.parent = parent;
    plane.rotation.x = Math.PI / 2;
    plane.position.set(x, 0.04, z);
    plane.material = this.assets.blobMat;
    plane.isPickable = false;
  }

  private buildSky(zone: GenZone, theme: ZoneTheme): void {
    const worldW = zone.gridW * CELL_SIZE;
    const worldH = zone.gridH * CELL_SIZE;
    const cx = worldW / 2;
    const cz = worldH / 2;
    const span = Math.max(worldW, worldH);

    // Купол неба с градиентом, звёздами, луной и разломом.
    const skyTex = createSkyTexture(this.scene, theme);
    this.texs.push(skyTex);
    const dome = MeshBuilder.CreateSphere('sky_dome', { diameter: span * 3.4 + 200, segments: 20, sideOrientation: Mesh.BACKSIDE }, this.scene);
    dome.parent = this.root;
    dome.position.set(cx, -10, cz);
    dome.isPickable = false;
    dome.metadata = { noShadow: true };
    const skyMat = this.own(new StandardMaterial('sky_mat', this.scene));
    skyMat.disableLighting = true;
    skyMat.diffuseColor = Color3.Black();
    skyMat.specularColor = Color3.Black();
    skyMat.emissiveTexture = skyTex;
    skyMat.emissiveColor = new Color3(1, 1, 1);
    skyMat.fogEnabled = false;
    skyMat.disableDepthWrite = true;
    skyMat.backFaceCulling = false;
    dome.material = skyMat;

    // Скайлайн: тонкие инстансы высоток вокруг игровой карты.
    const skylineTex = createSkylineTextures(this.scene, theme);
    this.texs.push(skylineTex.diffuse, skylineTex.emissive);
    const bldMat = this.own(new StandardMaterial('skyline_mat', this.scene));
    bldMat.diffuseTexture = skylineTex.diffuse;
    bldMat.emissiveTexture = skylineTex.emissive;
    bldMat.emissiveColor = new Color3(0.95, 0.95, 0.95);
    bldMat.specularColor = new Color3(0.08, 0.08, 0.12);
    bldMat.specularPower = 18;
    const rand = (i: number) => {
      const x = Math.sin(i * 91.7 + zone.seed * 0.0001) * 43758.5453;
      return x - Math.floor(x);
    };
    const mats: Matrix[] = [];
    const cnt = 86;
    for (let i = 0; i < cnt; i++) {
      const a = (i / cnt) * Math.PI * 2 + rand(i) * 0.12;
      const r = span * (0.68 + rand(i * 3.1) * 0.28);
      const bx = cx + Math.cos(a) * r * 1.1;
      const bz = cz + Math.sin(a) * r;
      if (bx > -10 && bx < worldW + 10 && bz > -10 && bz < worldH + 10) continue;
      const h = 18 + rand(i * 5.7) * (theme.id === 'core' ? 34 : 52);
      const w = 5 + rand(i * 7.3) * 9;
      const d = 5 + rand(i * 11.9) * 9;
      mats.push(Matrix.Compose(new Vector3(w, h, d), Quaternion.RotationYawPitchRoll(rand(i * 2.3) * 3.1, 0, 0), new Vector3(bx, h / 2 - 1, bz)));
    }
    if (mats.length) {
      const mesh = MeshBuilder.CreateBox('skyline', { size: 1 }, this.scene);
      mesh.parent = this.root;
      mesh.material = bldMat;
      mesh.isPickable = false;
      mesh.metadata = { noShadow: true };
      mesh.thinInstanceAdd(mats);
      mesh.thinInstanceRefreshBoundingInfo();
    }

    // Гигантская башня-ориентир на севере.
    const towerX = cx + span * 0.18;
    const towerZ = worldH + span * 0.2;
    const tower = MeshBuilder.CreateCylinder('tower', { height: 74, diameterTop: 5, diameterBottom: 14, tessellation: 6 }, this.scene);
    tower.parent = this.root;
    tower.position.set(towerX, 35, towerZ);
    tower.rotation.y = 0.4;
    tower.material = this.propMat(shadeHex(theme.wallColors[0], -12));
    tower.isPickable = false;
    tower.metadata = { noShadow: true };
    for (let i = 0; i < 4; i++) {
      const band = MeshBuilder.CreateCylinder(`tower_band_${i}`, { height: 1.1, diameterTop: 7 - i * 0.6, diameterBottom: 8.2 - i * 0.6, tessellation: 6 }, this.scene);
      band.parent = this.root;
      band.position.set(towerX, 28 + i * 12, towerZ);
      band.rotation.y = 0.4;
      band.material = this.propMat(theme.accentColors[i % theme.accentColors.length], 2.2);
      band.isPickable = false;
      band.metadata = { noShadow: true };
    }
    const beacon = MeshBuilder.CreateSphere('tower_beacon', { diameter: 2.2, segments: 8 }, this.scene);
    beacon.parent = this.root;
    beacon.position.set(towerX, 73, towerZ);
    beacon.material = this.propMat('#ff5a4a', 2.4);
    beacon.isPickable = false;
    beacon.metadata = { noShadow: true };
    const bGlow = MeshBuilder.CreatePlane('tower_beacon_glow', { size: 16 }, this.scene);
    bGlow.parent = this.root;
    bGlow.position.set(towerX, 73, towerZ);
    bGlow.billboardMode = Mesh.BILLBOARDMODE_ALL;
    bGlow.material = this.additiveMat('#ff6a4a', 0.45, this.assets.glowTex);
    bGlow.isPickable = false;
    bGlow.metadata = { noShadow: true };

    // Дрейфующие огни-дроны в небе.
    const droneCount = theme.id === 'core' ? 4 : 6;
    for (let i = 0; i < droneCount; i++) {
      const node = new TransformNode(`drone_${i}`, this.scene);
      node.parent = this.root;
      const core = MeshBuilder.CreateSphere(`drone_core_${i}`, { diameter: 0.6, segments: 6 }, this.scene);
      core.parent = node;
      core.material = this.propMat('#ffe9b8', 2.4);
      core.isPickable = false;
      const halo = MeshBuilder.CreatePlane(`drone_halo_${i}`, { size: 4.2 }, this.scene);
      halo.parent = node;
      halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
      halo.material = this.additiveMat(i % 2 === 0 ? '#ffd28a' : theme.accentColors[i % theme.accentColors.length], 0.5, this.assets.glowTex);
      halo.isPickable = false;
      this.drones.push({
        node,
        cx: cx + (rand(i * 3.7) - 0.5) * worldW * 0.4,
        cz: cz + (rand(i * 6.1) - 0.5) * worldH * 0.4,
        rx: 18 + rand(i * 8.9) * 34,
        rz: 14 + rand(i * 4.3) * 26,
        baseY: 22 + rand(i * 5.3) * 22,
        speed: 0.06 + rand(i * 2.9) * 0.08,
        phase: rand(i * 9.1) * 6.28,
      });
    }
  }

  private buildGround(zone: GenZone, theme: ZoneTheme): void {
    const worldW = zone.gridW * CELL_SIZE;
    const worldH = zone.gridH * CELL_SIZE;
    const tex = createGroundTextures(this.scene, zone, theme);
    this.texs.push(tex.diffuse, tex.emissive);

    const ground = MeshBuilder.CreateGround('ground', { width: worldW, height: worldH, subdivisions: 1 }, this.scene);
    ground.parent = this.root;
    ground.position.set(worldW / 2, 0, worldH / 2);
    ground.receiveShadows = true;
    ground.metadata = { noShadow: true };
    const mat = this.own(new StandardMaterial('ground_mat', this.scene));
    mat.diffuseTexture = tex.diffuse;
    mat.emissiveTexture = tex.emissive;
    mat.emissiveColor = new Color3(0.82, 0.82, 0.82);
    mat.specularColor = new Color3(0.28, 0.3, 0.38);
    mat.specularPower = 52;
    // Альфа-тест по текстуре пола: непроходимые клетки прозрачны, под ними видна бездна.
    mat.alphaCutOff = 0.5;
    const bump = createBumpTexture(this.scene, `ground_bump_${zone.seed}`);
    bump.uScale = zone.gridW * 0.9;
    bump.vScale = zone.gridH * 0.9;
    bump.level = 0.35;
    this.texs.push(bump);
    mat.bumpTexture = bump;
    ground.material = mat;
    ground.isPickable = false;

    // Тёмная бездна под картой (чтобы фон не просвечивал).
    const abyss = MeshBuilder.CreateGround('abyss', { width: worldW + 220, height: worldH + 220, subdivisions: 1 }, this.scene);
    abyss.parent = this.root;
    abyss.position.set(worldW / 2, -0.3, worldH / 2);
    abyss.isPickable = false;
    abyss.metadata = { noShadow: true };
    const abyssMat = this.propMat('#05070b');
    abyssMat.specularColor = Color3.Black();
    abyss.material = abyssMat;
  }

  private buildWalls(zone: GenZone, theme: ZoneTheme): void {
    const wallTex = createWallTextures(this.scene, theme);
    this.texs.push(wallTex.diffuse, wallTex.emissive);
    const wallMat = this.own(new StandardMaterial('wall_mat', this.scene));
    wallMat.diffuseTexture = wallTex.diffuse;
    wallMat.emissiveTexture = wallTex.emissive;
    wallMat.emissiveColor = new Color3(0.88, 0.88, 0.88);
    wallMat.specularColor = new Color3(0.16, 0.17, 0.2);
    wallMat.specularPower = 26;
    const wallBump = createBumpTexture(this.scene, `wall_bump_${zone.seed}`);
    wallBump.uScale = 2.5;
    wallBump.vScale = 2.5;
    wallBump.level = 0.4;
    this.texs.push(wallBump);
    wallMat.bumpTexture = wallBump;

    const trimMat = this.propMat(shadeHex(theme.wallColors[0], 26));
    const H = theme.wallHeight;
    const nav = zone.nav;
    const wallMats: Matrix[] = [];
    const trimMats: Matrix[] = [];
    const stripMats = new Map<string, Matrix[]>();

    const idQ = Quaternion.Identity();
    const pushI = (arr: Matrix[], sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
      arr.push(Matrix.Compose(new Vector3(sx, sy, sz), idQ, new Vector3(x, y, z)));
    };

    const addWall = (cx: number, cz: number, dx: number, dz: number) => {
      const alongZ = dx !== 0;
      const wx = alongZ ? (cx + (dx > 0 ? 1 : 0)) * CELL_SIZE : (cx + 0.5) * CELL_SIZE;
      const wz = alongZ ? (cz + 0.5) * CELL_SIZE : (cz + (dz > 0 ? 1 : 0)) * CELL_SIZE;
      const len = CELL_SIZE + 0.5;
      const sx = alongZ ? 0.5 : len;
      const sz = alongZ ? len : 0.5;
      pushI(wallMats, sx, H, sz, wx, H / 2, wz);
      pushI(trimMats, alongZ ? 0.66 : len + 0.16, 0.26, alongZ ? len + 0.16 : 0.66, wx, H + 0.13, wz);

      const hash = ((cx * 73856093) ^ (cz * 19349663) ^ ((dx + 2) * 83492791) ^ ((dz + 2) * 2971215073)) >>> 0;
      if (hash % 7 === 0) {
        const color = theme.accentColors[hash % theme.accentColors.length];
        const ix = wx - dx * 0.3;
        const iz = wz - dz * 0.3;
        const strip = alongZ ? [0.09, 0.13, CELL_SIZE * 0.62] : [CELL_SIZE * 0.62, 0.13, 0.09];
        let list = stripMats.get(color);
        if (!list) {
          list = [];
          stripMats.set(color, list);
        }
        pushI(list, strip[0], strip[1], strip[2], ix, 2.55, iz);
      }
    };

    for (let cz = 0; cz < zone.gridH; cz++) {
      for (let cx = 0; cx < zone.gridW; cx++) {
        if (!nav.isWalk(cx, cz)) continue;
        if (!nav.isWalk(cx + 1, cz)) addWall(cx, cz, 1, 0);
        if (!nav.isWalk(cx - 1, cz)) addWall(cx, cz, -1, 0);
        if (!nav.isWalk(cx, cz + 1)) addWall(cx, cz, 0, 1);
        if (!nav.isWalk(cx, cz - 1)) addWall(cx, cz, 0, -1);
      }
    }

    const addThin = (name: string, matrices: Matrix[], mat: StandardMaterial) => {
      if (matrices.length === 0) return;
      const mesh = MeshBuilder.CreateBox(name, { size: 1 }, this.scene);
      mesh.parent = this.root;
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      mesh.metadata = { noShadow: true };
      mesh.thinInstanceAdd(matrices);
      mesh.thinInstanceRefreshBoundingInfo();
    };
    addThin('walls', wallMats, wallMat);
    addThin('wall_trims', trimMats, trimMat);
    for (const [color, matrices] of stripMats) {
      addThin(`neon_strips_${color}`, matrices, this.propMat(color, 2.4));
    }
  }

  private buildProp(p: PropPlacement, theme: ZoneTheme): void {
    const node = new TransformNode(`prop_${p.kind}`, this.scene);
    node.parent = this.root;
    node.position.set(p.x, 0, p.z);
    node.rotation.y = p.rotY;
    const accent = theme.accentColors[p.variant % theme.accentColors.length];
    const H = theme.wallHeight;

    // Тема со скином может подменить процедурный проп на GLB-модель из Blender.
    const model = this.skins?.createPropVisual(p.kind, node, accent);
    if (model) {
      this.modelVisuals.push(model);
      if (p.kind === 'sign') this.buildSignFace(node, p.variant, theme);
      return;
    }

    switch (p.kind) {
      case 'car':
        this.buildCar(node, p.variant, accent);
        break;
      case 'streetlight':
        this.buildStreetlight(node, accent);
        break;
      case 'sign':
        this.buildSign(node, p.variant, theme);
        break;
      case 'crate':
        this.buildCrate(node, p.variant, accent);
        break;
      case 'barrel':
        this.buildBarrel(node, p.variant, accent);
        break;
      case 'dumpster':
        this.buildDumpster(node, accent);
        break;
      case 'pillar':
        this.buildPillar(node, accent, H);
        break;
      case 'obelisk':
        this.buildObelisk(node, accent, H);
        break;
      case 'server':
        this.buildServer(node, p.variant, accent);
        break;
      case 'vending':
        this.buildVending(node, p.variant, accent);
        break;
      case 'barrier':
        this.buildBarrier(node, accent);
        break;
      case 'statue':
        this.buildStatue(node, accent);
        break;
      case 'pipes':
        this.buildPipes(node, accent);
        break;
    }
  }

  private buildCar(node: TransformNode, variant: number, accent: string): void {
    const colors = ['#6a1f26', '#1f3a5e', '#3c434f', '#7a6520', '#23262b'];
    const body = this.propMat(colors[variant % colors.length]);
    const dark = this.propMat('#0c0e12');
    const glass = this.propMat('#162432', 0.3);
    const chrome = this.propMat('#8e97a4');
    this.groundShadow(node, 0, 0, 2.7, 4.8);
    // Кузов: нижняя часть, капот, крыша и стёкла.
    this.box(node, 'car_body', 1.86, 0.4, 3.7, 0, 0.56, 0, body);
    this.box(node, 'car_sill', 1.9, 0.16, 3.3, 0, 0.34, 0, dark);
    const hood = this.box(node, 'car_hood', 1.74, 0.18, 1.32, 0, 0.82, 1.15, body);
    hood.rotation.x = 0.07;
    const trunk = this.box(node, 'car_trunk', 1.74, 0.16, 0.62, 0, 0.83, -1.52, body);
    trunk.rotation.x = -0.05;
    this.box(node, 'car_cabin', 1.56, 0.44, 1.72, 0, 1.02, -0.28, body);
    const windF = this.box(node, 'car_windF', 1.46, 0.06, 0.82, 0, 0.98, 0.7, glass);
    windF.rotation.x = -0.62;
    const windB = this.box(node, 'car_windB', 1.46, 0.06, 0.76, 0, 0.98, -1.26, glass);
    windB.rotation.x = 0.58;
    this.box(node, 'car_roof', 1.42, 0.05, 1.28, 0, 1.25, -0.3, body);
    this.box(node, 'car_glassL', 0.04, 0.3, 1.36, -0.79, 1.06, -0.3, glass);
    this.box(node, 'car_glassR', 0.04, 0.3, 1.36, 0.79, 1.06, -0.3, glass);
    // Бамперы, решётка, выхлоп.
    this.box(node, 'car_bumperF', 1.9, 0.2, 0.16, 0, 0.44, 1.9, dark);
    this.box(node, 'car_bumperB', 1.9, 0.2, 0.16, 0, 0.44, -1.88, dark);
    this.box(node, 'car_grille', 0.9, 0.12, 0.06, 0, 0.66, 1.89, chrome);
    // Фары и стоп-сигналы.
    this.box(node, 'car_lightF_L', 0.46, 0.09, 0.08, -0.58, 0.74, 1.86, this.propMat('#dff3ff', 2.2));
    this.box(node, 'car_lightF_R', 0.46, 0.09, 0.08, 0.58, 0.74, 1.86, this.propMat('#dff3ff', 2.2));
    this.box(node, 'car_lightB', 1.42, 0.08, 0.07, 0, 0.76, -1.9, this.propMat('#ff3344', 1.8));
    // Неоновая подсветка днища.
    this.box(node, 'car_underglow', 1.5, 0.045, 3.2, 0, 0.25, 0, this.propMat(accent, 1.5));
    // Колёса с дисками.
    for (const sx of [-1, 1]) {
      for (const sz of [-1.24, 1.24]) {
        const w = this.cyl(node, 'car_wheel', 0.28, 0.68, 0.68, sx * 0.94, 0.35, sz, dark, 14);
        w.rotation.z = Math.PI / 2;
        const rim = this.cyl(node, 'car_rim', 0.1, 0.4, 0.4, sx * 1.08, 0.35, sz, chrome, 10);
        rim.rotation.z = Math.PI / 2;
      }
    }
    if (variant % 2 === 1) {
      // Антикрыло.
      this.box(node, 'car_spoiler', 1.6, 0.06, 0.24, 0, 1.02, -1.74, dark);
      this.box(node, 'car_spoilerL', 0.08, 0.2, 0.16, -0.62, 0.92, -1.72, dark);
      this.box(node, 'car_spoilerR', 0.08, 0.2, 0.16, 0.62, 0.92, -1.72, dark);
    }
    // Световые пятна от фар и неона.
    this.glowPool(node, 0, 2.6, 4.6, '#bfe4ff', 0.22);
    this.glowPool(node, 0, 0, 4.2, accent, 0.2);
  }

  private buildStreetlight(node: TransformNode, accent: string): void {
    const metal = this.propMat('#262b33');
    const warm = this.propMat('#ffd9a0', 2.4);
    this.groundShadow(node, 0, 0, 0.8, 0.8);
    this.cyl(node, 'pole', 4.3, 0.12, 0.22, 0, 2.15, 0, metal);
    this.cyl(node, 'pole_base', 0.4, 0.34, 0.42, 0, 0.2, 0, metal);
    this.box(node, 'arm', 0.12, 0.12, 1.5, 0, 4.24, 0.62, metal);
    this.box(node, 'arm_support', 0.08, 0.08, 1.0, 0, 4.34, 0.35, metal).rotation.x = -0.35;
    this.box(node, 'lamp', 0.58, 0.15, 0.4, 0, 4.14, 1.32, warm);
    this.lightCone(node, 0, 1.32, 4.08, 3.8, 0.55, 4.2, '#ffe2ad', 0.2);
    this.glowPool(node, 0, 1.32, 7.2, '#ffcf8a', 0.32);
    this.glowPool(node, 0, 1.32, 2.6, '#ffe6b8', 0.26);
  }

  private buildSign(node: TransformNode, variant: number, theme: ZoneTheme): void {
    const frame = this.propMat('#14181f');
    this.groundShadow(node, 0, 0, 1.6, 0.7);
    this.box(node, 'sign_base', 1.0, 0.22, 0.5, 0, 0.11, 0, frame);
    this.box(node, 'sign_post', 0.24, 0.55, 0.24, 0, 0.5, 0, frame);
    this.box(node, 'sign_frame', 2.5, 1.05, 0.16, 0, 1.85, 0, frame);
    this.buildSignFace(node, variant, theme);
  }

  /** Светящаяся надпись на табличке; используется и процедурным пропом, и GLB-моделью. */
  private buildSignFace(node: TransformNode, variant: number, theme: ZoneTheme): void {
    const text = theme.neonTexts[variant % theme.neonTexts.length];
    const color = theme.accentColors[variant % theme.accentColors.length];
    const key = `sign_${text}_${color}`;
    let tex: DynamicTexture | undefined;
    // текстуры знаков кэшируются по ключу в пределах зоны
    const cached = this.signTextureCache.get(key);
    if (cached) {
      tex = cached;
    } else {
      tex = createNeonTexture(this.scene, text, color);
      this.texs.push(tex);
      this.signTextureCache.set(key, tex);
    }
    const mat = this.own(new StandardMaterial(`signmat_${key}`, this.scene));
    mat.diffuseTexture = tex;
    mat.emissiveTexture = tex;
    mat.emissiveColor = Color3.White();
    mat.useAlphaFromDiffuseTexture = true;
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.alpha = 0.92;
    const plane = MeshBuilder.CreatePlane('sign_face', { width: 2.34, height: 0.9 }, this.scene);
    plane.parent = node;
    plane.position.set(0, 1.85, 0.16);
    plane.material = mat;
    plane.isPickable = false;
    this.signs.push({ mesh: plane, phase: variant * 2.3 });
    const back = plane.clone('sign_face_back');
    if (back) {
      back.parent = node;
      back.position.set(0, 1.85, -0.16);
      back.rotation.y = Math.PI;
      back.isPickable = false;
    }
    this.glowPool(node, 0, 0.8, 4.2, color, 0.24);
  }

  private readonly signTextureCache = new Map<string, DynamicTexture>();

  private buildCrate(node: TransformNode, variant: number, accent: string): void {
    const col = ['#3b3327', '#2f3a44', '#333a2f'][variant % 3];
    const mat = this.propMat(col);
    const strip = this.propMat(accent, 1.6);
    this.groundShadow(node, 0, 0, 1.6, 1.6);
    this.box(node, 'crate1', 1.05, 1.0, 1.05, 0, 0.5, 0, mat);
    this.box(node, 'crate_strip1', 1.09, 0.12, 1.09, 0, 0.72, 0, strip);
    if (variant % 2 === 0) {
      this.box(node, 'crate2', 0.8, 0.75, 0.8, 0.16, 1.38, -0.1, this.propMat(shadeHex(col, 12)));
      this.box(node, 'crate_strip2', 0.83, 0.09, 0.83, 0.16, 1.5, -0.1, strip);
    }
  }

  private buildBarrel(node: TransformNode, variant: number, accent: string): void {
    const col = variant % 2 === 0 ? '#40311f' : '#1e3a3a';
    const mat = this.propMat(col);
    this.groundShadow(node, 0, 0, 1.1, 1.1);
    this.cyl(node, 'barrel_body', 1.05, 0.66, 0.72, 0, 0.52, 0, mat);
    this.cyl(node, 'barrel_top', 0.05, 0.64, 0.64, 0, 1.06, 0, this.propMat(accent, 1.3));
    this.cyl(node, 'barrel_band', 0.1, 0.75, 0.75, 0, 0.3, 0, this.propMat('#1a1d22'));
  }

  private buildDumpster(node: TransformNode, accent: string): void {
    const mat = this.propMat('#1f3a33');
    const dark = this.propMat('#12171a');
    this.groundShadow(node, 0, 0, 2.4, 1.5);
    this.box(node, 'dump_body', 1.9, 1.05, 1.2, 0, 0.62, 0, mat);
    this.box(node, 'dump_lid', 1.96, 0.12, 1.26, 0, 1.2, -0.04, dark).rotation.x = -0.12;
    this.box(node, 'dump_stripe', 1.92, 0.14, 1.22, 0, 0.9, 0, this.propMat(accent, 0.7));
    for (const sx of [-0.7, 0.7]) {
      const w = this.cyl(node, 'dump_wheel', 0.18, 0.3, 0.3, sx, 0.14, 0.5, dark, 10);
      w.rotation.z = Math.PI / 2;
    }
  }

  private buildPillar(node: TransformNode, accent: string, H: number): void {
    const mat = this.propMat('#2a2f38');
    const h = Math.min(H + 0.4, 4.6);
    this.groundShadow(node, 0, 0, 1.5, 1.5);
    this.box(node, 'pillar_base', 1.1, 0.3, 1.1, 0, 0.15, 0, this.propMat('#1a1e26'));
    this.cyl(node, 'pillar_shaft', h, 0.72, 0.86, 0, h / 2, 0, mat, 10);
    const band = this.cyl(node, 'pillar_band', 0.14, 0.8, 0.8, 0, 2.2, 0, this.propMat(accent, 2), 10);
    band.scaling.set(1.04, 1, 1.04);
    this.cyl(node, 'pillar_cap', 0.4, 1.1, 0.9, 0, h - 0.1, 0, mat, 10);
  }

  private buildObelisk(node: TransformNode, accent: string, H: number): void {
    const stone = this.propMat('#1d1a24');
    const glow = this.propMat(accent, 2.2);
    const h = Math.min(H + 0.2, 4.4);
    this.groundShadow(node, 0, 0, 1.8, 1.8);
    this.box(node, 'ob_base', 1.3, 0.35, 1.3, 0, 0.18, 0, stone);
    const shaft = this.cyl(node, 'ob_shaft', h - 0.8, 0.34, 0.78, 0, (h - 0.8) / 2 + 0.35, 0, stone, 4);
    shaft.rotation.y = Math.PI / 4;
    const rune = this.box(node, 'ob_rune', 0.16, h * 0.5, 0.16, 0, h * 0.55, 0.38, glow);
    rune.rotation.x = -0.13;
    const tip = MeshBuilder.CreatePolyhedron('ob_tip', { type: 1, size: 0.3 }, this.scene);
    tip.parent = node;
    tip.position.set(0, h + 0.05, 0);
    tip.material = glow;
    tip.isPickable = false;
    this.glowPool(node, 0, 0, 4.4, accent, 0.28);
  }

  private buildServer(node: TransformNode, variant: number, accent: string): void {
    const frame = this.propMat('#12161d');
    const lights = ['#35c8ff', '#6cff9e', '#ffb347'];
    this.groundShadow(node, 0, 0, 1.5, 1.1);
    this.box(node, 'srv_rack', 1.0, 2.3, 0.8, 0, 1.15, 0, frame);
    for (let i = 0; i < 6; i++) {
      const color = this.propMat(lights[(i + variant) % lights.length], 1.9);
      this.box(node, 'srv_light', 0.7, 0.06, 0.04, 0, 0.5 + i * 0.3, 0.42, color);
    }
    this.box(node, 'srv_side', 0.05, 1.8, 0.5, 0.53, 1.2, 0, this.propMat(accent, 0.9));
    this.box(node, 'srv_vent', 0.7, 0.18, 0.04, 0, 2.06, 0.42, this.propMat('#2c3440'));
  }

  private buildVending(node: TransformNode, variant: number, accent: string): void {
    const body = this.propMat(['#27303d', '#3a1f2c', '#1f3a33'][variant % 3]);
    this.groundShadow(node, 0, 0, 1.4, 1.2);
    this.box(node, 'vend_body', 1.1, 2.05, 0.85, 0, 1.03, 0, body);
    this.box(node, 'vend_screen', 0.72, 1.05, 0.05, -0.08, 1.36, 0.44, this.propMat(accent, 1.5));
    this.box(node, 'vend_slot', 0.5, 0.16, 0.05, -0.08, 0.56, 0.44, this.propMat('#0a0c10'));
    this.box(node, 'vend_trim', 1.14, 0.1, 0.9, 0, 2.08, 0, this.propMat(accent, 1.1));
    this.glowPool(node, 0, 0.9, 3.4, accent, 0.25);
  }

  private buildBarrier(node: TransformNode, accent: string): void {
    const mat = this.propMat('#3a3f47');
    this.box(node, 'bar_body', 1.9, 0.7, 0.26, 0, 0.62, 0, mat);
    this.box(node, 'bar_stripe', 1.92, 0.16, 0.28, 0, 0.62, 0, this.propMat('#ffb347', 0.8));
    this.box(node, 'bar_legL', 0.16, 0.6, 0.7, -0.8, 0.3, 0, mat);
    this.box(node, 'bar_legR', 0.16, 0.6, 0.7, 0.8, 0.3, 0, mat);
    this.box(node, 'bar_lamp', 0.12, 0.12, 0.12, -0.8, 0.99, 0, this.propMat(accent, 2));
  }

  private buildStatue(node: TransformNode, accent: string): void {
    const stone = this.propMat('#332c38');
    const dark = this.propMat('#1a151d');
    this.groundShadow(node, 0, 0, 2.2, 2.2);
    this.box(node, 'st_base', 1.6, 0.5, 1.6, 0, 0.25, 0, dark);
    this.box(node, 'st_base2', 1.2, 0.35, 1.2, 0, 0.65, 0, stone);
    const body = this.cyl(node, 'st_body', 1.9, 0.35, 0.7, 0, 1.8, 0, stone, 7);
    body.scaling.z = 0.72;
    this.sph(node, 'st_head', 0.56, 0, 2.95, 0.1, stone, 8);
    this.box(node, 'st_eye', 0.26, 0.06, 0.08, 0, 2.98, 0.36, this.propMat(accent, 2.4));
    for (const side of [-1, 1]) {
      const horn = this.cyl(node, 'st_horn', 0.55, 0.02, 0.15, side * 0.22, 3.3, 0, dark, 5);
      horn.rotation.z = -side * 0.5;
      const arm = this.cyl(node, 'st_arm', 1.3, 0.14, 0.2, side * 0.62, 2.1, 0.15, stone, 6);
      arm.rotation.z = side * 0.3;
      arm.rotation.x = -0.35;
    }
    this.box(node, 'st_blade', 0.08, 1.7, 0.24, 0.85, 2.5, 0.55, this.propMat(accent, 1.4)).rotation.x = -0.35;
    this.glowPool(node, 0, 0, 4.6, accent, 0.22);
  }

  private buildPipes(node: TransformNode, accent: string): void {
    const mat = this.propMat('#2b3038');
    const rust = this.propMat('#4a3524');
    for (let i = 0; i < 2; i++) {
      const pipe = this.cyl(node, 'pipe', 2.6, 0.24, 0.24, -0.3 + i * 0.34, 2.2, 0, i === 0 ? mat : rust, 10);
      pipe.rotation.z = Math.PI / 2;
    }
    this.box(node, 'pipe_bracket', 0.16, 1.0, 0.34, 0.85, 1.75, 0, mat);
    const wheel = MeshBuilder.CreateTorus('pipe_valve', { diameter: 0.36, thickness: 0.06, tessellation: 14 }, this.scene);
    wheel.parent = node;
    wheel.position.set(-1.0, 2.05, 0.32);
    wheel.rotation.x = Math.PI / 2;
    wheel.material = this.propMat(accent, 1.4);
    wheel.isPickable = false;
  }
}

function portalColor(hex: string, alpha: number): Color4 {
  const c = Color3.FromHexString(hex);
  return new Color4(c.r, c.g, c.b, alpha);
}

export interface PortalVisual {
  root: TransformNode;
  update(dt: number): void;
  dispose(): void;
}

export function createPortalVisual(scene: Scene, assets: SharedAssets, x: number, z: number, color: string): PortalVisual {
  const root = new TransformNode('portal_visual', scene);
  root.position.set(x, 0, z);
  root.scaling.setAll(0.76);
  const mats: StandardMaterial[] = [];
  const texs: DynamicTexture[] = [];

  // Материал каркасных колец и рун.
  const ringMat = new StandardMaterial('portal_ring_mat', scene);
  ringMat.diffuseColor = Color3.FromHexString('#1a1f29');
  ringMat.specularColor = new Color3(0.35, 0.35, 0.4);
  ringMat.emissiveColor = Color3.FromHexString(color).scale(0.4);
  mats.push(ringMat);
  const glowRingMat = new StandardMaterial('portal_glowring_mat', scene);
  glowRingMat.diffuseColor = Color3.Black();
  glowRingMat.specularColor = Color3.Black();
  glowRingMat.emissiveColor = Color3.FromHexString(color).scale(1.35);
  glowRingMat.disableLighting = true;
  mats.push(glowRingMat);
  const runeMat = new StandardMaterial('portal_rune_mat', scene);
  runeMat.diffuseColor = Color3.Black();
  runeMat.specularColor = Color3.Black();
  runeMat.emissiveColor = Color3.FromHexString('#ffffff').scale(1.6);
  runeMat.disableLighting = true;
  mats.push(runeMat);

  const ring = MeshBuilder.CreateTorus('portal_ring', { diameter: 3.45, thickness: 0.24, tessellation: 36 }, scene);
  ring.parent = root;
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 2.05;
  ring.material = ringMat;
  ring.isPickable = false;

  const ringGlow = MeshBuilder.CreateTorus('portal_ring_glow', { diameter: 3.2, thickness: 0.08, tessellation: 36 }, scene);
  ringGlow.parent = root;
  ringGlow.rotation.x = Math.PI / 2;
  ringGlow.position.y = 2.05;
  ringGlow.material = glowRingMat;
  ringGlow.isPickable = false;

  const ring2 = MeshBuilder.CreateTorus('portal_ring2', { diameter: 2.62, thickness: 0.09, tessellation: 28 }, scene);
  ring2.parent = root;
  ring2.rotation.x = Math.PI / 2;
  ring2.position.y = 2.05;
  ring2.material = runeMat;
  ring2.isPickable = false;

  // Тёмная глубина портала за вихрем.
  const voidMat = new StandardMaterial('portal_void_mat', scene);
  voidMat.diffuseColor = Color3.Black();
  voidMat.specularColor = Color3.Black();
  voidMat.emissiveColor = Color3.FromHexString(shadeHex(color, -150));
  voidMat.disableLighting = true;
  voidMat.backFaceCulling = false;
  voidMat.alpha = 0.92;
  mats.push(voidMat);
  const voidDisc = MeshBuilder.CreateDisc('portal_void', { radius: 1.3, tessellation: 32 }, scene);
  voidDisc.parent = root;
  voidDisc.position.set(0, 2.05, -0.02);
  voidDisc.material = voidMat;
  voidDisc.isPickable = false;

  // Слои вихря.
  const swirlMat = assets.additiveMaterial('portal_swirl_mat', color, 0.78, assets.portalTex);
  mats.push(swirlMat);
  const swirl = MeshBuilder.CreatePlane('portal_swirl', { size: 3.2 }, scene);
  swirl.parent = root;
  swirl.position.set(0, 2.05, 0.03);
  swirl.material = swirlMat;
  swirl.isPickable = false;

  const swirl2Mat = assets.additiveMaterial('portal_swirl2_mat', '#ffffff', 0.4, assets.portalTex);
  mats.push(swirl2Mat);
  const swirl2 = MeshBuilder.CreatePlane('portal_swirl2', { size: 2.6 }, scene);
  swirl2.parent = root;
  swirl2.position.set(0, 2.05, 0.05);
  swirl2.material = swirl2Mat;
  swirl2.isPickable = false;

  // Световой столб над порталом.
  const beamMat = assets.additiveMaterial('portal_beam_mat', color, 0.1);
  mats.push(beamMat);
  const beam = MeshBuilder.CreateCylinder('portal_beam', { height: 11, diameterTop: 1.1, diameterBottom: 3.0, tessellation: 20 }, scene);
  beam.parent = root;
  beam.position.y = 5.6;
  beam.material = beamMat;
  beam.isPickable = false;
  beam.metadata = { noShadow: true };

  // Руническая площадка.
  const poolMat = assets.additiveMaterial('portal_pool_mat', color, 0.42, assets.ringTex);
  mats.push(poolMat);
  const pool = MeshBuilder.CreatePlane('portal_pool', { size: 7.6 }, scene);
  pool.parent = root;
  pool.rotation.x = Math.PI / 2;
  pool.position.y = 0.06;
  pool.material = poolMat;
  pool.isPickable = false;

  const poolGlowMat = assets.additiveMaterial('portal_poolglow_mat', color, 0.26, assets.glowTex);
  mats.push(poolGlowMat);
  const poolGlow = MeshBuilder.CreatePlane('portal_poolglow', { size: 5.6 }, scene);
  poolGlow.parent = root;
  poolGlow.rotation.x = Math.PI / 2;
  poolGlow.position.y = 0.05;
  poolGlow.material = poolGlowMat;
  poolGlow.isPickable = false;

  // Опоры с рунными полосами и перекладиной.
  for (const side of [-1, 1]) {
    const post = MeshBuilder.CreateBox(`portal_post_${side}`, { width: 0.46, height: 4.3, depth: 0.46 }, scene);
    post.parent = root;
    post.position.set(side * 1.9, 2.15, 0);
    post.material = ringMat;
    post.isPickable = false;
    post.receiveShadows = true;
    post.metadata = { castShadow: true };
    const cap = MeshBuilder.CreateBox(`portal_cap_${side}`, { width: 0.32, height: 0.16, depth: 0.56 }, scene);
    cap.parent = root;
    cap.position.set(side * 1.9, 4.18, 0);
    cap.material = glowRingMat;
    cap.isPickable = false;
    const rune = MeshBuilder.CreateBox(`portal_post_rune_${side}`, { width: 0.06, height: 2.6, depth: 0.06 }, scene);
    rune.parent = root;
    rune.position.set(side * 1.66, 2.0, 0.16);
    rune.material = glowRingMat;
    rune.isPickable = false;
  }
  const lintel = MeshBuilder.CreateBox('portal_lintel', { width: 4.3, height: 0.34, depth: 0.5 }, scene);
  lintel.parent = root;
  lintel.position.set(0, 4.42, 0);
  lintel.material = ringMat;
  lintel.isPickable = false;
  lintel.receiveShadows = true;
  lintel.metadata = { castShadow: true };
  const lintelGlow = MeshBuilder.CreateBox('portal_lintel_glow', { width: 2.4, height: 0.09, depth: 0.55 }, scene);
  lintelGlow.parent = root;
  lintelGlow.position.set(0, 4.42, 0);
  lintelGlow.material = glowRingMat;
  lintelGlow.isPickable = false;

  // Частицы, втягивающиеся в портал.
  const ps = new ParticleSystem('portal_particles', 90, scene);
  ps.particleTexture = assets.particleTex;
  ps.emitter = new Vector3(x, 0.35, z);
  ps.minEmitBox = new Vector3(-2.3, 0, -0.5);
  ps.maxEmitBox = new Vector3(2.3, 2.8, 0.5);
  ps.color1 = portalColor(color, 0.9);
  ps.color2 = portalColor('#ffffff', 0.55);
  ps.colorDead = portalColor(color, 0);
  ps.minSize = 0.1;
  ps.maxSize = 0.34;
  ps.minLifeTime = 0.9;
  ps.maxLifeTime = 2.1;
  ps.emitRate = 26;
  ps.direction1 = new Vector3(-0.3, 0.9, -0.2);
  ps.direction2 = new Vector3(0.3, 1.7, 0.2);
  ps.minEmitPower = 0.4;
  ps.maxEmitPower = 1.3;
  ps.gravity = new Vector3(0, 0.45, 0);
  ps.blendMode = ParticleSystem.BLENDMODE_ADD;
  ps.start();

  let t = 0;
  return {
    root,
    update(dt: number) {
      t += dt;
      swirl.rotation.z -= dt * 1.5;
      swirl2.rotation.z += dt * 2.4;
      const pulse = 1 + Math.sin(t * 2.1) * 0.055;
      swirl.scaling.set(pulse, pulse, 1);
      swirl2.scaling.set(2 - pulse, 2 - pulse, 1);
      ring2.rotation.z += dt * 0.6;
      ringGlow.rotation.z -= dt * 0.3;
      pool.rotation.z += dt * 0.15;
      pool.scaling.set(2 + Math.sin(t * 1.7) * 0.08, 2 + Math.sin(t * 1.7) * 0.08, 1);
      swirlMat.alpha = 0.78 + Math.sin(t * 3.3) * 0.1;
      swirl2Mat.alpha = 0.4 + Math.sin(t * 4.1 + 1) * 0.1;
      beamMat.alpha = 0.1 + Math.sin(t * 1.9) * 0.025;
      poolMat.alpha = 0.42 + Math.sin(t * 2.3) * 0.09;
    },
    dispose() {
      ps.stop();
      ps.dispose();
      root.dispose(false, false);
      for (const m of mats) m.dispose();
      for (const tx of texs) tx.dispose();
    },
  };
}
