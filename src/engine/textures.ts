import {
  Color3,
  Constants,
  DynamicTexture,
  Scene,
  StandardMaterial,
  Texture,
} from '@babylonjs/core';
import type { GenZone, GenRoom } from './zoneGen';
import { roomWallEdges } from './zoneGen';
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

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

function shade(hex: string, amount: number): string {
  const [r0, g0, b0] = hexToRgb(hex);
  const r = Math.max(0, Math.min(255, Math.round(r0 + amount)));
  const g = Math.max(0, Math.min(255, Math.round(g0 + amount)));
  const b = Math.max(0, Math.min(255, Math.round(b0 + amount)));
  return `rgb(${r},${g},${b})`;
}

function rnd(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function glowStroke(ctx: Ctx2D, color: string, blur: number, width: number, draw: () => void): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.shadowColor = color;
  ctx.shadowBlur = blur;
  draw();
  ctx.restore();
}

// Общие текстуры и материалы, создаются один раз на сцену.
export class SharedAssets {
  readonly scene: Scene;
  readonly glowTex: DynamicTexture;
  readonly blobTex: DynamicTexture;
  readonly slashTex: DynamicTexture;
  readonly ringTex: DynamicTexture;
  readonly particleTex: DynamicTexture;
  readonly coneTex: DynamicTexture;
  readonly sparkTex: DynamicTexture;
  readonly portalTex: DynamicTexture;
  readonly blobMat: StandardMaterial;
  readonly blobSoftMat: StandardMaterial;

