import {
  Color3,
  Constants,
  DynamicTexture,
  Scene,
  StandardMaterial,
  Texture,
} from '@babylonjs/core';
import type { GenZone, GenRoom } from './zoneGen';
import type { ZoneTheme } from '../content/zones';

type Ctx2D = CanvasRenderingContext2D;

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: Ctx2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');
  return { canvas, ctx };
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

function shade(hex: string, amount: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  r = Math.max(0, Math.min(255, Math.round(r + amount)));
  g = Math.max(0, Math.min(255, Math.round(g + amount)));
  b = Math.max(0, Math.min(255, Math.round(b + amount)));
  return `rgb(${r},${g},${b})`;
}

// Общие текстуры и материалы, создаются один раз на сцену.
export class SharedAssets {
  readonly scene: Scene;
  readonly glowTex: DynamicTexture;
  readonly blobTex: DynamicTexture;
  readonly slashTex: DynamicTexture;
  readonly ringTex: DynamicTexture;
  readonly particleTex: DynamicTexture;
  readonly blobMat: StandardMaterial;

  constructor(scene: Scene) {
    this.scene = scene;
    this.glowTex = this.makeGlowTexture();
    this.blobTex = this.makeBlobTexture();
    this.slashTex = this.makeSlashTexture();
    this.ringTex = this.makeRingTexture();
    this.particleTex = this.makeParticleTexture();

    const blob = new StandardMaterial('shared_blob', scene);
    blob.diffuseTexture = this.blobTex;
    blob.useAlphaFromDiffuseTexture = true;
    blob.diffuseColor = Color3.Black();
    blob.specularColor = Color3.Black();
    blob.disableLighting = true;
    blob.backFaceCulling = false;
    blob.alpha = 0.72;
    blob.disableDepthWrite = true;
    this.blobMat = blob;
  }

  private makeGlowTexture(): DynamicTexture {
    const tex = new DynamicTexture('shared_glow', { width: 128, height: 128 }, this.scene, false);
    const ctx = tex.getContext() as unknown as Ctx2D;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    tex.hasAlpha = true;
    tex.update();
    return tex;
  }

  private makeBlobTexture(): DynamicTexture {
    const tex = new DynamicTexture('shared_blobtex', { width: 128, height: 128 }, this.scene, false);
    const ctx = tex.getContext() as unknown as Ctx2D;
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    tex.hasAlpha = true;
    tex.update();
    return tex;
  }

  private makeSlashTexture(): DynamicTexture {
    const tex = new DynamicTexture('shared_slash', { width: 256, height: 256 }, this.scene, false);
    const ctx = tex.getContext() as unknown as Ctx2D;
    ctx.clearRect(0, 0, 256, 256);
    ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const t = i / 17;
      const r = 40 + t * 78;
      const a0 = -0.95 + t * 0.55;
      const a1 = 0.95 - t * 0.55;
      ctx.beginPath();
      ctx.arc(128, 148, r, a0 - Math.PI * 0.5, a1 - Math.PI * 0.5);
      ctx.strokeStyle = `rgba(255,255,255,${(1 - t) * 0.55})`;
      ctx.lineWidth = 9 * (1 - t * 0.75);
      ctx.stroke();
    }
    tex.hasAlpha = true;
    tex.update();
    return tex;
  }

  private makeRingTexture(): DynamicTexture {
    const tex = new DynamicTexture('shared_ring', { width: 256, height: 256 }, this.scene, false);
    const ctx = tex.getContext() as unknown as Ctx2D;
    const g = ctx.createRadialGradient(128, 128, 70, 128, 128, 124);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.75, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.92, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 128, 128, 0, Math.PI * 2);
    ctx.fill();
    tex.hasAlpha = true;
    tex.update();
    return tex;
  }

  private makeParticleTexture(): DynamicTexture {
    const tex = new DynamicTexture('shared_particle', { width: 64, height: 64 }, this.scene, false);
    const ctx = tex.getContext() as unknown as Ctx2D;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    tex.hasAlpha = true;
    tex.update();
    return tex;
  }

  /** Аддитивный (светящийся) материал для эффектов и снарядов. */
  additiveMaterial(name: string, color: string, alpha = 1, texture?: Texture | null): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.emissiveColor = Color3.FromHexString(color);
    mat.disableLighting = true;
    mat.alpha = alpha;
    mat.alphaMode = Constants.ALPHA_ADD;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    if (texture) {
      mat.diffuseTexture = texture;
      mat.useAlphaFromDiffuseTexture = true;
    }
    return mat;
  }
}

