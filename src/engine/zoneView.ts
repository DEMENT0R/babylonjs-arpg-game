import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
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
import { createGroundTexture, createNeonTexture, createWallTexture, rgba, shadeHex } from './textures';

// Визуальная часть зоны: пол, стены (тонкие инстансы), неон, пропсы.
// Полностью пересоздаётся при смене зоны и корректно освобождает ресурсы.
export class ZoneView {
  private readonly scene: Scene;
  private readonly assets: SharedAssets;
  private readonly root: TransformNode;
  private readonly mats: StandardMaterial[] = [];
  private readonly texs: DynamicTexture[] = [];
  private readonly propMatCache = new Map<string, StandardMaterial>();
  private readonly signs: { mesh: Mesh; phase: number }[] = [];
  private time = 0;

  constructor(scene: Scene, assets: SharedAssets, zone: GenZone) {
    this.scene = scene;
    this.assets = assets;
    this.root = new TransformNode(`zone_${zone.seed}`, scene);
    const theme = THEMES[zone.theme];
    this.buildGround(zone, theme);
    this.buildWalls(zone, theme);
    for (const p of zone.props) this.buildProp(p, theme);
  }

  update(dt: number): void {
    this.time += dt;
    for (const s of this.signs) {
      const flicker = Math.sin(this.time * 11 + s.phase) > 0.93 ? 0.45 : 1;
      const mat = s.mesh.material as StandardMaterial | null;
      if (mat) mat.alpha = 0.9 * flicker;
    }
  }

  dispose(): void {
    this.root.dispose(false, false);
    for (const m of this.mats) m.dispose();
    for (const t of this.texs) t.dispose();
    for (const m of this.propMatCache.values()) m.dispose();
    this.mats.length = 0;
    this.texs.length = 0;
    this.propMatCache.clear();
    this.signs.length = 0;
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
    return m;
  }

  private cyl(parent: TransformNode, name: string, h: number, dTop: number, dBottom: number, x: number, y: number, z: number, mat: StandardMaterial, tess = 10): Mesh {
    const m = MeshBuilder.CreateCylinder(name, { height: h, diameterTop: dTop, diameterBottom: dBottom, tessellation: tess }, this.scene);
    m.parent = parent;
    m.position.set(x, y, z);
    m.material = mat;
    m.isPickable = false;
    return m;
  }

  private sph(parent: TransformNode, name: string, dia: number, x: number, y: number, z: number, mat: StandardMaterial, seg = 10): Mesh {
    const m = MeshBuilder.CreateSphere(name, { diameter: dia, segments: seg }, this.scene);
    m.parent = parent;
    m.position.set(x, y, z);
    m.material = mat;
    m.isPickable = false;
    return m;
  }