  constructor(scene: Scene) {
    this.scene = scene;
    this.glowTex = this.makeSoftTexture('shared_glow', 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.22, 'rgba(255,255,255,0.78)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.22)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    });
    this.blobTex = this.makeBlobTexture();
    this.slashTex = this.makeSlashTexture();
    this.ringTex = this.makeRingTexture();
    this.particleTex = this.makeSoftTexture('shared_particle', 64, (ctx) => {
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.38, 'rgba(255,255,255,0.58)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    });
    this.coneTex = this.makeConeTexture();
    this.sparkTex = this.makeSparkTexture();
    this.portalTex = this.makePortalTexture();

    const blob = new StandardMaterial('shared_blob', scene);
    blob.diffuseTexture = this.blobTex;
    blob.useAlphaFromDiffuseTexture = true;
    blob.diffuseColor = Color3.Black();
    blob.specularColor = Color3.Black();
    blob.disableLighting = true;
    blob.backFaceCulling = false;
    blob.alpha = 0.78;
    blob.disableDepthWrite = true;
    this.blobMat = blob;

    const soft = blob.clone('shared_blob_soft');
    soft.name = 'shared_blob_soft';
    soft.alpha = 0.42;
    this.blobSoftMat = soft;
  }

  private makeSoftTexture(name: string, size: number, draw: (ctx: Ctx2D) => void): DynamicTexture {
    const tex = new DynamicTexture(name, { width: size, height: size }, this.scene, false);
    const ctx = tex.getContext() as unknown as Ctx2D;
    ctx.clearRect(0, 0, size, size);
    draw(ctx);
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
    for (let i = 0; i < 22; i++) {
      const t = i / 21;
      const r = 36 + t * 84;
      const a0 = -1.05 + t * 0.62;
      const a1 = 1.05 - t * 0.62;
      ctx.beginPath();
      ctx.arc(128, 150, r, a0 - Math.PI * 0.5, a1 - Math.PI * 0.5);
      ctx.strokeStyle = `rgba(255,255,255,${(1 - t) * 0.62})`;
      ctx.lineWidth = 10 * (1 - t * 0.8);
      ctx.shadowColor = 'rgba(255,255,255,0.9)';
      ctx.shadowBlur = 8;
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
    g.addColorStop(0.72, 'rgba(255,255,255,0.92)');
    g.addColorStop(0.9, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 128, 128, 0, Math.PI * 2);
    ctx.fill();
    // Пунктирные руны на кольце.
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 5;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(128, 128, 104, a, a + 0.11);
      ctx.stroke();
    }
    tex.hasAlpha = true;
    tex.update();
    return tex;
  }

  private makeConeTexture(): DynamicTexture {
    const tex = new DynamicTexture('shared_cone', { width: 64, height: 256 }, this.scene, false);
    const ctx = tex.getContext() as unknown as Ctx2D;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.28)');
    g.addColorStop(0.7, 'rgba(255,255,255,0.08)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
    tex.hasAlpha = true;
    tex.update();
    return tex;
  }

  private makeSparkTexture(): DynamicTexture {
    const tex = new DynamicTexture('shared_spark', { width: 128, height: 128 }, this.scene, false);
    const ctx = tex.getContext() as unknown as Ctx2D;
    ctx.clearRect(0, 0, 128, 128);
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.translate(64, 64);
    ctx.scale(1, 0.22);
    ctx.translate(-64, -64);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    ctx.restore();
    tex.hasAlpha = true;
    tex.update();
    return tex;
  }

  private makePortalTexture(): DynamicTexture {
    const tex = new DynamicTexture('shared_portal_tex', { width: 256, height: 256 }, this.scene, false);
    const ctx = tex.getContext() as unknown as Ctx2D;
    ctx.clearRect(0, 0, 256, 256);
    ctx.translate(128, 128);
    // Спиральные рукава вихря.
    for (let arm = 0; arm < 3; arm++) {
      ctx.save();
      ctx.rotate((arm / 3) * Math.PI * 2);
      for (let i = 0; i < 26; i++) {
        const t = i / 25;
        const r = 12 + t * 104;
        const a = t * 3.1;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        const rad = 6 + (1 - t) * 20;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, `rgba(255,255,255,${(1 - t) * 0.5})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    // Яркое ядро.
    const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, 48);
    cg.addColorStop(0, 'rgba(255,255,255,0.95)');
    cg.addColorStop(0.4, 'rgba(255,255,255,0.45)');
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(0, 0, 50, 0, Math.PI * 2);
    ctx.fill();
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
      mat.emissiveColor = Color3.FromHexString(color);
    }
    return mat;
  }
}

// ─────────────────────────── Пол ───────────────────────────

export interface GroundTextures {
  diffuse: DynamicTexture;
  emissive: DynamicTexture;
}

function drawGroundMotifs(
  ctx: Ctx2D,
  em: Ctx2D,
  zone: GenZone,
  theme: ZoneTheme,
  px: number,
  pz: number,
): void {
  const accent = theme.accentColors;
  const rngA = (i: number) => rnd(i + zone.seed * 0.0013);

  for (let i = 0; i < zone.rooms.length; i++) {
    const room: GenRoom = zone.rooms[i];
    const rx = room.x1 * px;
    const rz = room.z1 * pz;
    const rw = (room.x2 - room.x1 + 1) * px;
    const rh = (room.z2 - room.z1 + 1) * pz;
    const col = accent[i % accent.length];
    const cx = rx + rw / 2;
    const cz = rz + rh / 2;
    const seedBase = room.cx * 31 + room.cz * 17 + i * 101;

    // ── Диффузные детали по комнатам ──
    ctx.save();
    ctx.beginPath();
    ctx.rect(rx + 4, rz + 4, rw - 8, rh - 8);
    ctx.clip();

    // Тёмные масляные пятна / мох / копоть.
    for (let k = 0; k < 5; k++) {
      const s = rngA(seedBase + k * 13);
      const sx = rx + s * rw;
      const sz = rz + rngA(seedBase + k * 29) * rh;
      const rr = px * (0.4 + s * 1.1);
      const g = ctx.createRadialGradient(sx, sz, 0, sx, sz, rr);
      const stain = theme.id === 'metro' ? 'rgba(20,48,32,0.35)' : theme.id === 'core' ? 'rgba(20,4,6,0.45)' : 'rgba(0,0,0,0.32)';
      g.addColorStop(0, stain);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(sx, sz, rr * 1.4, rr * 0.9, s * 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Трещины.
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1.4;
    for (let k = 0; k < 6; k++) {
      const s = rngA(seedBase + k * 37.1);
      let x = rx + s * rw;
      let z = rz + rngA(seedBase + k * 19.3) * rh;
      ctx.beginPath();
      ctx.moveTo(x, z);
      for (let seg = 0; seg < 6; seg++) {
        x += Math.cos(s * 20 + seg * 2.1) * px * 0.45;
        z += Math.sin(s * 13 + seg * 1.7) * pz * 0.45;
        ctx.lineTo(x, z);
      }
      ctx.stroke();
    }

    // Тематические детали.
    if (theme.id === 'streets' || theme.id === 'rooftop') {
      // Лужи с отражением неона.
      for (let k = 0; k < 3; k++) {
        const s = rngA(seedBase + 500 + k * 41);
        const qx = rx + s * rw;
        const qz = rz + rngA(seedBase + 500 + k * 57) * rh;
        const pr = px * (0.8 + s * 1.3);
        const g = ctx.createRadialGradient(qx, qz, 0, qx, qz, pr);
        g.addColorStop(0, 'rgba(8,10,18,0.75)');
        g.addColorStop(0.7, 'rgba(10,14,24,0.4)');
        g.addColorStop(1, 'rgba(10,12,18,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(qx, qz, pr * 1.5, pr * 0.8, s * 3, 0, Math.PI * 2);
        ctx.fill();
        // Отблеск-лужа в emissive.
        const c2 = accent[(i + k) % accent.length];
        const eg = em.createRadialGradient(qx, qz, 0, qx, qz, pr * 1.25);
        eg.addColorStop(0, hexToRgba(c2, 0.2));
        eg.addColorStop(0.45, hexToRgba(c2, 0.09));
        eg.addColorStop(1, 'rgba(0,0,0,0)');
        em.save();
        em.beginPath();
        em.rect(rx, rz, rw, rh);
        em.clip();
        em.fillStyle = eg;
        em.beginPath();
        em.ellipse(qx, qz, pr * 1.5, pr * 0.8, s * 3, 0, Math.PI * 2);
        em.fill();
        em.restore();
      }
      // Дорожная разметка (стрелки/полосы) в проходах.
      ctx.fillStyle = hexToRgba('#c8b26a', 0.32);
      const dirRight = rngA(seedBase + 900) > 0.5;
      for (let k = 0; k < 3; k++) {
        const lx = rx + rw * (dirRight ? 0.2 + k * 0.14 : 0.78 - k * 0.14);
        ctx.fillRect(lx, cz - pz * 0.18, px * 0.34, pz * 0.36);
      }
      // Крышка люка.
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rx + rw * 0.72, rz + rh * 0.7, px * 0.45, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(rx + rw * 0.72, rz + rh * 0.7, px * 0.32, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (theme.id === 'metro') {
      // Плитка с расшивкой и жёлтая линия безопасности у стен.
      ctx.strokeStyle = hexToRgba('#c9a13a', 0.5);
      ctx.lineWidth = Math.max(2, px * 0.12);
      ctx.setLineDash([px * 0.6, px * 0.35]);
      ctx.strokeRect(rx + px * 0.3, rz + pz * 0.3, rw - px * 0.6, rh - pz * 0.6);
      ctx.setLineDash([]);
      // Решётки стоков.
      for (let k = 0; k < 2; k++) {
        const gx = rx + rngA(seedBase + 70 + k * 13) * rw * 0.8 + rw * 0.1;
        const gz = rz + rngA(seedBase + 90 + k * 17) * rh * 0.8 + rh * 0.1;
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(gx - px * 0.45, gz - pz * 0.22, px * 0.9, pz * 0.44);
        ctx.strokeStyle = 'rgba(120,150,130,0.25)';
        ctx.lineWidth = 1;
        for (let s = 0; s < 5; s++) {
          ctx.beginPath();
          ctx.moveTo(gx - px * 0.4 + s * px * 0.18, gz - pz * 0.2);
          ctx.lineTo(gx - px * 0.4 + s * px * 0.18, gz + pz * 0.2);
          ctx.stroke();
        }
      }
    }
    if (theme.id === 'hub') {
      // Технические каналы и люки.
      ctx.strokeStyle = hexToRgba(theme.floorColors[2], 0.7);
      ctx.lineWidth = Math.max(2, px * 0.1);
      ctx.strokeRect(cx - rw * 0.28, cz - rh * 0.28, rw * 0.56, rh * 0.56);
      ctx.strokeStyle = hexToRgba(accent[i % accent.length], 0.35);
      ctx.lineWidth = Math.max(1.5, px * 0.06);
      for (let k = -2; k <= 2; k++) {
        ctx.beginPath();
        ctx.moveTo(cx + k * px * 0.9, cz - rh * 0.26);
        ctx.lineTo(cx + k * px * 0.9, cz - rh * 0.2);
        ctx.moveTo(cx + k * px * 0.9, cz + rh * 0.2);
        ctx.lineTo(cx + k * px * 0.9, cz + rh * 0.26);
        ctx.stroke();
      }
    }
    if (theme.id === 'core') {
      // Обсидиановые разломы в полу.
      for (let k = 0; k < 4; k++) {
        const s = rngA(seedBase + 300 + k * 17);
        const sx = cx + (s - 0.5) * rw * 0.5;
        const sz = cz + (rngA(seedBase + 300 + k * 53) - 0.5) * rh * 0.5;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(sx, sz);
        let x = sx;
        let z = sz;
        const pts: [number, number][] = [[x, z]];
        for (let seg = 0; seg < 5; seg++) {
          x += Math.cos(s * 9 + seg * 1.3) * px * 0.55;
          z += Math.sin(s * 7 + seg * 1.9) * pz * 0.55;
          ctx.lineTo(x, z);
          pts.push([x, z]);
        }
        ctx.stroke();
      }
    }

    // Центральный сигил в крупных комнатах.
    if (rw > px * 5 && rh > pz * 5) {
      const rr = Math.min(rw, rh) * 0.25;
      ctx.strokeStyle = hexToRgba(theme.floorColors[2], 0.5);
      ctx.lineWidth = Math.max(1.5, px * 0.05);
      ctx.beginPath();
      ctx.arc(cx, cz, rr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cz, rr * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rr * 0.62, cz + Math.sin(a) * rr * 0.62);
        ctx.lineTo(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
        ctx.stroke();
      }
      // Светящийся сигил в emissive.
      em.save();
      em.beginPath();
      em.rect(rx, rz, rw, rh);
      em.clip();
      em.strokeStyle = hexToRgba(col, 0.3);
      em.lineWidth = Math.max(1.5, px * 0.04);
      em.shadowColor = col;
      em.shadowBlur = 6;
      em.beginPath();
      em.arc(cx, cz, rr, 0, Math.PI * 2);
      em.stroke();
      em.beginPath();
      em.arc(cx, cz, rr * 0.62, 0, Math.PI * 2);
      em.stroke();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.2;
        em.beginPath();
        em.moveTo(cx + Math.cos(a) * rr * 0.62, cz + Math.sin(a) * rr * 0.62);
        em.lineTo(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr);
        em.stroke();
      }
      if (theme.id === 'core') {
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          em.beginPath();
          em.moveTo(cx + Math.cos(a) * rr * 0.2, cz + Math.sin(a) * rr * 0.2);
          em.lineTo(cx + Math.cos(a + 0.5) * rr * 0.85, cz + Math.sin(a + 0.5) * rr * 0.85);
          em.stroke();
        }
      }
      em.restore();
    }
    ctx.restore();
  }

  // Кромка комнат по стенам (без линий поперёк проёмов и пересечений смежных комнат).
  const edges = roomWallEdges(zone);
  ctx.save();
  ctx.strokeStyle = hexToRgba(theme.floorColors[2], 0.55);
  ctx.lineWidth = Math.max(2, px * 0.12);
  ctx.setLineDash([px * 0.9, px * 0.55]);
  ctx.beginPath();
  for (const e of edges) {
    if (e.horizontal) {
      const y = (e.z + e.inward * 0.16) * pz;
      ctx.moveTo(e.x * px, y);
      ctx.lineTo((e.x + e.len) * px, y);
    } else {
      const x = (e.x + e.inward * 0.16) * px;
      ctx.moveTo(x, e.z * pz);
      ctx.lineTo(x, (e.z + e.len) * pz);
    }
  }
  ctx.stroke();
  ctx.restore();

  em.save();
  em.lineWidth = Math.max(2, px * 0.055);
  em.shadowBlur = 7;
  for (const e of edges) {
    const col = accent[e.room % accent.length];
    em.strokeStyle = hexToRgba(col, 0.3);
    em.shadowColor = col;
    em.beginPath();
    if (e.horizontal) {
      const y = (e.z + e.inward * 0.1) * pz;
      em.moveTo(e.x * px, y);
      em.lineTo((e.x + e.len) * px, y);
    } else {
      const x = (e.x + e.inward * 0.1) * px;
      em.moveTo(x, e.z * pz);
      em.lineTo(x, (e.z + e.len) * pz);
    }
    em.stroke();
  }
  em.restore();
}

export function createGroundTextures(scene: Scene, zone: GenZone, theme: ZoneTheme): GroundTextures {
  const cw = 1280;
  const ch = Math.round((1280 * zone.gridH) / zone.gridW);
  const diffuseCanvas = makeCanvas(cw, ch);
  const emissiveCanvas = makeCanvas(cw, ch);
  const ctx = diffuseCanvas.ctx;
  const em = emissiveCanvas.ctx;
  const px = cw / zone.gridW;
  const pz = ch / zone.gridH;

  ctx.clearRect(0, 0, cw, ch);
  em.fillStyle = '#000000';
  em.fillRect(0, 0, cw, ch);

  // Утечка света из проёмов/коридоров (мягкие цветные пятна на emissive).
  const accent = theme.accentColors;

  // Базовая плитка пола по клеткам (4×4 подплитки на клетку для детализации).
  // Непроходимые клетки остаются прозрачными — там видна бездна под уровнем.
  const [f0, f1, fline] = theme.floorColors;
  for (let z = 0; z < zone.gridH; z++) {
    for (let x = 0; x < zone.gridW; x++) {
      if (!zone.nav.isWalk(x, z)) continue;
      const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
      const v = n - Math.floor(n);
      const base = v > 0.5 ? f0 : f1;
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const h = Math.sin((x * 4 + sx) * 37.719 + (z * 4 + sy) * 11.135) * 24634.6345;
          const hv = h - Math.floor(h);
          const px0 = Math.floor((x + sx * 0.25) * px);
          const pz0 = Math.floor((z + sy * 0.25) * pz);
          const px1 = Math.ceil((x + (sx + 1) * 0.25) * px);
          const pz1 = Math.ceil((z + (sy + 1) * 0.25) * pz);
          ctx.fillStyle = shade(base, (hv - 0.5) * 12);
          ctx.fillRect(px0, pz0, px1 - px0, pz1 - pz0);
          ctx.strokeStyle = hexToRgba(fline, 0.07 + hv * 0.08);
          ctx.lineWidth = 1;
          ctx.strokeRect(px0 + 0.5, pz0 + 0.5, px1 - px0 - 1, pz1 - pz0 - 1);
        }
      }
      ctx.strokeStyle = hexToRgba(fline, 0.26);
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.floor(x * px) + 0.5, Math.floor(z * pz) + 0.5, Math.ceil(px) - 1, Math.ceil(pz) - 1);
    }
  }

  drawGroundMotifs(ctx, em, zone, theme, px, pz);

  // Пятна грязи/шума поверх diffuse (только на полу, не на прозрачной бездне).
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * cw;
    const y = Math.random() * ch;
    if (!zone.nav.isWalk(Math.floor(x / px), Math.floor(y / pz))) continue;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect(x, y, 2 + Math.random() * 6, 1 + Math.random() * 3);
  }

  // Лёгкая самоподсветка базовой поверхности (пол не проваливается в черноту).
  em.save();
  em.globalCompositeOperation = 'lighter';
  em.globalAlpha = 0.17;
  em.drawImage(diffuseCanvas.canvas, 0, 0);
  em.restore();

  const diffuse = new DynamicTexture(`ground_${zone.seed}`, diffuseCanvas.canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  diffuse.hasAlpha = true;
  diffuse.anisotropicFilteringLevel = 8;
  diffuse.update();
  const emissive = new DynamicTexture(`ground_em_${zone.seed}`, emissiveCanvas.canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  emissive.anisotropicFilteringLevel = 4;
  emissive.update();
  return { diffuse, emissive };
}

// ─────────────────────────── Стены ───────────────────────────

export interface WallTextures {
  diffuse: DynamicTexture;
  emissive: DynamicTexture;
}

export function createWallTextures(scene: Scene, theme: ZoneTheme): WallTextures {
  const W = 512;
  const H = 512;
  const diffuseCanvas = makeCanvas(W, H);
  const emissiveCanvas = makeCanvas(W, H);
  const ctx = diffuseCanvas.ctx;
  const em = emissiveCanvas.ctx;
  const [base, trim] = theme.wallColors;
  const accent = theme.accentColors;

  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, shade(base, 22));
  grad.addColorStop(0.5, base);
  grad.addColorStop(1, shade(base, -24));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  em.fillStyle = '#000000';
  em.fillRect(0, 0, W, H);

  // Панели 4×4 с фасками.
  const cols = 4;
  const rows = 4;
  const pw = W / cols;
  const ph = H / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * pw;
      const y = r * ph;
      const v = 10 + rnd(r * 17 + c * 31 + theme.id.length) * 20;
      const g = ctx.createLinearGradient(x, y, x, y + ph);
      g.addColorStop(0, shade(base, v + 12));
      g.addColorStop(1, shade(base, v - 6));
      ctx.fillStyle = g;
      ctx.fillRect(x + 2, y + 2, pw - 4, ph - 4);
      // Фаска: светлая верхняя/левая кромка, тёмная нижняя/правая.
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 3, y + ph - 3);
      ctx.lineTo(x + 3, y + 3);
      ctx.lineTo(x + pw - 3, y + 3);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.moveTo(x + pw - 3, y + 3);
      ctx.lineTo(x + pw - 3, y + ph - 3);
      ctx.lineTo(x + 3, y + ph - 3);
      ctx.stroke();
      // Заклёпки по углам.
      ctx.fillStyle = 'rgba(230,220,190,0.22)';
      for (const [ox, oy] of [
        [11, 11],
        [pw - 12, 11],
        [11, ph - 12],
        [pw - 12, ph - 12],
      ]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Потёки, ржавчина, царапины.
  for (let i = 0; i < 26; i++) {
    const x = rnd(i * 7.1) * W;
    const y = ph * Math.floor(rnd(i * 3.7) * rows) + 6;
    const len = 24 + rnd(i * 11.3) * 120;
    const gg = ctx.createLinearGradient(0, y, 0, y + len);
    gg.addColorStop(0, 'rgba(0,0,0,0.28)');
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(x, y, 2 + rnd(i * 5.3) * 5, len);
  }
  for (let i = 0; i < 10; i++) {
    const x = rnd(i * 17.9) * W;
    const y = rnd(i * 23.1) * H;
    ctx.fillStyle = 'rgba(96,52,22,0.22)';
    ctx.beginPath();
    ctx.ellipse(x, y, 8 + rnd(i) * 22, 5 + rnd(i * 2) * 12, rnd(i * 3) * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1.2;
  for (let i = 5; i > 0; i--) {
    const s = rnd(i * 31.7);
    let x = s * W;
    let y = rnd(i * 13.3) * H;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += Math.cos(s * 20 + k * 2.1) * 16;
      y += Math.sin(s * 11 + k * 1.7) * 16;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Граффити / плакаты / знаки.
  for (let i = 0; i < 3; i++) {
    const x = 20 + rnd(i * 41.3) * (W - 140);
    const y = 40 + rnd(i * 57.7) * (H - 160);
    const col = accent[i % accent.length];
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = shade(base, -30);
    ctx.fillRect(x - 4, y - 4, 92, 58);
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, 84, 50);
    ctx.fillStyle = hexToRgba(col, 0.5);
    ctx.fillRect(x + 8, y + 10, 44, 6);
    ctx.fillRect(x + 8, y + 22, 66, 4);
    ctx.fillRect(x + 8, y + 31, 52, 4);
    ctx.restore();
  }

  // Верхний карниз и нижний плинтус.
  ctx.fillStyle = shade(base, 30);
  ctx.fillRect(0, 0, W, 18);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 18, W, 5);
  ctx.fillStyle = shade(base, -34);
  ctx.fillRect(0, H - 26, W, 26);
  ctx.fillStyle = hexToRgba(trim, 0.75);
  ctx.fillRect(0, H - 26, W, 3);

  // Трубы и кабель-каналы.
  ctx.strokeStyle = shade(base, -40);
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.82);
  ctx.lineTo(W, H * 0.82);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.82 - 3);
  ctx.lineTo(W, H * 0.82 - 3);
  ctx.stroke();
  for (let x = 32; x < W; x += 96) {
    ctx.fillStyle = shade(base, -55);
    ctx.fillRect(x, H * 0.82 - 8, 8, 16);
  }

  // ── Emissive: неоновые полосы, окна, индикаторы ──
  const stripY = 22 + Math.floor(rnd(theme.id.length * 7.3) * 3) * ph + ph * 0.42;
  const sc = accent[0];
  glowStroke(em, sc, 16, 5, () => {
    em.beginPath();
    em.moveTo(0, H - 42);
    em.lineTo(W, H - 42);
    em.stroke();
  });
  // Светящиеся панели-окна.
  for (let i = 0; i < 3; i++) {
    const c = Math.floor(rnd(i * 13.7 + theme.id.length) * cols);
    const r = Math.floor(rnd(i * 29.1 + 3) * rows);
    const x = c * pw + 10;
    const y = r * ph + 12;
    const col = accent[(i + 1) % accent.length];
    em.fillStyle = hexToRgba(col, 0.75);
    em.shadowColor = col;
    em.shadowBlur = 12;
    em.fillRect(x, y, pw - 20, 8);
    em.fillRect(x, y + 14, (pw - 20) * 0.6, 4);
    em.shadowBlur = 0;
  }
  // Маленькие индикаторы.
  for (let i = 0; i < 5; i++) {
    const x = 14 + rnd(i * 61.1 + 2) * (W - 28);
    const col = accent[i % accent.length];
    em.fillStyle = hexToRgba(col, 0.9);
    em.shadowColor = col;
    em.shadowBlur = 8;
    em.beginPath();
    em.arc(x, stripY, 3.2, 0, Math.PI * 2);
    em.fill();
    em.shadowBlur = 0;
  }

  // Лёгкая самоподсветка стен, чтобы рельеф читался в темноте.
  em.save();
  em.globalCompositeOperation = 'lighter';
  em.globalAlpha = 0.16;
  em.drawImage(diffuseCanvas.canvas, 0, 0);
  em.restore();

  const diffuse = new DynamicTexture(`wall_${theme.id}`, diffuseCanvas.canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  diffuse.update();
  const emissive = new DynamicTexture(`wall_em_${theme.id}`, emissiveCanvas.canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  emissive.update();
  return { diffuse, emissive };
}

// ─────────────────────────── Неон / вывески ───────────────────────────

export function createNeonTexture(scene: Scene, text: string, color: string, width = 512, height = 192): DynamicTexture {
  const { canvas, ctx } = makeCanvas(width, height);
  ctx.clearRect(0, 0, width, height);
  const pad = 10;
  // Подложка-панель.
  ctx.fillStyle = 'rgba(6,8,14,0.72)';
  roundRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 12);
  ctx.fill();
  // Внешняя неоновая рамка.
  glowStroke(ctx, color, 18, 5, () => {
    roundRect(ctx, pad + 4, pad + 4, width - pad * 2 - 8, height - pad * 2 - 8, 10);
    ctx.stroke();
  });
  ctx.strokeStyle = hexToRgba(color, 0.45);
  ctx.lineWidth = 1.5;
  roundRect(ctx, pad + 12, pad + 12, width - pad * 2 - 24, height - pad * 2 - 24, 7);
  ctx.stroke();
  // Уголковые акценты.
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  for (const [cx, cy, sx, sy] of [
    [pad + 16, pad + 16, 1, 1],
    [width - pad - 16, pad + 16, -1, 1],
    [pad + 16, height - pad - 16, 1, -1],
    [width - pad - 16, height - pad - 16, -1, -1],
  ]) {
    ctx.beginPath();
    ctx.moveTo(cx + sx * 14, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + sy * 14);
    ctx.stroke();
  }

  const lines = text.split(' ');
  const long = text.length > 12 && lines.length > 1;
  const fontMain = long ? Math.min(58, (width * 0.8) / Math.max(5, lines[0].length * 0.68)) : Math.min(height * 0.44, (width * 0.8) / Math.max(3, text.length * 0.62));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${fontMain}px "Arial Black", "Segoe UI", Impact, sans-serif`;
  const drawLine = (str: string, y: number, size: number) => {
    ctx.font = `900 ${size}px "Arial Black", "Segoe UI", Impact, sans-serif`;
    ctx.shadowColor = color;
    ctx.shadowBlur = 26;
    ctx.lineWidth = Math.max(4, size * 0.14);
    ctx.strokeStyle = color;
    ctx.strokeText(str, width / 2, y);
    ctx.shadowBlur = 10;
    ctx.strokeText(str, width / 2, y);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(str, width / 2, y);
    ctx.fillStyle = hexToRgba(color, 0.35);
    ctx.fillText(str, width / 2, y + 1.5);
  };
  if (long) {
    drawLine(lines[0], height * 0.38, fontMain);
    drawLine(lines.slice(1).join(' '), height * 0.72, fontMain * 0.82);
  } else {
    drawLine(text, height * 0.5, fontMain);
  }
  // Декоративные точки.
  ctx.fillStyle = hexToRgba(color, 0.8);
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.arc(width / 2 + i * 18, height - pad - 20, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new DynamicTexture(`neon_${text}_${color}`, canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}

function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ─────────────────────────── Небо и скайлайн ───────────────────────────

export function createSkyTexture(scene: Scene, theme: ZoneTheme): DynamicTexture {
  const W = 1024;
  const H = 512;
  const { canvas, ctx } = makeCanvas(W, H);
  const top = shade(theme.fogColor, -6);
  const horizon = shade(theme.hemiColor, -95);
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#020308');
  grad.addColorStop(0.45, top);
  grad.addColorStop(0.72, horizon);
  grad.addColorStop(0.8, shade(theme.accentColors[0], -120));
  grad.addColorStop(1, '#020308');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  const accent = theme.accentColors;
  // Туманности.
  for (let i = 0; i < 8; i++) {
    const x = rnd(i * 13.7 + 2) * W;
    const y = H * (0.15 + rnd(i * 7.3) * 0.5);
    const r = 90 + rnd(i * 3.1) * 170;
    const col = accent[i % accent.length];
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, hexToRgba(col, 0.14));
    g.addColorStop(0.55, hexToRgba(col, 0.05));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Звёзды.
  for (let i = 0; i < 380; i++) {
    const x = rnd(i * 3.17 + 1) * W;
    const y = rnd(i * 5.31 + 7) * H * 0.68;
    const a = 0.25 + rnd(i * 9.7) * 0.75;
    const s = rnd(i * 11.3) > 0.92 ? 2 : 1;
    ctx.fillStyle = `rgba(220,230,255,${a})`;
    ctx.fillRect(x, y, s, s);
  }
  // Луна / светило.
  const mx = W * 0.72;
  const my = H * 0.24;
  const mg = ctx.createRadialGradient(mx, my, 4, mx, my, 92);
  mg.addColorStop(0, 'rgba(255,244,214,0.95)');
  mg.addColorStop(0.24, 'rgba(255,226,170,0.5)');
  mg.addColorStop(0.5, 'rgba(200,160,110,0.14)');
  mg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = mg;
  ctx.beginPath();
  ctx.arc(mx, my, 92, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,240,210,0.9)';
  ctx.beginPath();
  ctx.arc(mx, my, 26, 0, Math.PI * 2);
  ctx.fill();
  // Разлом в небе для Ядра / уличных тем.
  if (theme.id === 'core' || theme.id === 'streets' || theme.id === 'rooftop') {
    ctx.save();
    ctx.strokeStyle = theme.id === 'core' ? '#ff5a2a' : hexToRgba(accent[0], 0.7);
    ctx.shadowColor = ctx.strokeStyle as string;
    ctx.shadowBlur = 24;
    ctx.lineWidth = theme.id === 'core' ? 7 : 2.5;
    ctx.beginPath();
    let x = W * 0.22;
    let y = H * 0.12;
    ctx.moveTo(x, y);
    for (let i = 0; i < 9; i++) {
      x += 16 + rnd(i * 7.7) * 26;
      y += (rnd(i * 3.3) - 0.42) * 34;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    if (theme.id === 'core') {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(W * 0.32, H * 0.26, 120, 34, -0.35, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
  // Дальние огни города у горизонта.
  for (let i = 0; i < 140; i++) {
    const x = rnd(i * 2.7 + 5) * W;
    const y = H * (0.72 + rnd(i * 4.1) * 0.08);
    const col = accent[Math.floor(rnd(i * 6.1) * accent.length)];
    ctx.fillStyle = hexToRgba(col, 0.25 + rnd(i * 8.3) * 0.4);
    ctx.fillRect(x, y, 2 + rnd(i) * 3, 2 + rnd(i * 2) * 4);
  }
  const tex = new DynamicTexture(`sky_${theme.id}`, canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  tex.update();
  return tex;
}

export function createSkylineTextures(scene: Scene, theme: ZoneTheme): WallTextures {
  const W = 128;
  const H = 256;
  const diffuseCanvas = makeCanvas(W, H);
  const emissiveCanvas = makeCanvas(W, H);
  const ctx = diffuseCanvas.ctx;
  const em = emissiveCanvas.ctx;
  const base = shade(theme.wallColors[0], -22);
  ctx.fillStyle = shade(base, 8);
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 0; y < H; y += 32) ctx.fillRect(0, y, W, 3);
  em.fillStyle = '#000';
  em.fillRect(0, 0, W, H);
  const accent = theme.accentColors;
  const cols = 4;
  const rows = 8;
  const cw = W / cols;
  const chh = H / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = rnd(r * 7.1 + c * 13.3 + theme.id.length);
      if (v > 0.5) {
        const warm = rnd(r * 3.3 + c * 7.7) > 0.45;
        const col = warm ? '#ffd9a0' : accent[Math.floor(rnd(r + c * 3.1) * accent.length)];
        em.fillStyle = hexToRgba(col, 0.35 + v * 0.55);
        em.fillRect(c * cw + 4, r * chh + 5, cw - 8, chh - 10);
      }
    }
  }
  // Крупная вывеска-полоса на некоторых фасадах.
  if (rnd(theme.id.length * 3.1) > 0.3) {
    const col = accent[0];
    em.fillStyle = hexToRgba(col, 0.85);
    em.shadowColor = col;
    em.shadowBlur = 10;
    em.fillRect(6, H * 0.1, W - 12, 7);
    em.shadowBlur = 0;
  }
  const diffuse = new DynamicTexture(`skyline_${theme.id}`, diffuseCanvas.canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  diffuse.update();
  const emissive = new DynamicTexture(`skyline_em_${theme.id}`, emissiveCanvas.canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  emissive.update();
  return { diffuse, emissive };
}

export function createBumpTexture(scene: Scene, name: string): DynamicTexture {
  const S = 256;
  const { canvas, ctx } = makeCanvas(S, S);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);
  // Крупный шум.
  for (let i = 0; i < 2600; i++) {
    const x = rnd(i * 1.7) * S;
    const y = rnd(i * 3.1 + 5) * S;
    const v = Math.floor(96 + rnd(i * 7.3) * 64);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    const s = 1 + rnd(i * 2.3) * 3;
    ctx.fillRect(x, y, s, s);
  }
  // Швы/царапины.
  ctx.strokeStyle = 'rgba(40,40,40,0.6)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (i / 5) * S);
    ctx.lineTo(S, (i / 5) * S);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo((i / 5) * S, 0);
    ctx.lineTo((i / 5) * S, S);
    ctx.stroke();
  }
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = `rgba(${rnd(i) > 0.5 ? '210,210,210' : '50,50,50'},0.5)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    let x = rnd(i * 9.1) * S;
    let y = rnd(i * 5.7) * S;
    ctx.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += (rnd(i * 3 + k * 2.1) - 0.5) * 26;
      y += (rnd(i * 7 + k * 1.3) - 0.5) * 26;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new DynamicTexture(name, canvas, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  tex.update();
  return tex;
}

export function rgba(hex: string, a: number): string {
  return hexToRgba(hex, a);
}

export function shadeHex(hex: string, amount: number): string {
  return shade(hex, amount);
}
