import {
  Color3,
  FresnelParameters,
  type AnimationGroup,
  type Material,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import type { ClassPalette } from '../content/classes';
import type { CharacterAnimationKey } from '../content/skins';
import type { SharedAssets } from './textures';
import type { CharacterVisual, LitMaterial, SkinManager } from './skins';

export type CharacterStyle = 'heavy' | 'robed' | 'cloaked' | 'armored' | 'humanoid' | 'hound' | 'cultist' | 'brute' | 'boss' | 'minion';
export type WeaponVisual = 'hammer' | 'blade' | 'rifle' | 'focus' | 'gauntlets' | 'enemy' | 'boss' | 'none';

export interface CharacterOpts {
  style: CharacterStyle;
  palette: ClassPalette;
  weapon?: WeaponVisual;
  weaponColor?: string;
  scale?: number;
  softBlob?: boolean;
  /** Ключ скина: `class:breacher`, `enemy:hound`, `npc:marra`. */
  skinKey?: string;
}

interface MatOpts {
  emissive?: string;
  emissiveStrength?: number;
  metal?: boolean;
  fresnel?: string;
  fresnelBias?: number;
  fresnelPower?: number;
  flat?: boolean;
}

function makeMat(scene: Scene, name: string, hex: string, opts: MatOpts = {}): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.FromHexString(hex);
  m.specularColor = opts.metal ? new Color3(0.55, 0.56, 0.62) : new Color3(0.14, 0.14, 0.17);
  m.specularPower = opts.metal ? 48 : 24;
  if (opts.emissive) {
    m.emissiveColor = Color3.FromHexString(opts.emissive).scale(opts.emissiveStrength ?? 1);
    m.diffuseColor = Color3.FromHexString(hex).scale(0.4);
  } else if (opts.flat) {
    m.emissiveColor = Color3.FromHexString(hex).scale(0.35);
  } else {
    // Мягкая самоподсветка, чтобы силуэт читался в тёмных зонах.
    m.emissiveColor = Color3.FromHexString(hex).scale(0.14);
  }
  if (opts.fresnel) {
    const fp = new FresnelParameters();
    fp.isEnabled = true;
    fp.bias = opts.fresnelBias ?? 0.06;
    fp.power = opts.fresnelPower ?? 2.8;
    fp.leftColor = Color3.FromHexString(opts.fresnel).scale(0.55);
    fp.rightColor = Color3.Black();
    m.emissiveFresnelParameters = fp;
  }
  return m;
}

function box(parent: TransformNode, scene: Scene, name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat: StandardMaterial): Mesh {
  const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
  m.parent = parent;
  m.position.set(x, y, z);
  m.material = mat;
  m.isPickable = false;
  return m;
}

function sphere(parent: TransformNode, scene: Scene, name: string, diameter: number, x: number, y: number, z: number, mat: StandardMaterial, seg = 10): Mesh {
  const m = MeshBuilder.CreateSphere(name, { diameter, segments: seg }, scene);
  m.parent = parent;
  m.position.set(x, y, z);
  m.material = mat;
  m.isPickable = false;
  return m;
}

function cyl(parent: TransformNode, scene: Scene, name: string, h: number, dTop: number, dBottom: number, x: number, y: number, z: number, mat: StandardMaterial, tess = 10): Mesh {
  const m = MeshBuilder.CreateCylinder(name, { height: h, diameterTop: dTop, diameterBottom: dBottom, tessellation: tess }, scene);
  m.parent = parent;
  m.position.set(x, y, z);
  m.material = mat;
  m.isPickable = false;
  return m;
}

function capsule(parent: TransformNode, scene: Scene, name: string, radius: number, height: number, x: number, y: number, z: number, mat: StandardMaterial, tess = 8): Mesh {
  const m = MeshBuilder.CreateCapsule(name, { radius, height, tessellation: tess, subdivisions: 2, capSubdivisions: 2 }, scene);
  m.parent = parent;
  m.position.set(x, y, z);
  m.material = mat;
  m.isPickable = false;
  return m;
}

function torus(parent: TransformNode, scene: Scene, name: string, diameter: number, thickness: number, x: number, y: number, z: number, mat: StandardMaterial, tess = 20): Mesh {
  const m = MeshBuilder.CreateTorus(name, { diameter, thickness, tessellation: tess }, scene);
  m.parent = parent;
  m.position.set(x, y, z);
  m.material = mat;
  m.isPickable = false;
  return m;
}

function cone(parent: TransformNode, scene: Scene, name: string, h: number, dBase: number, x: number, y: number, z: number, mat: StandardMaterial, tess = 8): Mesh {
  const m = MeshBuilder.CreateCylinder(name, { height: h, diameterTop: 0.01, diameterBottom: dBase, tessellation: tess }, scene);
  m.parent = parent;
  m.position.set(x, y, z);
  m.material = mat;
  m.isPickable = false;
  return m;
}

interface SpinItem {
  node: TransformNode;
  axis: 'x' | 'y' | 'z';
  speed: number;
}

export class CharacterModel {
  readonly root: TransformNode;
  rig!: TransformNode;
  moving = 0;
  height: number;

  private readonly scene: Scene;
  private readonly assets: SharedAssets;
  private opts: CharacterOpts;
  private readonly modelName: string;
  private readonly skin?: SkinManager;
  private readonly mats: Material[] = [];
  private readonly flashMats: { mat: LitMaterial; base: Color3 }[] = [];
  private readonly pulseMats: { mat: LitMaterial; base: Color3; amp: number; speed: number; phase: number }[] = [];
  private readonly spinners: SpinItem[] = [];
  private arms!: { l: TransformNode; r: TransformNode };
  private legs!: { l: TransformNode; r: TransformNode; bl?: TransformNode; br?: TransformNode };
  private head?: TransformNode;
  private cape?: Mesh;
  private blobMesh: Mesh | null = null;
  private modelVisual: CharacterVisual | null = null;
  private visualKind: 'procedural' | 'model' = 'procedural';
  private animByKey: Partial<Record<CharacterAnimationKey, AnimationGroup>> = {};
  private animCurrent: CharacterAnimationKey | '' = '';
  private capeBaseX = 0;
  private hunch = 0;
  private baseArmLX = 0;
  private baseArmRX = 0;
  private baseArmLZ = 0;
  private baseArmRZ = 0;
  private walkPhase = 0;
  private attackT = 0;
  private castT = 0;
  private flashT = 0;
  private idleSeed = Math.random() * 10;
  private idleT = 0;

  constructor(scene: Scene, assets: SharedAssets, opts: CharacterOpts, name = 'chr', skin?: SkinManager) {
    this.scene = scene;
    this.assets = assets;
    this.opts = opts;
    this.modelName = name;
    this.skin = skin;
    this.height = 1.9 * (opts.scale ?? 1);
    this.root = new TransformNode(`${name}_root`, scene);
    this.buildVisual();
  }

  /** Пересоздаёт визуал на месте (например, после смены темы/скина). */
  rebuild(update?: Partial<CharacterOpts>): void {
    if (update) this.opts = { ...this.opts, ...update };
    this.buildVisual();
  }