export function createGroundTexture(scene: Scene, zone: GenZone, theme: ZoneTheme): DynamicTexture {
  const cw = 1280;
  const ch = Math.round((1280 * zone.gridH) / zone.gridW);
  const { canvas, ctx } = makeCanvas(cw, ch);
  const px = cw / zone.gridW;
  const pz = ch / zone.gridH;

  ctx.fillStyle = '#020304';
  ctx.fillRect(0, 0, cw, ch);

  // Базовая плитка пола по клеткам (2×2 подплитки на клетку для детализации).
  const [f0, f1, fline] = theme.floorColors;
  for (let z = 0; z < zone.gridH; z++) {
    for (let x = 0; x < zone.gridW; x++) {
      const walkable = zone.nav.isWalk(x, z);
      const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
      const v = n - Math.floor(n);
      const base = walkable ? (v > 0.5 ? f0 : f1) : '#0a0c11';
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const h = Math.sin((x * 4 + sx) * 37.719 + (z * 4 + sy) * 11.135) * 24634.6345;
          const hv = h - Math.floor(h);
          const px0 = Math.floor((x + sx * 0.25) * px);
          const pz0 = Math.floor((z + sy * 0.25) * pz);
          const px1 = Math.ceil((x + (sx + 1) * 0.25) * px);
          const pz1 = Math.ceil((z + (sy + 1) * 0.25) * pz);
          ctx.fillStyle = shade(base, (hv - 0.5) * (walkable ? 12 : 7));
          ctx.fillRect(px0, pz0, px1 - px0 + 1, pz1 - pz0 + 1);
          ctx.strokeStyle = hexToRgba(fline, walkable ? 0.07 + hv * 0.08 : 0.04);
          ctx.lineWidth = 1;
          ctx.strokeRect(px0 + 0.5, pz0 + 0.5, px1 - px0, pz1 - pz0);
        }
      }
      ctx.strokeStyle = hexToRgba(fline, walkable ? 0.26 : 0.09);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.floor(x * px) + 0.5, Math.floor(z * pz) + 0.5, Math.ceil(px), Math.ceil(pz));
    }
  }

  // Крупные детали по комнатам: бордюры, разметка, лужи, трещины, сигилы.
  const accent = theme.accentColors;
  for (let i = 0; i < zone.rooms.length; i++) {
    const room: GenRoom = zone.rooms[i];
    const rx = room.x1 * px;
    const rz = room.z1 * pz;
    const rw = (room.x2 - room.x1 + 1) * px;
    const rh = (room.z2 - room.z1 + 1) * pz;
    const col = accent[i % accent.length];

    ctx.save();
    ctx.beginPath();
    ctx.rect(rx + 4, rz + 4, rw - 8, rh - 8);
    ctx.clip();

    // Разметка у стен.
    ctx.strokeStyle = hexToRgba(fline, 0.5);
    ctx.lineWidth = Math.max(2, px * 0.12);
    ctx.setLineDash([px * 0.9, px * 0.55]);
    ctx.strokeRect(rx + px * 0.55, rz + pz * 0.55, rw - px * 1.1, rh - pz * 1.1);
    ctx.setLineDash([]);

    // Неоновая кромка.
    ctx.strokeStyle = hexToRgba(col, 0.22);
    ctx.lineWidth = Math.max(2, px * 0.09);
    ctx.strokeRect(rx + px * 0.25, rz + pz * 0.25, rw - px * 0.5, rh - pz * 0.5);

    // Лужи с отблеском неона.
    const puddleSeed = (room.cx * 31 + room.cz * 17 + zone.seed) >>> 0;
    for (let k = 0; k < 4; k++) {
      const ps = Math.sin(puddleSeed + k * 91.7) * 0.5 + 0.5;
      const qx = rx + ps * rw;
      const qz = rz + ((ps * 7.3) % 1) * rh;
      const pr = px * (0.9 + ps * 1.5);
      const g = ctx.createRadialGradient(qx, qz, 0, qx, qz, pr);
      g.addColorStop(0, hexToRgba(col, 0.16));
      g.addColorStop(0.5, hexToRgba(col, 0.06));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(qx, qz, pr * 1.5, pr * 0.8, ps * 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Трещины.
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 5; k++) {
      const s = Math.sin(puddleSeed + k * 37.1) * 0.5 + 0.5;
      let x = rx + s * rw;
      let z = rz + ((s * 5.7) % 1) * rh;
      ctx.beginPath();
      ctx.moveTo(x, z);
      for (let seg = 0; seg < 5; seg++) {
        x += Math.cos(s * 20 + seg * 2.1) * px * 0.5;
        z += Math.sin(s * 13 + seg * 1.7) * pz * 0.5;
        ctx.lineTo(x, z);
      }
      ctx.stroke();
    }

    // Сигил в центре крупных комнат.
    if (rw > px * 5 && rh > pz * 5) {
      const cx = rx + rw / 2;
      const cz = rz + rh / 2;
      const rr = Math.min(rw, rh) * 0.26;
      ctx.strokeStyle = hexToRgba(col, 0.24);
      ctx.lineWidth = Math.max(1.5, px * 0.06);
      ctx.beginPath();
      ctx.arc(cx, cz, rr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cz, rr * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rr * 0.62, cz + Math.sin(a) * rr * 0.62);
        ctx.lineTo(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Пятна грязи/шума поверх.
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * cw;
    const y = Math.random() * ch;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.018)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, 2 + Math.random() * 6, 1 + Math.random() * 3);
  }

  const tex = new DynamicTexture(`ground_${zone.seed}`, canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  tex.update();
  return tex;
}

export function createWallTexture(scene: Scene, theme: ZoneTheme): DynamicTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  const [base, trim] = theme.wallColors;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, shade(base, 8));
  grad.addColorStop(0.7, base);
  grad.addColorStop(1, shade(base, -14));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Панели.
  ctx.strokeStyle = hexToRgba(trim, 0.6);
  ctx.lineWidth = 3;
  for (let y = 0; y <= 256; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(256, y + 0.5);
    ctx.stroke();
  }
  for (let row = 0; row < 4; row++) {
    const off = row % 2 === 0 ? 0 : 64;
    for (let x = off; x <= 256; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, row * 64);
      ctx.lineTo(x + 0.5, row * 64 + 64);
      ctx.stroke();
    }
  }
  // Заклёпки.
  ctx.fillStyle = hexToRgba(trim, 0.8);
  for (let y = 10; y < 256; y += 64) {
    for (let x = 10; x < 256; x += 64) {
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Верхний карниз.
  ctx.fillStyle = shade(base, 18);
  ctx.fillRect(0, 0, 256, 14);
  ctx.fillStyle = hexToRgba(theme.accentColors[0], 0.5);
  ctx.fillRect(0, 14, 256, 3);
  // Потёки.
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * 256;
    const len = 30 + Math.random() * 130;
    const g = ctx.createLinearGradient(0, 0, 0, len);
    g.addColorStop(0, 'rgba(0,0,0,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 16, 2 + Math.random() * 4, len);
  }
  const tex = new DynamicTexture(`wall_${theme.id}`, canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  tex.update();
  return tex;
}

export function createNeonTexture(scene: Scene, text: string, color: string, width = 512, height = 160): DynamicTexture {
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.clearRect(0, 0, width, height);
  const fontSize = Math.min(height * 0.56, (width * 0.82) / Math.max(3, text.length * 0.62));
  ctx.font = `900 ${fontSize}px "Arial Black", "Segoe UI", Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 26;
  ctx.lineWidth = 8;
  ctx.strokeStyle = color;
  ctx.strokeText(text, width / 2, height / 2);
  ctx.shadowBlur = 12;
  ctx.strokeText(text, width / 2, height / 2);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText(text, width / 2, height / 2);

  // Неоновая рамка.
  ctx.strokeStyle = hexToRgba(color, 0.85);
  ctx.lineWidth = 4;
  ctx.shadowColor = color;
  ctx.shadowBlur = 14;
  ctx.strokeRect(8, 8, width - 16, height - 16);
  ctx.shadowBlur = 0;

  const tex = new DynamicTexture(`neon_${text}_${color}`, canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}

export function rgba(hex: string, a: number): string {
  return hexToRgba(hex, a);
}

export function shadeHex(hex: string, amount: number): string {
  return shade(hex, amount);
}
