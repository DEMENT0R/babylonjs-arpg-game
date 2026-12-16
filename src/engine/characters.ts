import {
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import type { ClassPalette } from '../content/classes';
import type { SharedAssets } from './textures';

export type CharacterStyle = 'heavy' | 'robed' | 'cloaked' | 'armored' | 'humanoid' | 'hound' | 'cultist' | 'brute' | 'boss' | 'minion';
export type WeaponVisual = 'hammer' | 'blade' | 'rifle' | 'focus' | 'gauntlets' | 'enemy' | 'boss' | 'none';

export interface CharacterOpts {
  style: CharacterStyle;
  palette: ClassPalette;
  weapon?: WeaponVisual;
  weaponColor?: string;
  scale?: number;
}

function makeMat(scene: Scene, name: string, hex: string, emissiveHex?: string, emissiveStrength = 1): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.FromHexString(hex);
  m.specularColor = new Color3(0.12, 0.12, 0.14);
  m.specularPower = 24;
  if (emissiveHex) {
    m.emissiveColor = Color3.FromHexString(emissiveHex).scale(emissiveStrength);
    m.diffuseColor = Color3.FromHexString(hex).scale(0.35);
  } else {
    // Мягкая самоподсветка: персонажи читаются на тёмных улицах и в тумане.
    m.emissiveColor = Color3.FromHexString(hex).scale(0.2);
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

function sphere(parent: TransformNode, scene: Scene, name: string, diameter: number, x: number, y: number, z: number, mat: StandardMaterial, seg = 8): Mesh {
  const m = MeshBuilder.CreateSphere(name, { diameter, segments: seg }, scene);
  m.parent = parent;
  m.position.set(x, y, z);
  m.material = mat;
  m.isPickable = false;
  return m;
}

function cylinder(parent: TransformNode, scene: Scene, name: string, h: number, dTop: number, dBottom: number, x: number, y: number, z: number, mat: StandardMaterial, tess = 8): Mesh {
  const m = MeshBuilder.CreateCylinder(name, { height: h, diameterTop: dTop, diameterBottom: dBottom, tessellation: tess }, scene);
  m.parent = parent;
  m.position.set(x, y, z);
  m.material = mat;
  m.isPickable = false;
  return m;
}

export class CharacterModel {
  readonly root: TransformNode;
  readonly rig: TransformNode;
  private readonly scene: Scene;
  private readonly mats: StandardMaterial[] = [];
  private readonly flashMats: { mat: StandardMaterial; base: Color3 }[] = [];
  private readonly arms: { l: TransformNode; r: TransformNode };
  private readonly legs: { l: TransformNode; r: TransformNode; bl?: TransformNode; br?: TransformNode };
  private head?: TransformNode;
  private tembrand?: Mesh;
  private baseArmL = 0;
  private baseArmR = 0;
  private walkPhase = 0;
  private attackT = 0;
  private castT = 0;
  private flashT = 0;
  private idleSeed = Math.random() * 10;
  private idleT = 0;
  private hasLegs = true;
  moving = 0;
  readonly height: number;

  constructor(scene: Scene, assets: SharedAssets, opts: CharacterOpts, name = 'chr') {
    this.scene = scene;
    this.root = new TransformNode(`${name}_root`, scene);
    this.rig = new TransformNode(`${name}_rig`, scene);
    this.rig.parent = this.root;
    const scale = opts.scale ?? 1;
    const p = opts.palette;

    const body = makeMat(scene, `${name}_body`, p.body);
    const dark = makeMat(scene, `${name}_dark`, p.bodyDark);
    const accent = makeMat(scene, `${name}_accent`, p.accent, p.accent, 1.2);
    const skin = makeMat(scene, `${name}_skin`, p.skin);
    const metal = makeMat(scene, `${name}_metal`, p.metal);
    const eye = makeMat(scene, `${name}_eye`, p.eye, p.eye, 2.2);
    this.mats.push(body, dark, accent, skin, metal, eye);
    for (const m of [body, dark]) this.flashMats.push({ mat: m, base: m.emissiveColor.clone() });
    const weaponColor = opts.weaponColor ?? p.accent;

    // Тень-пятно под персонажем.
    const blob = MeshBuilder.CreatePlane(`${name}_blob`, { size: 1.9 }, scene);
    blob.parent = this.root;
    blob.rotation.x = Math.PI / 2;
    blob.position.y = 0.035;
    blob.material = assets.blobMat;
    blob.isPickable = false;

    this.arms = {
      l: new TransformNode(`${name}_armL`, scene),
      r: new TransformNode(`${name}_armR`, scene),
    };
    this.legs = {
      l: new TransformNode(`${name}_legL`, scene),
      r: new TransformNode(`${name}_legR`, scene),
    };
    this.arms.l.parent = this.rig;
    this.arms.r.parent = this.rig;
    this.legs.l.parent = this.rig;
    this.legs.r.parent = this.rig;

    let height = 1.85;
    if (opts.style === 'hound') {
      height = 1.2;
      this.hasLegs = true;
      this.buildHound(body, dark, accent, eye, metal);
    } else {
      height = this.buildHumanoid(body, dark, accent, skin, metal, eye, opts, weaponColor);
    }
    this.height = height * scale;
    this.root.scaling.setAll(scale);

    if (opts.style === 'robed' || opts.style === 'cloaked' || opts.style === 'minion') {
      this.hasLegs = false;
    }
    this.baseArmL = this.arms.l.rotation.x;
    this.baseArmR = this.arms.r.rotation.x;
  }

  private buildHumanoid(
    body: StandardMaterial,
    dark: StandardMaterial,
    accent: StandardMaterial,
    skin: StandardMaterial,
    metal: StandardMaterial,
    eye: StandardMaterial,
    opts: CharacterOpts,
    weaponColor: string,
  ): number {
    const s = this.scene;
    const rig = this.rig;
    const p = opts.palette;
    const style = opts.style;
    const bulky = style === 'heavy' || style === 'brute' || style === 'boss';
    const robed = style === 'robed' || style === 'cloaked' || style === 'minion' || style === 'cultist';
    const tw = bulky ? 0.7 : 0.6;
    const td = bulky ? 0.4 : 0.34;
    const th = bulky ? 0.72 : 0.68;
    const shoulderW = bulky ? 0.44 : 0.36;

    // Бёдра и ноги.
    box(rig, s, 'pelvis', tw * 0.84, 0.2, td * 0.88, 0, 0.8, 0, dark);
    if (!robed) {
      const legH = 0.66;
      const makeLeg = (side: -1 | 1, node: TransformNode) => {
        node.position.set(side * 0.16, 0.74, 0);
        box(node, s, 'leg', 0.22, legH, 0.24, 0, -legH / 2, 0, body);
        box(node, s, 'knee', 0.25, 0.12, 0.28, 0, -0.24, 0.03, dark);
        box(node, s, 'boot', 0.26, 0.18, 0.34, 0, -legH + 0.06, 0.04, metal);
      };
      makeLeg(-1, this.legs.l);
      makeLeg(1, this.legs.r);
    } else {
      // Мантия/плащ вместо ног.
      const robe = cylinder(rig, s, 'robe', 0.88, tw * 0.9, bulky ? 0.7 : 0.6, 0, 0.48, 0, dark, 10);
      robe.scaling.z = 0.8;
      box(rig, s, 'bootTipL', 0.22, 0.14, 0.3, -0.16, 0.07, 0.12, metal);
      box(rig, s, 'bootTipR', 0.22, 0.14, 0.3, 0.16, 0.07, 0.12, metal);
    }

    // Торс и пояс.
    this.tembrand = box(rig, s, 'torso', tw, th, td, 0, 1.18, 0, body);
    box(rig, s, 'belt', tw * 0.92, 0.1, td * 0.96, 0, 0.86, 0, metal);
    box(rig, s, 'buckle', 0.16, 0.13, 0.06, 0, 0.86, td / 2 + 0.02, accent);
    // Нагрудная пластина / акцент.
    if (style === 'heavy' || style === 'armored' || style === 'brute' || style === 'boss') {
      box(rig, s, 'chestPlate', tw * 0.82, th * 0.46, 0.08, 0, 1.27, td / 2 + 0.02, metal);
      box(rig, s, 'chestGlow', tw * 0.36, 0.07, 0.04, 0, 1.32, td / 2 + 0.08, accent);
    } else {
      box(rig, s, 'chestLight', 0.12, 0.12, 0.04, 0, 1.32, td / 2 + 0.03, accent);
    }
    if (style === 'brute' || style === 'boss') {
      box(rig, s, 'belly', tw * 0.9, 0.28, td * 0.95, 0, 0.98, 0.02, dark);
    }

    // Голова.
    const headNode = new TransformNode('head', s);
    headNode.parent = rig;
    headNode.position.set(0, 1.7, 0.02);
    this.head = headNode;
    const headSize = style === 'brute' || style === 'boss' ? 0.42 : 0.34;
    sphere(headNode, s, 'headMesh', headSize, 0, 0, 0, style === 'brute' || style === 'boss' ? metal : robed ? dark : skin, 10);
    // Глаза-визор.
    box(headNode, s, 'visor', headSize * 0.58, 0.05, 0.06, 0, 0.02, headSize * 0.44, eye);
    // Капюшон / шлем / рога.
    if (style === 'robed' || style === 'cloaked' || style === 'cultist' || style === 'minion') {
      const hoodMat = p.cloak ? makeMat(s, 'hoodmat', p.cloak) : dark;
      if (p.cloak) this.mats.push(hoodMat);
      const hood = sphere(headNode, s, 'hood', headSize * 1.32, 0, 0.04, -0.06, hoodMat, 8);
      const tip = cylinder(headNode, s, 'hoodTip', 0.3, 0.02, 0.34, 0, 0.2, -0.12, hoodMat, 6);
      tip.rotation.x = -0.5;
      if (hood) void hood;
    } else if (style === 'heavy' || style === 'armored') {
      sphere(headNode, s, 'helmet', headSize * 1.14, 0, 0.04, 0, metal, 8);
      box(headNode, s, 'helmetCrest', 0.08, 0.14, headSize * 1.1, 0, headSize * 0.62, -0.02, accent);
    }
    if (style === 'boss') {
      for (const side of [-1, 1]) {
        const horn = cylinder(headNode, s, 'horn', 0.55, 0.02, 0.16, side * 0.22, 0.28, 0, dark, 6);
        horn.rotation.z = -side * 0.55;
        horn.rotation.x = -0.25;
        const hornTip = cylinder(headNode, s, 'hornTip', 0.3, 0.01, 0.09, side * 0.36, 0.52, 0.03, accent, 6);
        hornTip.rotation.z = -side * 0.15;
      }
    }

    // Плечи и руки.
    for (const side of [-1, 1] as const) {
      const armNode = side === -1 ? this.arms.l : this.arms.r;
      armNode.position.set(side * (shoulderW + 0.04), 1.46, 0);
      if (style === 'heavy' || style === 'armored' || style === 'brute' || style === 'boss') {
        box(rig, s, 'shoulder', bulky ? 0.3 : 0.24, 0.18, 0.4, side * (shoulderW + 0.01), 1.5, 0, metal);
      } else {
        sphere(rig, s, 'shoulder', 0.2, side * shoulderW, 1.5, 0, body, 8);
      }
      box(armNode, s, 'arm', 0.16, 0.52, 0.18, 0, -0.26, 0, body);
      box(armNode, s, 'glove', 0.19, 0.2, 0.22, 0, -0.56, 0.02, metal);
    }

    // Плащ.
    if (style === 'cloaked' || style === 'robed' || style === 'boss' || style === 'cultist') {
      const cloak = box(rig, s, 'cloak', tw * 1.12, 0.98, 0.06, 0, 1.02, -td / 2 - 0.07, dark);
      cloak.rotation.x = -0.14;
    }

    // Оружие в правой руке.
    const weapon = opts.weapon ?? 'none';
    if (weapon === 'focus') {
      this.arms.r.rotation.x = -1.25;
      this.arms.l.rotation.x = -0.55;
      const orbMat = makeMat(s, 'orbmat', weaponColor, weaponColor, 2.2);
      this.mats.push(orbMat);
      const orb = sphere(this.arms.r, s, 'focusOrb', 0.24, 0, -0.66, 0.16, orbMat, 10);
      orb.scaling.y = 1;
      const ring = MeshBuilder.CreateTorus('focusRing', { diameter: 0.42, thickness: 0.035, tessellation: 16 }, s);
      ring.parent = this.arms.r;
      ring.position.set(0, -0.66, 0.16);
      ring.rotation.x = 0.9;
      ring.material = orbMat;
      ring.isPickable = false;
    } else if (weapon === 'gauntlets') {
      this.arms.r.rotation.x = -0.4;
      this.arms.l.rotation.x = -0.15;
      const glow = makeMat(s, 'knuckmat', weaponColor, weaponColor, 1.8);
      this.mats.push(glow);
      box(this.arms.r, s, 'fistR', 0.27, 0.28, 0.28, 0, -0.64, 0.04, metal);
      box(this.arms.r, s, 'knuckR', 0.22, 0.07, 0.08, 0, -0.62, 0.18, glow);
      box(this.arms.l, s, 'fistL', 0.27, 0.28, 0.28, 0, -0.64, 0.04, metal);
      box(this.arms.l, s, 'knuckL', 0.22, 0.07, 0.08, 0, -0.62, 0.18, glow);
    } else if (weapon === 'rifle' || weapon === 'blade' || weapon === 'hammer' || weapon === 'enemy' || weapon === 'boss') {
      const wMat = makeMat(s, 'wmat', weaponColor, weaponColor, 1.9);
      this.mats.push(wMat);
      const wNode = new TransformNode('weapon', s);
      wNode.parent = this.arms.r;
      wNode.position.set(0, -0.6, 0.06);
      if (weapon === 'rifle') {
        this.arms.r.rotation.x = -1.15;
        this.arms.l.rotation.x = -0.95;
        this.arms.l.position.z = 0.22;
        box(wNode, s, 'gunBody', 0.1, 0.16, 0.72, 0, 0, 0.28, metal);
        box(wNode, s, 'gunBarrel', 0.05, 0.05, 0.55, 0, 0.03, 0.86, dark);
        box(wNode, s, 'gunStock', 0.09, 0.2, 0.26, 0, -0.06, -0.18, dark);
        box(wNode, s, 'gunGlow', 0.12, 0.05, 0.42, 0, 0.07, 0.34, wMat);
      } else if (weapon === 'blade') {
        this.arms.r.rotation.x = -0.25;
        box(wNode, s, 'hilt', 0.06, 0.06, 0.3, 0, 0, 0.14, metal);
        box(wNode, s, 'guard', 0.26, 0.07, 0.06, 0, 0, 0.3, metal);
        box(wNode, s, 'blade', 0.06, 0.15, 1.0, 0, 0, 0.82, wMat);
      } else if (weapon === 'hammer') {
        this.arms.r.rotation.x = -0.3;
        box(wNode, s, 'handle', 0.07, 0.07, 1.0, 0, 0, 0.4, dark);
        box(wNode, s, 'head', 0.34, 0.28, 0.3, 0, 0, 0.9, metal);
        box(wNode, s, 'headGlow', 0.37, 0.07, 0.33, 0, 0, 0.9, wMat);
      } else if (weapon === 'enemy') {
        box(wNode, s, 'claw', 0.1, 0.08, 0.62, 0, -0.05, 0.32, wMat);
        box(wNode, s, 'claw2', 0.08, 0.08, 0.48, 0.06, 0.04, 0.3, wMat);
      } else if (weapon === 'boss') {
        wNode.scaling.setAll(1.35);
        box(wNode, s, 'bossHaft', 0.09, 0.09, 1.7, 0, 0, 0.55, dark);
        box(wNode, s, 'bossAxe', 0.5, 0.62, 0.12, 0, 0.18, 1.32, metal);
        box(wNode, s, 'bossAxeGlow', 0.56, 0.12, 0.14, 0, 0.18, 1.32, wMat);
        box(wNode, s, 'bossAxeLow', 0.36, 0.32, 0.12, 0, -0.18, 1.28, metal);
      }
    }
    if (style === 'boss') {
      const coreMat = makeMat(s, 'bosscore', weaponColor, weaponColor, 2.4);
      this.mats.push(coreMat);
      const core = sphere(rig, s, 'bossCore', 0.34, 0, 1.3, td / 2 + 0.12, coreMat, 10);
      core.scaling.z = 0.6;
      // Наплечники-шипы.
      for (const side of [-1, 1]) {
        const spike = cylinder(rig, s, 'spike', 0.42, 0.01, 0.2, side * 0.56, 1.66, 0, metal, 6);
        spike.rotation.z = -side * 0.6;
      }
    }
    return 1.85;
  }

  private buildHound(body: StandardMaterial, dark: StandardMaterial, accent: StandardMaterial, eye: StandardMaterial, metal: StandardMaterial): void {
    const s = this.scene;
    const rig = this.rig;
    box(rig, s, 'houndBody', 0.58, 0.52, 1.15, 0, 0.78, 0, body);
    box(rig, s, 'houndChest', 0.66, 0.6, 0.45, 0, 0.8, 0.42, dark);
    // Голова.
    const head = new TransformNode('houndHead', s);
    head.parent = rig;
    head.position.set(0, 0.98, 0.76);
    box(head, s, 'houndSkull', 0.42, 0.36, 0.42, 0, 0, 0, body);
    box(head, s, 'houndSnout', 0.26, 0.2, 0.34, 0, -0.07, 0.33, dark);
    box(head, s, 'houndJawGlow', 0.2, 0.05, 0.26, 0, -0.13, 0.3, accent);
    for (const side of [-1, 1]) {
      const ear = cylinder(head, s, 'ear', 0.26, 0.01, 0.14, side * 0.17, 0.26, -0.06, dark, 5);
      ear.rotation.z = -side * 0.3;
      sphere(head, s, 'houndEye', 0.075, side * 0.14, 0.07, 0.2, eye, 6);
    }
    // Шипы на спине.
    for (let i = 0; i < 4; i++) {
      const spike = cylinder(rig, s, 'spine', 0.28, 0.01, 0.12, 0, 1.08, 0.22 - i * 0.24, accent, 5);
      spike.rotation.x = -0.3;
    }
    // Лапы.
    const makeLeg = (node: TransformNode, x: number, z: number) => {
      node.parent = rig;
      node.position.set(x, 0.62, z);
      box(node, s, 'houndLeg', 0.15, 0.56, 0.17, 0, -0.28, 0, dark);
      box(node, s, 'houndPaw', 0.2, 0.12, 0.28, 0, -0.56, 0.05, metal);
    };
    makeLeg(this.legs.l, -0.22, 0.34);
    makeLeg(this.legs.r, 0.22, 0.34);
    this.legs.bl = new TransformNode('houndLegBL', s);
    this.legs.br = new TransformNode('houndLegBR', s);
    makeLeg(this.legs.bl, -0.22, -0.36);
    makeLeg(this.legs.br, 0.22, -0.36);
    // Хвост.
    const tail = box(rig, s, 'houndTail', 0.1, 0.1, 0.62, 0, 0.9, -0.78, accent);
    tail.rotation.x = 0.55;
  }

  playAttack(): void {
    this.attackT = 0.32;
  }

  playCast(): void {
    this.castT = 0.38;
  }

  setFlash(on: boolean): void {
    this.flashT = on ? 0.13 : 0;
  }

  update(dt: number): void {
    const moving = this.moving > 0.05 ? 1 : 0;
    this.idleT += dt;
    this.walkPhase += dt * 9 * this.moving;
    this.attackT = Math.max(0, this.attackT - dt);
    this.castT = Math.max(0, this.castT - dt);
    this.flashT = Math.max(0, this.flashT - dt);

    let atk = 0;
    let cast = 0;
    if (this.attackT > 0) {
      const t = 1 - this.attackT / 0.32;
      atk = Math.sin(t * Math.PI);
    }
    if (this.castT > 0) {
      const t = 1 - this.castT / 0.38;
      cast = Math.sin(t * Math.PI);
    }

    const swing = Math.sin(this.walkPhase) * 0.55 * moving;
    if (this.head) {
      this.head.rotation.y = Math.sin(this.idleT * 0.9 + this.idleSeed) * 0.12 * (1 - moving);
    }
    this.legs.l.rotation.x = swing;
    this.legs.r.rotation.x = -swing;
    if (this.legs.bl) this.legs.bl.rotation.x = -swing;
    if (this.legs.br) this.legs.br.rotation.x = swing;

    this.arms.l.rotation.x = this.baseArmL - swing * 0.45 + cast * 1.3;
    this.arms.r.rotation.x = this.baseArmR + swing * 0.4 + atk * 2.1 - cast * 1.5;

    // Пружина шага и лёгкое покачивание.
    const bob = moving ? Math.abs(Math.sin(this.walkPhase)) * 0.055 : Math.sin(this.idleT * 1.8 + this.idleSeed) * 0.015;
    this.rig.position.y = bob;
    this.rig.rotation.x = 0.06 * moving + atk * 0.16;
    this.rig.rotation.z = Math.sin(this.walkPhase) * 0.025 * moving;

    const flashAmt = this.flashT > 0 ? this.flashT / 0.13 : 0;
    for (const fm of this.flashMats) {
      if (flashAmt > 0) {
        fm.mat.emissiveColor = Color3.Lerp(fm.base, Color3.White(), flashAmt * 0.85);
      } else if (!fm.mat.metadata?.keepEmissive) {
        fm.mat.emissiveColor.copyFrom(fm.base);
      }
    }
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
    this.root.dispose(false, false);
    for (const m of this.mats) m.dispose();
    this.mats.length = 0;
  }
}

export function createCharacter(scene: Scene, assets: SharedAssets, opts: CharacterOpts, name?: string): CharacterModel {
  return new CharacterModel(scene, assets, opts, name);
}

export function lookAtVector(from: Vector3, to: Vector3): number {
  return Math.atan2(to.x - from.x, to.z - from.z);
}