  private buildVisual(): void {
    const { scene, opts, modelName: name, assets } = this;
    this.clearVisual();
    const scale = opts.scale ?? 1;
    this.root.scaling.setAll(scale);

    // Мягкая тень-пятно под персонажем.
    const blobSize = opts.softBlob ? (opts.style === 'hound' ? 1.5 : 1.25) : 2.0;
    const blob = MeshBuilder.CreatePlane(`${name}_blob`, { size: blobSize }, scene);
    blob.parent = this.root;
    blob.rotation.x = Math.PI / 2;
    blob.position.y = opts.softBlob ? 0.035 : 0.03;
    blob.material = opts.softBlob ? assets.blobSoftMat : assets.blobMat;
    blob.isPickable = false;
    this.blobMesh = blob;

    this.rig = new TransformNode(`${name}_rig`, scene);
    this.rig.parent = this.root;
    this.arms = { l: new TransformNode(`${name}_armL`, scene), r: new TransformNode(`${name}_armR`, scene) };
    this.legs = { l: new TransformNode(`${name}_legL`, scene), r: new TransformNode(`${name}_legR`, scene) };
    this.arms.l.parent = this.rig;
    this.arms.r.parent = this.rig;
    this.legs.l.parent = this.rig;
    this.legs.r.parent = this.rig;

    // Внешняя тема может подменить модель на GLB из Blender.
    const visual = this.skin?.createCharacterVisual(
      {
        skinKey: opts.skinKey,
        style: opts.style,
        palette: opts.palette,
        weaponColor: opts.weaponColor,
        name,
      },
      this.rig,
    );
    if (visual) {
      this.visualKind = 'model';
      this.modelVisual = visual;
      this.mats.push(...visual.materials);
      this.flashMats.push(...visual.flashMats);
      this.pulseMats.push(...visual.pulseMats);
      this.animByKey = visual.animations;
      this.height = visual.height * scale;
      return;
    }

    this.visualKind = 'procedural';
    const p = opts.palette;
    const weaponColor = opts.weaponColor ?? p.accent;
    const body = this.reg(makeMat(scene, `${name}_body`, p.body, { fresnel: p.accent, fresnelBias: 0.07, fresnelPower: 2.6 }));
    const dark = this.reg(makeMat(scene, `${name}_dark`, p.bodyDark, { fresnel: p.accent, fresnelBias: 0.04, fresnelPower: 3.2 }));
    const accent = this.reg(makeMat(scene, `${name}_accent`, p.accent, { emissive: p.accent, emissiveStrength: 1.9 }));
    const skin = this.reg(makeMat(scene, `${name}_skin`, p.skin, { fresnel: p.accent, fresnelBias: 0.02, fresnelPower: 3.4 }));
    const metal = this.reg(makeMat(scene, `${name}_metal`, p.metal, { metal: true, fresnel: p.accent, fresnelBias: 0.06, fresnelPower: 2.4 }));
    const eye = this.reg(makeMat(scene, `${name}_eye`, p.eye, { emissive: p.eye, emissiveStrength: 3.2 }));
    const cloakMat = this.reg(makeMat(scene, `${name}_cloak`, p.cloak ?? p.bodyDark, { fresnel: p.accent, fresnelBias: 0.05, fresnelPower: 3 }));
    for (const m of [body, dark, metal, skin, cloakMat]) this.flashMats.push({ mat: m, base: m.emissiveColor.clone() });
    this.pulseMats.push({ mat: accent, base: accent.emissiveColor.clone(), amp: 0.22, speed: 2.6, phase: this.idleSeed });
    this.pulseMats.push({ mat: eye, base: eye.emissiveColor.clone(), amp: 0.15, speed: 3.4, phase: this.idleSeed + 1.2 });

    const ctx: BuildCtx = { scene, rig: this.rig, body, dark, accent, skin, metal, eye, cloak: cloakMat, weaponColor, p, detail: true };
    let height = 1.9;
    if (opts.style === 'hound') {
      height = 1.3;
      this.buildHound(ctx);
    } else {
      height = this.buildHumanoid(ctx, opts);
    }
    this.height = height * scale;
    this.baseArmLX = this.arms.l.rotation.x;
    this.baseArmRX = this.arms.r.rotation.x;
    this.baseArmLZ = this.arms.l.rotation.z;
    this.baseArmRZ = this.arms.r.rotation.z;
    if (this.cape) this.capeBaseX = this.cape.rotation.x;
  }

  private clearVisual(): void {
    const ownedByVisual = this.modelVisual !== null;
    if (this.modelVisual) {
      this.modelVisual.dispose();
      this.modelVisual = null;
    }
    if (this.rig) this.rig.dispose(false, false);
    if (this.blobMesh) {
      this.blobMesh.dispose();
      this.blobMesh = null;
    }
    if (!ownedByVisual) for (const m of this.mats) m.dispose();
    this.mats.length = 0;
    this.flashMats.length = 0;
    this.pulseMats.length = 0;
    this.spinners.length = 0;
    this.animByKey = {};
    this.animCurrent = '';
    this.head = undefined;
    this.cape = undefined;
    this.visualKind = 'procedural';
    this.hunch = 0;
    this.capeBaseX = 0;
    this.baseArmLX = 0;
    this.baseArmRX = 0;
    this.baseArmLZ = 0;
    this.baseArmRZ = 0;
  }

  private reg(m: StandardMaterial): StandardMaterial {
    this.mats.push(m);
    return m;
  }

  private glowMat(name: string, color: string, strength: number): StandardMaterial {
    const m = this.reg(makeMat(this.scene, name, color, { emissive: color, emissiveStrength: strength }));
    this.pulseMats.push({ mat: m, base: m.emissiveColor.clone(), amp: 0.2, speed: 3.2, phase: this.idleSeed });
    return m;
  }

  // ─────────────────────────── Человекоид ───────────────────────────