  private glowPool(parent: TransformNode, x: number, z: number, size: number, color: string, alpha = 0.3): void {
    const plane = MeshBuilder.CreatePlane('glowpool', { size }, this.scene);
    plane.parent = parent;
    plane.rotation.x = Math.PI / 2;
    plane.position.set(x, 0.045, z);
    plane.material = this.additiveMat(color, alpha, this.assets.glowTex);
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

  private buildGround(zone: GenZone, theme: ZoneTheme): void {
    const worldW = zone.gridW * CELL_SIZE;
    const worldH = zone.gridH * CELL_SIZE;
    const groundTex = createGroundTexture(this.scene, zone, theme);
    groundTex.anisotropicFilteringLevel = 4;
    this.texs.push(groundTex);

    const ground = MeshBuilder.CreateGround('ground', { width: worldW, height: worldH, subdivisions: 1 }, this.scene);
    ground.parent = this.root;
    ground.position.set(worldW / 2, 0, worldH / 2);
    const mat = this.own(new StandardMaterial('ground_mat', this.scene));
    mat.diffuseTexture = groundTex;
    mat.emissiveTexture = groundTex;
    mat.emissiveColor = new Color3(0.26, 0.26, 0.28);
    mat.specularColor = new Color3(0.22, 0.24, 0.3);
    mat.specularPower = 42;
    ground.material = mat;
    ground.isPickable = false;

    // Тёмная бездна под картой (чтобы фон не просвечивал).
    const abyss = MeshBuilder.CreateGround('abyss', { width: worldW + 180, height: worldH + 180, subdivisions: 1 }, this.scene);
    abyss.parent = this.root;
    abyss.position.set(worldW / 2, -0.25, worldH / 2);
    const abyssMat = this.propMat('#05070b');
    abyssMat.specularColor = Color3.Black();
    abyss.material = abyssMat;
    abyss.isPickable = false;
  }

  private buildWalls(zone: GenZone, theme: ZoneTheme): void {
    const wallTex = createWallTexture(this.scene, theme);
    this.texs.push(wallTex);
    const wallMat = this.own(new StandardMaterial('wall_mat', this.scene));
    wallMat.diffuseTexture = wallTex;
    wallMat.emissiveTexture = wallTex;
    wallMat.emissiveColor = new Color3(0.22, 0.22, 0.24);
    wallMat.specularColor = new Color3(0.12, 0.13, 0.16);
    wallMat.specularPower = 22;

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
    const colors = ['#5a1f24', '#1f3350', '#3a3f47', '#6b5a1c', '#23262b'];
    const body = this.propMat(colors[variant % colors.length]);
    const dark = this.propMat('#0e1014');
    const glass = this.propMat('#16222e', 0.25);
    this.groundShadow(node, 0, 0, 2.6, 4.6);
    this.box(node, 'car_body', 1.9, 0.5, 3.8, 0, 0.55, 0, body);
    this.box(node, 'car_hood', 1.82, 0.16, 1.0, 0, 0.85, 1.3, body);
    this.box(node, 'car_cabin', 1.62, 0.52, 1.9, 0, 1.06, -0.25, body);
    this.box(node, 'car_glass', 1.64, 0.34, 1.56, 0, 1.1, -0.25, glass);
    this.box(node, 'car_lightF', 1.5, 0.1, 0.08, 0, 0.72, 1.92, this.propMat('#dff3ff', 2));
    this.box(node, 'car_lightB', 1.5, 0.1, 0.08, 0, 0.72, -1.92, this.propMat('#ff3344', 1.6));
    this.box(node, 'car_underglow', 1.5, 0.04, 3.2, 0, 0.26, 0, this.propMat(accent, 1.4));
    for (const sx of [-1, 1]) {
      for (const sz of [-1.25, 1.25]) {
        const w = this.cyl(node, 'car_wheel', 0.26, 0.64, 0.64, sx * 0.95, 0.34, sz, dark, 12);
        w.rotation.z = Math.PI / 2;
      }
    }
    this.glowPool(node, 0, 1.4, 3.4, accent, 0.18);
  }

  private buildStreetlight(node: TransformNode, accent: string): void {
    const metal = this.propMat('#262b33');
    const warm = this.propMat('#ffd9a0', 2.2);
    this.groundShadow(node, 0, 0, 0.8, 0.8);
    this.cyl(node, 'pole', 4.3, 0.13, 0.2, 0, 2.15, 0, metal);
    this.box(node, 'arm', 0.12, 0.12, 1.3, 0, 4.22, 0.6, metal);
    this.box(node, 'lamp', 0.55, 0.14, 0.34, 0, 4.15, 1.2, warm);
    this.glowPool(node, 0, 1.2, 6.5, '#ffcf8a', 0.3);
    this.glowPool(node, 0, 1.2, 2.4, '#ffe6b8', 0.25);
  }

  private buildSign(node: TransformNode, variant: number, theme: ZoneTheme): void {
    const text = theme.neonTexts[variant % theme.neonTexts.length];
    const color = theme.accentColors[variant % theme.accentColors.length];
    const frame = this.propMat('#14181f');
    this.groundShadow(node, 0, 0, 1.6, 0.7);
    this.box(node, 'sign_base', 1.0, 0.22, 0.5, 0, 0.11, 0, frame);
    this.box(node, 'sign_post', 0.24, 0.55, 0.24, 0, 0.5, 0, frame);
    this.box(node, 'sign_frame', 2.5, 1.05, 0.16, 0, 1.85, 0, frame);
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
    plane.position.set(0, 1.85, 0.095);
    plane.material = mat;
    plane.isPickable = false;
    this.signs.push({ mesh: plane, phase: variant * 2.3 });
    const back = plane.clone('sign_face_back');
    if (back) {
      back.parent = node;
      back.position.set(0, 1.85, -0.095);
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

export interface PortalVisual {
  root: TransformNode;
  update(dt: number): void;
  dispose(): void;
}

export function createPortalVisual(scene: Scene, assets: SharedAssets, x: number, z: number, color: string): PortalVisual {
  const root = new TransformNode('portal_visual', scene);
  root.position.set(x, 0, z);
  const mats: StandardMaterial[] = [];
  const texs: DynamicTexture[] = [];

  const ringMat = new StandardMaterial('portal_ring_mat', scene);
  ringMat.diffuseColor = Color3.Black();
  ringMat.specularColor = Color3.Black();
  ringMat.emissiveColor = Color3.FromHexString(color).scale(1.8);
  ringMat.disableLighting = true;
  mats.push(ringMat);

  const ring = MeshBuilder.CreateTorus('portal_ring', { diameter: 3.3, thickness: 0.22, tessellation: 32 }, scene);
  ring.parent = root;
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 2.0;
  ring.material = ringMat;
  ring.isPickable = false;

  const ring2 = MeshBuilder.CreateTorus('portal_ring2', { diameter: 2.5, thickness: 0.1, tessellation: 24 }, scene);
  ring2.parent = root;
  ring2.rotation.x = Math.PI / 2;
  ring2.position.y = 2.0;
  ring2.material = ringMat;
  ring2.isPickable = false;

  const swirlMat = assets.additiveMaterial('portal_swirl_mat', color, 0.95, assets.glowTex);
  mats.push(swirlMat);
  const swirl = MeshBuilder.CreatePlane('portal_swirl', { size: 3.0 }, scene);
  swirl.parent = root;
  swirl.position.set(0, 2.0, 0.02);
  swirl.material = swirlMat;
  swirl.isPickable = false;

  const swirl2Mat = assets.additiveMaterial('portal_swirl2_mat', '#ffffff', 0.7, assets.ringTex);
  mats.push(swirl2Mat);
  const swirl2 = MeshBuilder.CreatePlane('portal_swirl2', { size: 2.4 }, scene);
  swirl2.parent = root;
  swirl2.position.set(0, 2.0, 0.04);
  swirl2.material = swirl2Mat;
  swirl2.isPickable = false;

  const poolMat = assets.additiveMaterial('portal_pool_mat', color, 0.55, assets.ringTex);
  mats.push(poolMat);
  const pool = MeshBuilder.CreatePlane('portal_pool', { size: 6.2 }, scene);
  pool.parent = root;
  pool.rotation.x = Math.PI / 2;
  pool.position.y = 0.06;
  pool.material = poolMat;
  pool.isPickable = false;

  for (const side of [-1, 1]) {
    const postMat = new StandardMaterial(`portal_post_${side}`, scene);
    postMat.diffuseColor = Color3.FromHexString('#1a1f29');
    postMat.emissiveColor = Color3.FromHexString(color).scale(0.25);
    postMat.specularColor = new Color3(0.3, 0.3, 0.35);
    mats.push(postMat);
    const post = MeshBuilder.CreateBox(`portal_post_${side}`, { width: 0.42, height: 4.2, depth: 0.42 }, scene);
    post.parent = root;
    post.position.set(side * 1.85, 2.1, 0);
    post.material = postMat;
    post.isPickable = false;
    const cap = MeshBuilder.CreateBox(`portal_cap_${side}`, { width: 0.3, height: 0.14, depth: 0.5 }, scene);
    cap.parent = root;
    cap.position.set(side * 1.85, 4.05, 0);
    cap.material = ringMat;
    cap.isPickable = false;
  }

  let t = 0;
  return {
    root,
    update(dt: number) {
      t += dt;
      swirl.rotation.z -= dt * 1.4;
      swirl2.rotation.z += dt * 2.2;
      const pulse = 1 + Math.sin(t * 2.1) * 0.06;
      swirl.scaling.set(pulse, pulse, 1);
      swirl2.scaling.set(2 - pulse, 2 - pulse, 1);
      ring2.rotation.z += dt * 0.6;
      pool.scaling.set(1 + Math.sin(t * 1.7) * 0.05, 1 + Math.sin(t * 1.7) * 0.05, 1);
      swirlMat.alpha = 0.75 + Math.sin(t * 3.3) * 0.15;
    },
    dispose() {
      root.dispose(false, false);
      for (const m of mats) m.dispose();
      for (const tx of texs) tx.dispose();
    },
  };
}