  private buildHumanoid(c: BuildCtx, opts: CharacterOpts): number {
    const { scene: s, rig, body, dark, accent, metal, skin, eye, p } = c;
    const style = opts.style;
    const bulky = style === 'heavy' || style === 'brute' || style === 'boss';
    const robed = style === 'robed' || style === 'cultist' || style === 'minion';
    const longCoat = style === 'cloaked';
    const heavyArmor = style === 'heavy' || style === 'brute' || style === 'boss';
    const detail = style !== 'minion' && style !== 'humanoid';
    const tw = bulky ? 0.72 : style === 'minion' ? 0.44 : 0.6;
    const td = bulky ? 0.42 : style === 'minion' ? 0.32 : 0.35;
    const shoulderW = bulky ? 0.42 : style === 'minion' ? 0.26 : 0.35;

    if (style === 'humanoid') this.hunch = 0.18;
    if (style === 'minion') this.hunch = 0.3;
    if (style === 'cultist') this.hunch = 0.06;

    // Таз, пояс и подсумки.
    const pelvis = cyl(rig, s, 'pelvis', 0.26, tw * 0.78, tw * 0.66, 0, 0.92, 0, dark, 10);
    pelvis.scaling.z = 0.74;
    const belt = cyl(rig, s, 'belt', 0.1, tw * 0.86, tw * 0.86, 0, 0.98, 0, metal, 12);
    belt.scaling.z = 0.74;
    box(rig, s, 'buckle', 0.15, 0.11, 0.07, 0, 0.98, td * 0.42 + 0.04, accent);
    if (detail && !robed) {
      box(rig, s, 'pouchL', 0.13, 0.15, 0.1, -tw * 0.4, 0.9, 0.12, dark).rotation.y = 0.3;
      box(rig, s, 'pouchR', 0.13, 0.15, 0.1, tw * 0.4, 0.9, 0.12, dark).rotation.y = -0.3;
    }

    // Ноги или мантия.
    if (!robed) {
      const thighMat = style === 'heavy' || style === 'brute' || style === 'boss' ? dark : body;
      const makeLeg = (side: -1 | 1, node: TransformNode) => {
        node.position.set(side * 0.15, 0.88, 0);
        capsule(node, s, 'thigh', 0.105, 0.44, 0, -0.2, 0, thighMat);
        sphere(node, s, 'knee', 0.19, 0, -0.43, 0.02, metal, 8);
        capsule(node, s, 'shin', 0.088, 0.42, 0, -0.62, 0, body);
        // Поножи/щиток голени.
        if (heavyArmor || detail) {
          const shinGuard = box(node, s, 'shin_guard', 0.17, 0.3, 0.07, 0, -0.61, 0.1, metal);
          shinGuard.rotation.x = -0.04;
        }
        box(node, s, 'boot', 0.2, 0.16, 0.34, 0, -0.81, 0.06, dark);
        box(node, s, 'boot_cap', 0.21, 0.12, 0.14, 0, -0.83, 0.2, metal);
        const ankle = box(node, s, 'ankle_glow', 0.215, 0.035, 0.2, 0, -0.74, 0.02, accent);
        ankle.rotation.x = 0.02;
      };
      makeLeg(-1, this.legs.l);
      makeLeg(1, this.legs.r);
      if (longCoat) {
        // Полы плаща-пальто.
        const tailL = box(rig, s, 'coatL', 0.26, 0.74, 0.07, -0.19, 0.6, -0.17, c.cloak);
        tailL.rotation.x = 0.08;
        tailL.rotation.z = 0.05;
        const tailR = box(rig, s, 'coatR', 0.26, 0.74, 0.07, 0.19, 0.6, -0.17, c.cloak);
        tailR.rotation.x = 0.08;
        tailR.rotation.z = -0.05;
        box(rig, s, 'coat_trimL', 0.025, 0.68, 0.085, -0.32, 0.6, -0.17, accent).rotation.z = 0.05;
        box(rig, s, 'coat_trimR', 0.025, 0.68, 0.085, 0.32, 0.6, -0.17, accent).rotation.z = -0.05;
      }
    } else {
      // Мантия: расширяющийся книзу конус + передняя вставка.
      const skirt = cyl(rig, s, 'robe_skirt', 0.86, tw * 0.74, tw * 1.02, 0, 0.54, 0, style === 'cultist' ? dark : c.cloak, 12);
      skirt.scaling.z = 0.82;
      const tabard = box(rig, s, 'tabard', tw * 0.36, 0.72, 0.05, 0, 0.54, tw * 0.48, body);
      tabard.rotation.x = 0.03;
      box(rig, s, 'tabard_trim', 0.035, 0.66, 0.06, 0, 0.54, tw * 0.5, accent);
      sphere(rig, s, 'bootTipL', 0.2, -0.17, 0.08, 0.2, metal, 8).scaling.set(1, 0.7, 1.6);
      sphere(rig, s, 'bootTipR', 0.2, 0.17, 0.08, 0.2, metal, 8).scaling.set(1, 0.7, 1.6);
      if (style === 'cultist') {
        // Культист: потрёпанная мантия и пояс с черепом-амулетом.
        box(rig, s, 'collar', tw * 0.9, 0.16, td * 0.9, 0, 0.99, 0, dark).scaling.z = 0.8;
        sphere(rig, s, 'bone_amulet', 0.13, 0, 1.32, td * 0.42 + 0.05, metal, 8);
      }
    }

    // Торс.
    const torso = cyl(rig, s, 'torso', bulky ? 0.68 : 0.66, tw * 1.02, tw * 0.74, 0, 1.3, 0, body, 12);
    torso.scaling.z = bulky ? 0.78 : 0.74;

    if (heavyArmor) {
      // Нагрудник, воротник и рёбра брони.
      const chest = box(rig, s, 'chest_plate', tw * 0.8, 0.34, 0.14, 0, 1.4, td * 0.34, metal);
      chest.rotation.x = -0.1;
      const chestLow = box(rig, s, 'chest_plate2', tw * 0.68, 0.2, 0.1, 0, 1.16, td * 0.34, metal);
      chestLow.rotation.x = 0.06;
      box(rig, s, 'collar_plate', tw * 0.56, 0.14, 0.34, 0, 1.62, 0.02, metal).rotation.x = 0.25;
      const core = sphere(rig, s, 'chest_core', 0.14, 0, 1.38, td * 0.42 + 0.06, accent, 10);
      core.scaling.z = 0.55;
      torus(rig, s, 'core_ring', 0.24, 0.03, 0, 1.38, td * 0.42 + 0.04, accent, 16).rotation.x = Math.PI / 2;
      if (style === 'heavy' || style === 'boss') {
        box(rig, s, 'abs_glow', 0.06, 0.24, 0.04, 0, 1.14, td * 0.4 + 0.04, accent);
      }
      if (style === 'boss') {
        // Ребристый «демонический» доспех.
        for (const side of [-1, 1]) {
          const rib = box(rig, s, 'rib', 0.08, 0.44, 0.1, side * 0.22, 1.28, td * 0.34 + 0.04, dark);
          rib.rotation.z = side * 0.35;
        }
        const bellyCore = sphere(rig, s, 'belly_core', 0.26, 0, 1.04, td * 0.38, accent, 10);
        bellyCore.scaling.z = 0.6;
      }
    } else if (style === 'robed') {
      // Техно-мантия: вертикальные световые линии и наплечная пелерина.
      box(rig, s, 'torso_line_l', 0.03, 0.5, 0.035, -0.09, 1.3, td * 0.4, accent);
      box(rig, s, 'torso_line_r', 0.03, 0.5, 0.035, 0.09, 1.3, td * 0.4, accent);
      const mantle = cyl(rig, s, 'mantle', 0.26, tw * 0.7, tw * 1.18, 0, 1.5, 0, dark, 12);
      mantle.scaling.z = 0.8;
      torus(rig, s, 'mantle_trim', tw * 1.12, 0.035, 0, 1.38, 0, accent, 20).rotation.x = Math.PI / 2;
    } else if (style === 'cloaked') {
      // Разгрузочный ремень и светящийся контейнер.
      const strapL = box(rig, s, 'strapL', 0.06, 0.68, 0.04, 0, 1.3, td * 0.38, dark);
      strapL.rotation.z = 0.6;
      const strapR = box(rig, s, 'strapR', 0.06, 0.68, 0.04, 0, 1.3, td * 0.37, dark);
      strapR.rotation.z = -0.6;
      box(rig, s, 'chest_pack', 0.2, 0.26, 0.1, -0.16, 1.24, td * 0.38 + 0.04, metal);
      box(rig, s, 'chest_pack_glow', 0.07, 0.16, 0.03, -0.16, 1.24, td * 0.38 + 0.1, accent);
      torus(rig, s, 'harness_ring', 0.18, 0.025, 0, 1.36, td * 0.4, metal, 14).rotation.x = Math.PI / 2;
    } else if (style === 'armored') {
      // Светлая броня Стража: нагрудник, перевязь и чётки.
      const plate = box(rig, s, 'chest_plate', tw * 0.74, 0.32, 0.11, 0, 1.4, td * 0.36, metal);
      plate.rotation.x = -0.08;
      box(rig, s, 'chest_plate2', tw * 0.6, 0.18, 0.09, 0, 1.17, td * 0.34, metal);
      const sash = box(rig, s, 'sash', 0.16, 0.8, 0.05, 0.1, 1.14, td * 0.37, accent);
      sash.rotation.z = 0.5;
      sphere(rig, s, 'chest_sun', 0.16, 0, 1.34, td * 0.42 + 0.04, accent, 10).scaling.z = 0.5;
      for (let i = 0; i < 7; i++) {
        const a = -1.0 + i * 0.33;
        sphere(rig, s, 'bead', 0.065, Math.sin(a) * 0.26, 1.54 - Math.cos(a) * 0.08, 0.19 + Math.cos(a) * 0.05, accent, 6);
      }
    } else {
      // Порченый / отродье: рваные ремни и светящиеся наросты.
      box(rig, s, 'rag', 0.3, 0.4, 0.04, 0.12, 1.2, td * 0.38, dark).rotation.z = 0.2;
      for (let i = 0; i < 3; i++) {
        sphere(rig, s, 'spine_glow', 0.1, (i - 1) * 0.1, 1.5 - i * 0.06, -td * 0.42, accent, 6);
      }
    }

    // Плечи и руки.
    for (const side of [-1, 1] as const) {
      const armNode = side === -1 ? this.arms.l : this.arms.r;
      armNode.position.set(side * (shoulderW + 0.05), 1.5, 0);
      armNode.rotation.z = side * 0.09;
      if (heavyArmor) {
        // Многослойные наплечники.
        const pauldron = box(rig, s, 'pauldron', bulky ? 0.3 : 0.25, 0.2, bulky ? 0.44 : 0.36, side * (shoulderW + 0.02), 1.58, 0, metal);
        pauldron.rotation.z = -side * 0.22;
        const pauldronTop = box(rig, s, 'pauldron_top', bulky ? 0.22 : 0.19, 0.12, bulky ? 0.36 : 0.3, side * (shoulderW + 0.09), 1.68, 0, metal);
        pauldronTop.rotation.z = -side * 0.5;
        box(rig, s, 'pauldron_trim', 0.06, 0.05, bulky ? 0.4 : 0.33, side * (shoulderW + 0.1), 1.62, 0, accent).rotation.z = -side * 0.35;
        if (style === 'boss' || style === 'brute') {
          const spike = cone(rig, s, 'pauldron_spike', 0.34, 0.13, side * (shoulderW + 0.14), 1.82, 0, side === -1 ? accent : dark, 6);
          spike.rotation.z = -side * 0.35;
        }
      } else if (style === 'armored') {
        // Лёгкий наплечник + обмотка.
        const pad = box(rig, s, 'pauldron_light', 0.2, 0.13, 0.32, side * (shoulderW + 0.02), 1.57, 0, metal);
        pad.rotation.z = -side * 0.2;
        box(rig, s, 'shoulder_wrap', 0.16, 0.12, 0.3, side * (shoulderW + 0.01), 1.52, 0, accent).rotation.z = -side * 0.05;
      } else {
        sphere(rig, s, 'shoulder', 0.22, side * shoulderW, 1.54, 0, style === 'robed' ? dark : body, 8);
      }

      capsule(armNode, s, 'upper_arm', 0.078, 0.32, 0, -0.16, 0, body);
      sphere(armNode, s, 'elbow', 0.16, 0, -0.33, 0, dark, 8);
      capsule(armNode, s, 'forearm', 0.07, 0.32, 0, -0.48, 0, body);
      // Наруч/перчатка.
      const glove = box(armNode, s, 'bracer', 0.17, 0.2, 0.18, 0, -0.58, 0.01, metal);
      glove.rotation.x = 0.02;
      box(armNode, s, 'bracer_trim', 0.175, 0.035, 0.185, 0, -0.52, 0.01, accent);
      box(armNode, s, 'hand', 0.15, 0.15, 0.17, 0, -0.7, 0.02, style === 'armored' ? skin : dark);
      if (style === 'armored') {
        box(armNode, s, 'wrap1', 0.185, 0.035, 0.19, 0, -0.42, 0.01, accent);
        box(armNode, s, 'wrap2', 0.185, 0.035, 0.19, 0, -0.46, 0.01, accent);
      }
    }

    // Шея и голова.
    cyl(rig, s, 'neck', 0.14, 0.15, 0.17, 0, 1.62, 0, dark, 8);
    const headNode = new TransformNode('head', s);
    headNode.parent = rig;
    headNode.position.set(0, 1.75, 0.02);
    this.head = headNode;
    this.buildHead(headNode, c, style);

    // Плащ за спиной.
    if (style === 'boss' || style === 'robed' || style === 'cloaked' || style === 'cultist' || style === 'armored') {
      const w = bulky ? 0.78 : 0.58;
      const h = style === 'boss' ? 1.15 : style === 'cloaked' ? 0.8 : 1.0;
      const capeMat = style === 'armored' ? c.cloak : c.cloak;
      const cape = box(rig, s, 'cape', w, h, 0.06, 0, 1.06 - (1.0 - h) * 0.4, -td * 0.42 - 0.1, capeMat);
      cape.rotation.x = -0.16;
      this.cape = cape;
      const trim = box(rig, s, 'cape_trim', w * 0.9, 0.05, 0.07, 0, 1.06 - h / 2 - 0.03, -td * 0.42 - 0.12, accent);
      trim.parent = cape;
      trim.position.set(0, -h / 2 + 0.02, -0.01);
    }

    // Оружие в правой руке.
    this.buildWeapon(c, opts.weapon ?? 'none', opts.weaponColor ?? p.accent);

    return style === 'minion' ? 1.25 : 1.92;
  }

  private buildHead(headNode: TransformNode, c: BuildCtx, style: CharacterStyle): void {
    const { scene: s, dark, metal, accent, eye, p } = c;
    const robed = style === 'robed' || style === 'cloaked' || style === 'cultist' || style === 'minion';
    const heavy = style === 'heavy' || style === 'armored' || style === 'brute' || style === 'boss';

    // Базовое лицо / череп.
    const faceMat = robed ? dark : c.skin;
    const face = sphere(headNode, s, 'face', 0.34, 0, 0, 0.02, faceMat, 12);
    face.scaling.set(0.94, 1.08, 0.95);
    box(headNode, s, 'jaw', 0.19, 0.12, 0.16, 0, -0.09, 0.1, robed ? dark : c.skin);

    if (style === 'heavy') {
      // Тяжёлый шлем с гребнем, нащёчниками и респиратором.
      const helm = sphere(headNode, s, 'helmet', 0.42, 0, 0.04, -0.01, metal, 12);
      helm.scaling.set(1, 1.05, 1.03);
      const brow = box(headNode, s, 'brow', 0.33, 0.08, 0.12, 0, 0.09, 0.15, metal);
      brow.rotation.x = 0.18;
      box(headNode, s, 'visor', 0.26, 0.055, 0.06, 0, 0.025, 0.175, eye);
      const crest = box(headNode, s, 'crest', 0.055, 0.17, 0.34, 0, 0.26, -0.02, accent);
      crest.rotation.x = -0.1;
      for (const side of [-1, 1]) {
        const cheek = box(headNode, s, 'cheek', 0.09, 0.17, 0.22, side * 0.16, -0.03, 0.05, metal);
        cheek.rotation.y = side * 0.18;
        const vent = cyl(headNode, s, 'vent', 0.2, 0.07, 0.07, side * 0.17, -0.02, -0.14, dark, 8);
        vent.rotation.x = 1.2;
      }
      box(headNode, s, 'respirator', 0.16, 0.11, 0.12, 0, -0.11, 0.15, dark);
      box(headNode, s, 'respirator_glow', 0.1, 0.03, 0.04, 0, -0.11, 0.215, accent);
    } else if (style === 'armored') {
      // Открытая голова с обручем-венцом и маской на нижней части лица.
      sphere(headNode, s, 'hair', 0.35, 0, 0.07, -0.04, dark, 10).scaling.set(0.98, 0.9, 1.0);
      const circlet = torus(headNode, s, 'circlet', 0.36, 0.035, 0, 0.09, 0, accent, 18);
      circlet.rotation.x = Math.PI / 2;
      sphere(headNode, s, 'circlet_gem', 0.07, 0, 0.11, 0.18, accent, 6);
      box(headNode, s, 'mask', 0.24, 0.14, 0.1, 0, -0.08, 0.13, dark);
      for (const side of [-1, 1]) {
        box(headNode, s, 'eye_glow', 0.075, 0.035, 0.03, side * 0.07, 0.03, 0.17, eye);
      }
    } else if (style === 'robed') {
      // Глубокий капюшон с пиком, визором и светящимся обручем.
      sphere(headNode, s, 'hood', 0.48, 0, 0.05, -0.05, c.cloak, 12).scaling.set(1, 1.08, 1.05);
      const tip = cyl(headNode, s, 'hood_tip', 0.34, 0.03, 0.34, 0, 0.25, -0.14, c.cloak, 8);
      tip.rotation.x = -0.65;
      sphere(headNode, s, 'face_shadow', 0.28, 0, 0.0, 0.06, dark, 10);
      box(headNode, s, 'visor', 0.22, 0.05, 0.06, 0, 0.02, 0.17, eye);
      const band = torus(headNode, s, 'hood_band', 0.4, 0.028, 0, 0.07, 0.02, accent, 20);
      band.rotation.x = Math.PI / 2 - 0.12;
      box(headNode, s, 'hood_pin', 0.05, 0.05, 0.05, 0, 0.07, 0.21, accent);
    } else if (style === 'cloaked' || style === 'cultist') {
      // Капюшон, маска и шарф.
      sphere(headNode, s, 'hood', 0.44, 0, 0.05, -0.05, c.cloak, 12).scaling.set(1, 1.06, 1.04);
      const tip = cyl(headNode, s, 'hood_tip', 0.28, 0.02, 0.3, 0, 0.2, -0.14, c.cloak, 8);
      tip.rotation.x = -0.7;
      sphere(headNode, s, 'face_shadow', 0.27, 0, 0, 0.05, dark, 10);
      box(headNode, s, 'mask', 0.21, 0.15, 0.1, 0, -0.07, 0.13, style === 'cultist' ? metal : dark);
      for (const side of [-1, 1]) {
        box(headNode, s, 'eye_glow', 0.07, 0.035, 0.03, side * 0.065, 0.03, 0.17, eye);
      }
      if (style === 'cultist') {
        box(headNode, s, 'mask_grill', 0.13, 0.025, 0.04, 0, -0.08, 0.19, accent);
        box(headNode, s, 'mask_grill2', 0.13, 0.025, 0.04, 0, -0.12, 0.19, accent);
      }
    } else if (style === 'brute') {
      // Глухой шлем с визором и дыхательной маской.
      const helm = sphere(headNode, s, 'helmet', 0.44, 0, 0.03, 0, metal, 12);
      helm.scaling.set(1, 1, 1.04);
      box(headNode, s, 'brow', 0.36, 0.09, 0.1, 0, 0.08, 0.16, metal);
      box(headNode, s, 'visor', 0.26, 0.06, 0.06, 0, 0.02, 0.185, eye);
      box(headNode, s, 'jaw_guard', 0.32, 0.14, 0.16, 0, -0.12, 0.1, dark);
      box(headNode, s, 'jaw_glow', 0.22, 0.03, 0.04, 0, -0.12, 0.19, accent);
    } else if (style === 'boss') {
      // Рогатый шлем Владыки Разлома.
      const helm = sphere(headNode, s, 'helm', 0.48, 0, 0.03, 0, dark, 12);
      helm.scaling.set(1, 1.05, 1);
      const faceplate = box(headNode, s, 'faceplate', 0.34, 0.3, 0.12, 0, 0.01, 0.14, metal);
      faceplate.rotation.x = -0.05;
      for (const side of [-1, 1]) {
        box(headNode, s, 'eye_glow', 0.09, 0.045, 0.04, side * 0.085, 0.05, 0.225, eye);
        const horn1 = cyl(headNode, s, 'horn1', 0.42, 0.14, 0.2, side * 0.25, 0.26, 0, dark, 8);
        horn1.rotation.z = -side * 0.55;
        horn1.rotation.x = -0.2;
        const horn2 = cyl(headNode, s, 'horn2', 0.44, 0.02, 0.14, side * 0.46, 0.48, 0.03, accent, 8);
        horn2.rotation.z = -side * 0.12;
        horn2.rotation.x = -0.35;
        const skull = sphere(headNode, s, 'skull_pauldron', 0.16, side * 0.16, -0.16, -0.12, metal, 8);
        void skull;
      }
      const crown = box(headNode, s, 'crown', 0.12, 0.2, 0.1, 0, 0.3, 0.06, accent);
      crown.rotation.x = -0.2;
      for (let i = 0; i < 3; i++) {
        const sp = cone(headNode, s, 'crown_spike', 0.22 - i * 0.04, 0.07, (i - 1) * 0.11, 0.34, -0.02, accent, 6);
        sp.rotation.x = -0.2;
      }
    } else if (style === 'minion') {
      // Головастый мелкий демон.
      const head = sphere(headNode, s, 'head_big', 0.44, 0, 0.04, 0.02, dark, 10);
      head.scaling.set(1, 0.95, 1.02);
      for (const side of [-1, 1]) {
        sphere(headNode, s, 'eye_big', 0.09, side * 0.11, 0.06, 0.19, eye, 8);
        const ear = cone(headNode, s, 'ear', 0.24, 0.1, side * 0.22, 0.16, 0, dark, 6);
        ear.rotation.z = -side * 1.0;
      }
      box(headNode, s, 'mouth', 0.2, 0.05, 0.06, 0, -0.12, 0.19, accent);
      for (let i = 0; i < 3; i++) {
        cone(headNode, s, 'tooth', 0.09, 0.045, (i - 1) * 0.07, -0.1, 0.22, metal, 5).rotation.x = Math.PI;
      }
    } else {
      // Порченый: изъязвлённое лицо, горящие глаза и разинутая пасть.
      sphere(headNode, s, 'head_lump', 0.16, 0.08, 0.12, -0.05, dark, 8);
      for (const side of [-1, 1]) {
        sphere(headNode, s, 'eye_glow', 0.075, side * 0.07, 0.035, 0.17, eye, 8);
      }
      box(headNode, s, 'mouth', 0.16, 0.055, 0.05, 0, -0.09, 0.165, dark);
      for (let i = 0; i < 4; i++) {
        cone(headNode, s, 'tooth', 0.07, 0.035, -0.06 + i * 0.04, -0.075, 0.19, accent, 5);
      }
      if (p.cloak) {
        box(headNode, s, 'hair_rag', 0.3, 0.1, 0.24, 0, 0.15, -0.04, dark).rotation.x = 0.1;
      }
    }
  }

  // ─────────────────────────── Оружие ───────────────────────────

  private buildWeapon(c: BuildCtx, weapon: WeaponVisual, weaponColor: string): void {
    if (weapon === 'none') return;
    const { scene: s, metal, dark, accent, p } = c;
    const wNode = new TransformNode('weapon', s);
    wNode.parent = this.arms.r;
    wNode.position.set(0, -0.74, 0.04);
    const glow = this.glowMat(`wmat_${weapon}`, weaponColor, 2.0);
    const steel = makeMat(s, 'blade_steel', '#c6d0de', { metal: true, flat: true });
    this.mats.push(steel);
    this.spinners.push({ node: wNode, axis: 'y', speed: 0 }); // placeholder, speed 0

    if (weapon === 'hammer') {
      const handle = cyl(wNode, s, 'haft', 1.12, 0.075, 0.085, 0, 0, 0.36, dark, 10);
      handle.rotation.x = Math.PI / 2;
      const grip = cyl(wNode, s, 'grip', 0.34, 0.1, 0.1, 0, 0, 0.06, metal, 10);
      grip.rotation.x = Math.PI / 2;
      for (let i = 0; i < 3; i++) {
        torus(wNode, s, 'grip_ring', 0.1, 0.022, 0, 0, 0.0 + i * 0.1, accent, 12).rotation.x = Math.PI / 2;
      }
      const head = cyl(wNode, s, 'hammer_head', 0.5, 0.36, 0.36, 0, 0, 0.92, metal, 10);
      head.rotation.z = Math.PI / 2;
      for (const side of [-1, 1]) {
        const cap = cyl(wNode, s, 'hammer_cap', 0.08, 0.38, 0.38, side * 0.27, 0, 0.92, dark, 10);
        cap.rotation.z = Math.PI / 2;
        const band = cyl(wNode, s, 'hammer_band', 0.045, 0.4, 0.4, side * 0.2, 0, 0.92, glow, 12);
        band.rotation.z = Math.PI / 2;
        const face = box(wNode, s, 'hammer_glow', 0.05, 0.14, 0.44, side * 0.3, 0, 0.92, glow);
        void face;
      }
      const core = box(wNode, s, 'hammer_runes', 0.16, 0.16, 0.08, 0, 0.2, 0.92, glow);
      void core;
      const pommel = sphere(wNode, s, 'pommel', 0.14, 0, 0, -0.2, glow, 8);
      void pommel;
    } else if (weapon === 'blade') {
      const hilt = cyl(wNode, s, 'hilt', 0.3, 0.06, 0.07, 0, 0, 0.12, dark, 8);
      hilt.rotation.x = Math.PI / 2;
      const guard = box(wNode, s, 'guard', 0.3, 0.08, 0.07, 0, 0, 0.3, metal);
      sphere(wNode, s, 'guard_gem', 0.09, 0, 0, 0.34, glow, 8);
      const blade = box(wNode, s, 'blade', 0.075, 0.16, 1.02, 0, 0, 0.82, steel);
      const tip = cyl(wNode, s, 'blade_tip', 0.2, 0.01, 0.16, 0, 0, 1.43, steel, 4);
      tip.rotation.x = Math.PI / 2;
      for (const side of [-1, 1]) {
        box(wNode, s, 'blade_edge', 0.028, 0.035, 0.98, side * 0.052, 0, 0.83, glow);
      }
      box(wNode, s, 'blade_spine', 0.03, 0.03, 0.86, 0, 0.08, 0.82, dark);
      void guard;
      void blade;
    } else if (weapon === 'rifle') {
      // Винтовка: ложе, ствольная коробка, ствол, прицел, магазин, энергоячейка.
      box(wNode, s, 'stock', 0.09, 0.18, 0.4, 0, -0.02, -0.08, dark);
      box(wNode, s, 'butt', 0.1, 0.22, 0.08, 0, -0.04, -0.3, dark);
      box(wNode, s, 'receiver', 0.11, 0.19, 0.74, 0, 0.01, 0.3, metal);
      const barrel = cyl(wNode, s, 'barrel', 0.62, 0.05, 0.06, 0, 0.03, 0.95, dark, 10);
      barrel.rotation.x = Math.PI / 2;
      const shroud = cyl(wNode, s, 'barrel_shroud', 0.34, 0.1, 0.1, 0, 0.03, 0.72, metal, 8);
      shroud.rotation.x = Math.PI / 2;
      const scope = cyl(wNode, s, 'scope', 0.36, 0.09, 0.09, 0, 0.16, 0.3, dark, 10);
      scope.rotation.x = Math.PI / 2;
      sphere(wNode, s, 'scope_lens', 0.08, 0, 0.16, 0.49, glow, 8);
      box(wNode, s, 'mag', 0.075, 0.24, 0.16, 0, -0.16, 0.2, dark).rotation.x = 0.15;
      box(wNode, s, 'energy_line', 0.03, 0.05, 0.46, 0.065, 0.04, 0.34, glow);
      box(wNode, s, 'energy_line2', 0.03, 0.05, 0.46, -0.065, 0.04, 0.34, glow);
      torus(wNode, s, 'muzzle', 0.12, 0.03, 0, 0.03, 1.27, glow, 12);
    } else if (weapon === 'focus') {
      // Парящий фокус-модуль с вращающимися кольцами.
      this.arms.r.rotation.x = -1.22;
      this.arms.l.rotation.x = -0.38;
      const orbNode = new TransformNode('focus_orb', s);
      orbNode.parent = this.arms.r;
      orbNode.position.set(0, -0.84, 0.2);
      const core = sphere(orbNode, s, 'focus_core', 0.26, 0, 0, 0, glow, 12);
      void core;
      sphere(orbNode, s, 'focus_white', 0.12, 0, 0, 0, this.glowMat('focus_white', '#ffffff', 2.6), 8);
      const ringA = torus(orbNode, s, 'focus_ringA', 0.5, 0.028, 0, 0, 0, accent, 24);
      const ringB = torus(orbNode, s, 'focus_ringB', 0.4, 0.022, 0, 0, 0, metal, 20);
      ringB.rotation.x = Math.PI / 2.6;
      const ringC = torus(orbNode, s, 'focus_ringC', 0.62, 0.015, 0, 0, 0, glow, 24);
      ringC.rotation.x = 0.8;
      this.spinners.push({ node: ringA, axis: 'y', speed: 1.8 });
      this.spinners.push({ node: ringB, axis: 'x', speed: 1.2 });
      this.spinners.push({ node: ringC, axis: 'z', speed: 1.4 });
      // «Пальцы»-эмиттеры на наруче.
      box(this.arms.r, s, 'emitter', 0.16, 0.06, 0.22, 0, -0.66, 0.14, glow);
    } else if (weapon === 'gauntlets') {
      // Боевые рукавицы с энергетическими гребнями.
      this.arms.r.rotation.x = -0.32;
      this.arms.l.rotation.x = -0.2;
      for (const armNode of [this.arms.l, this.arms.r]) {
        box(armNode, s, 'fist', 0.24, 0.24, 0.26, 0, -0.73, 0.04, metal);
        box(armNode, s, 'knuckle', 0.24, 0.07, 0.09, 0, -0.69, 0.18, glow);
        const fin = box(armNode, s, 'arm_fin', 0.05, 0.24, 0.2, 0, -0.5, -0.14, accent);
        fin.rotation.x = -0.3;
        box(armNode, s, 'arm_band', 0.19, 0.05, 0.2, 0, -0.5, 0.02, glow);
      }
    } else if (weapon === 'enemy') {
      // Когти/клинки твари.
      for (let i = 0; i < 3; i++) {
        const claw = box(wNode, s, 'claw', 0.035, 0.05, 0.52 - i * 0.06, (i - 1) * 0.05, 0.02 - i * 0.04, 0.28, steel);
        claw.rotation.x = -0.18 - i * 0.08;
        claw.material = i === 0 ? glow : metal;
      }
      const spike = cone(wNode, s, 'knuckle_spike', 0.16, 0.07, 0, 0.1, 0.05, glow, 6);
      spike.rotation.x = 0.6;
    } else if (weapon === 'boss') {
      // Огромное двуручное лезвие Владыки.
      wNode.scaling.setAll(1.55);
      const haft = cyl(wNode, s, 'boss_haft', 1.9, 0.1, 0.12, 0, 0, 0.6, dark, 10);
      haft.rotation.x = Math.PI / 2;
      const headCore = sphere(wNode, s, 'boss_core', 0.3, 0, 0, 1.5, glow, 12);
      void headCore;
      for (const side of [-1, 1]) {
        const blade = box(wNode, s, 'boss_blade', 0.07, 0.72, 0.92, side * 0.14, side * 0.12, 1.66, metal);
        blade.rotation.x = side * 0.42;
        blade.rotation.z = side * 0.1;
        box(wNode, s, 'boss_blade_edge', 0.045, 0.7, 0.66, side * 0.19, side * 0.16, 1.86, glow).rotation.x = side * 0.42;
        const spike = cone(wNode, s, 'boss_spike', 0.5, 0.14, side * 0.32, 0.3, 1.16, dark, 6);
        spike.rotation.z = -side * 0.9;
      }
      const pommel = sphere(wNode, s, 'boss_pommel', 0.24, 0, 0, -0.4, glow, 10);
      void pommel;
    }
    void p;
  }

  // ─────────────────────────── Гончая ───────────────────────────

  private buildHound(c: BuildCtx): void {
    const { scene: s, rig, body, dark, accent, metal, eye, p } = c;
    this.hunch = 0;
    // Туловище: два суставчатых сегмента.
    const torso = cyl(rig, s, 'hound_torso', 1.1, 0.44, 0.36, 0, 0.82, 0, body, 10);
    torso.rotation.x = Math.PI / 2;
    torso.scaling.y = 1;
    const chest = sphere(rig, s, 'hound_chest', 0.62, 0, 0.86, 0.42, body, 10);
    chest.scaling.set(1, 0.9, 1.05);
    sphere(rig, s, 'hound_hips', 0.5, 0, 0.8, -0.44, body, 10);
    // Шипы вдоль хребта.
    for (let i = 0; i < 6; i++) {
      const sp = cone(rig, s, 'spine_spike', 0.3 - i * 0.02, 0.13, 0, 1.08 - Math.abs(i - 2) * 0.02, 0.36 - i * 0.17, i % 2 === 0 ? accent : dark, 6);
      sp.rotation.x = -0.35;
    }
    // Шея и голова.
    const neck = cyl(rig, s, 'hound_neck', 0.42, 0.28, 0.34, 0, 0.95, 0.56, dark, 8);
    neck.rotation.x = 0.75;
    const head = new TransformNode('hound_head', s);
    head.parent = rig;
    head.position.set(0, 1.0, 0.78);
    sphere(head, s, 'hound_skull', 0.4, 0, 0, 0, body, 10).scaling.set(1, 0.9, 1.1);
    box(head, s, 'hound_snout', 0.24, 0.18, 0.32, 0, -0.06, 0.32, dark);
    box(head, s, 'hound_jaw', 0.2, 0.07, 0.28, 0, -0.17, 0.3, dark);
    for (const side of [-1, 1]) {
      const ear = cone(head, s, 'ear', 0.26, 0.13, side * 0.16, 0.22, -0.06, dark, 6);
      ear.rotation.z = -side * 0.3;
      ear.rotation.x = -0.25;
      sphere(head, s, 'eye', 0.085, side * 0.14, 0.06, 0.2, eye, 8);
      for (let t = 0; t < 3; t++) {
        cone(head, s, 'fang', 0.09, 0.04, side * 0.07, -0.12, 0.38 + t * 0.02, accent, 5).rotation.x = Math.PI;
      }
    }
    box(head, s, 'brow_glow', 0.3, 0.04, 0.07, 0, 0.11, 0.2, accent);
    // Лапы (передние и задние).
    const makeLeg = (node: TransformNode, x: number, z: number) => {
      node.position.set(x, 0.7, z);
      capsule(node, s, 'h_upper', 0.075, 0.34, 0, -0.16, 0, body, 6);
      capsule(node, s, 'h_lower', 0.055, 0.34, 0, -0.42, 0.03, dark, 6);
      box(node, s, 'h_paw', 0.16, 0.09, 0.24, 0, -0.58, 0.06, dark);
      box(node, s, 'h_claw', 0.035, 0.04, 0.14, 0.04, -0.58, 0.2, accent);
      box(node, s, 'h_claw2', 0.035, 0.04, 0.14, -0.04, -0.58, 0.2, accent);
    };
    makeLeg(this.legs.l, -0.23, 0.36);
    makeLeg(this.legs.r, 0.23, 0.36);
    this.legs.bl = new TransformNode('hound_legBL', s);
    this.legs.br = new TransformNode('hound_legBR', s);
    this.legs.bl.parent = rig;
    this.legs.br.parent = rig;
    makeLeg(this.legs.bl, -0.23, -0.4);
    makeLeg(this.legs.br, 0.23, -0.4);
    // Хвост из сегментов.
    const tail1 = cyl(rig, s, 'tail1', 0.46, 0.06, 0.11, 0, 0.98, -0.78, dark, 8);
    tail1.rotation.x = 0.7;
    const tail2 = cyl(rig, s, 'tail2', 0.36, 0.02, 0.06, 0, 1.14, -1.06, accent, 8);
    tail2.rotation.x = 0.45;
    if (p.cloak) {
      // Рваная шкура/тряпка на крупе.
      box(rig, s, 'rag', 0.44, 0.05, 0.5, 0, 1.02, -0.35, c.cloak).rotation.x = 0.2;
    }
    void metal;
  }

  // ─────────────────────────── Анимация ───────────────────────────

  playAttack(): void {
    this.attackT = 0.34;
  }

  playCast(): void {
    this.castT = 0.42;
  }

  setFlash(on: boolean): void {
    this.flashT = on ? 0.14 : 0;
  }

  update(dt: number): void {
    const movingNow = this.moving > 0.05;
    const moving = movingNow ? 1 : 0;
    this.idleT += dt;
    this.walkPhase += dt * 9.2 * this.moving;
    this.attackT = Math.max(0, this.attackT - dt);
    this.castT = Math.max(0, this.castT - dt);
    this.flashT = Math.max(0, this.flashT - dt);

    let atk = 0;
    let atkBack = 0;
    if (this.attackT > 0) {
      const t = 1 - this.attackT / 0.34;
      atk = Math.sin(t * Math.PI);
      atkBack = Math.sin(Math.max(0, t - 0.55) * Math.PI * 1.4);
    }
    let cast = 0;
    if (this.castT > 0) {
      const t = 1 - this.castT / 0.42;
      cast = Math.sin(t * Math.PI);
    }

    if (this.visualKind === 'model') {
      this.updateModelAnimation(movingNow);
    } else {
      const swing = Math.sin(this.walkPhase) * 0.55 * moving;
      const isHound = this.legs.bl !== undefined;
      this.legs.l.rotation.x = isHound ? swing * 0.9 : swing;
      this.legs.r.rotation.x = isHound ? -swing * 0.9 : -swing;
      if (this.legs.bl) {
        this.legs.bl.rotation.x = -swing * 0.9;
        this.legs.br!.rotation.x = swing * 0.9;
      }

      // Руки: базовая поза + шаг + замах/каст.
      this.arms.l.rotation.x = this.baseArmLX - swing * 0.48 + cast * 1.35 + atk * 0.45;
      this.arms.r.rotation.x = this.baseArmRX + swing * 0.42 + cast * 1.35 + atk * 2.2 - atkBack * 0.8;
      this.arms.l.rotation.z = this.baseArmLZ - cast * 0.18;
      this.arms.r.rotation.z = this.baseArmRZ + cast * 0.18;

      if (this.head) {
        this.head.rotation.y = Math.sin(this.idleT * 0.9 + this.idleSeed) * 0.14 * (1 - moving);
        this.head.rotation.x = -this.hunch * 0.5 + cast * -0.18 + atk * -0.12;
      }
      if (this.cape) {
        this.cape.rotation.x = this.capeBaseX - moving * 0.16 - Math.sin(this.walkPhase) * 0.05 * moving - atk * 0.25;
      }
      for (const sp of this.spinners) {
        if (sp.speed === 0) continue;
        sp.node.rotation[sp.axis] += dt * sp.speed;
      }

      // Пружина шага, наклон и покачивание.
      const bob = moving ? Math.abs(Math.sin(this.walkPhase)) * 0.05 : Math.sin(this.idleT * 1.8 + this.idleSeed) * 0.013;
      this.rig.position.y = bob;
      this.rig.rotation.x = this.hunch + 0.065 * moving + atk * 0.2 - atkBack * 0.08;
      this.rig.rotation.z = Math.sin(this.walkPhase) * 0.025 * moving;
    }

    for (const pm of this.pulseMats) {
      const k = 1 + pm.amp * Math.sin(this.idleT * pm.speed + pm.phase);
      pm.mat.emissiveColor = pm.base.scale(k);
    }

    const flashAmt = this.flashT > 0 ? this.flashT / 0.14 : 0;
    for (const fm of this.flashMats) {
      if (flashAmt > 0) fm.mat.emissiveColor = Color3.Lerp(fm.base, Color3.White(), flashAmt * 0.85);
      else fm.mat.emissiveColor.copyFrom(fm.base);
    }
  }

  private updateModelAnimation(moving: boolean): void {
    const want: CharacterAnimationKey = this.attackT > 0 ? 'attack' : this.castT > 0 ? 'cast' : moving ? 'walk' : 'idle';
    if (want === this.animCurrent) return;
    this.animCurrent = want;
    for (const key of ['idle', 'walk', 'attack', 'cast'] as CharacterAnimationKey[]) this.animByKey[key]?.stop();
    const group = this.animByKey[want] ?? this.animByKey.idle;
    if (!group) return;
    if (want === 'attack') group.start(false, 1.9);
    else if (want === 'cast') group.start(false, 1.55);
    else if (want === 'walk') group.start(true, 1.12);
    else group.start(true, 1.0);
  }

  /** Поворот модели к направлению движения (0 — +Z). */
  face(dirX: number, dirZ: number): void {
    if (Math.abs(dirX) + Math.abs(dirZ) < 1e-5) return;
    this.root.rotation.y = Math.atan2(dirX, dirZ);
  }

  setPosition(x: number, z: number, y = 0): void {
    this.root.position.set(x, y, z);
  }

  dispose(): void {
    const ownedByVisual = this.modelVisual !== null;
    if (this.modelVisual) {
      this.modelVisual.dispose();
      this.modelVisual = null;
    }
    if (!ownedByVisual) for (const m of this.mats) m.dispose();
    this.mats.length = 0;
    this.root.dispose(false, false);
  }
}

interface BuildCtx {
  scene: Scene;
  rig: TransformNode;
  body: StandardMaterial;
  dark: StandardMaterial;
  accent: StandardMaterial;
  skin: StandardMaterial;
  metal: StandardMaterial;
  eye: StandardMaterial;
  cloak: StandardMaterial;
  weaponColor: string;
  p: ClassPalette;
  detail: boolean;
}

export function createCharacter(scene: Scene, assets: SharedAssets, opts: CharacterOpts, name?: string, skin?: SkinManager): CharacterModel {
  return new CharacterModel(scene, assets, opts, name, skin);
}

export function lookAtVector(from: Vector3, to: Vector3): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}
