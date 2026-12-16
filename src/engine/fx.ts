import {
  Color3,
  Color4,
  LinesMesh,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import type { SharedAssets } from './textures';
import type { ZoneTheme } from '../content/zones';
import type { Vec2 } from '../types';
import { Rng } from '../core/rng';

interface Transient {
  age: number;
  life: number;
  update(t: number, dt: number): void;
  dispose(): void;
}

interface BurstOpts {
  count?: number;
  y?: number;
  speed?: number;
  size?: number;
  life?: number;
  up?: number;
  gravity?: number;
}

function color4(hex: string, alpha = 1): Color4 {
  const c = Color3.FromHexString(hex);
  return new Color4(c.r, c.g, c.b, alpha);
}

// Визуальные эффекты: вспышки, кольца, телеграфы, молнии, всплывающие числа
// в мире не хранятся — числа рисует UI.
export class Fx {
  private readonly scene: Scene;
  private readonly assets: SharedAssets;
  private readonly rng = new Rng(0x1f2e3d4c);
  private items: Transient[] = [];
  private ambient: ParticleSystem | null = null;
  private ambientEmitter: Vector3 | null = null;
  private seq = 0;

  constructor(scene: Scene, assets: SharedAssets) {
    this.scene = scene;
    this.assets = assets;
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      if (it.age >= it.life) {
        it.dispose();
        this.items.splice(i, 1);
      } else {
        it.update(it.age / it.life, dt);
      }
    }
  }

  clear(): void {
    for (const it of this.items) it.dispose();
    this.items = [];
    if (this.ambient) {
      this.ambient.stop();
      this.ambient.dispose();
      this.ambient = null;
      this.ambientEmitter = null;
    }
  }

  setAmbient(theme: ZoneTheme): void {
    if (this.ambient) {
      this.ambient.stop();
      this.ambient.dispose();
      this.ambient = null;
    }
    const ps = new ParticleSystem(`ambient_${this.seq++}`, 180, this.scene);
    ps.particleTexture = this.assets.particleTex;
    this.ambientEmitter = new Vector3(0, 0, 0);
    ps.emitter = this.ambientEmitter;
    ps.minEmitBox = new Vector3(-16, 0.2, -12);
    ps.maxEmitBox = new Vector3(16, 2, 12);

    let col = '#9fb6ff';
    let up = 0.35;
    let rate = 14;
    let size = 0.12;
    if (theme.ambientParticles === 'embers') {
      col = theme.accentColors[0];
      up = 1.1;
      rate = 26;
      size = 0.14;
    } else if (theme.ambientParticles === 'sparks') {
      col = theme.accentColors[1] ?? '#ffd75e';
      up = 0.8;
      rate = 20;
    }
    ps.color1 = color4(col, 0.75);
    ps.color2 = color4('#ffffff', 0.35);
    ps.colorDead = color4(col, 0);
    ps.minSize = size * 0.5;
    ps.maxSize = size * 1.6;
    ps.minLifeTime = 3.5;
    ps.maxLifeTime = 7;
    ps.emitRate = rate;
    ps.direction1 = new Vector3(-0.35, up, -0.35);
    ps.direction2 = new Vector3(0.35, up + 0.4, 0.35);
    ps.minEmitPower = 0.15;
    ps.maxEmitPower = 0.65;
    ps.gravity = new Vector3(0, theme.ambientParticles === 'embers' ? 0.25 : -0.02, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.start();
    this.ambient = ps;
  }

  setAmbientCenter(pos: Vec2): void {
    if (this.ambientEmitter) this.ambientEmitter.set(pos.x, 0, pos.z);
  }

  private addParticleSystem(ps: ParticleSystem, life: number): void {
    this.items.push({
      age: 0,
      life,
      update: () => {},
      dispose: () => {
        ps.stop();
        ps.dispose();
      },
    });
  }

  burst(pos: Vec2, color: string, opts: BurstOpts = {}): void {
    const count = opts.count ?? 10;
    const y = opts.y ?? 1.0;
    const speed = opts.speed ?? 5;
    const size = opts.size ?? 0.22;
    const life = opts.life ?? 0.55;
    const up = opts.up ?? 0.8;
    const gravity = opts.gravity ?? 6;
    const ps = new ParticleSystem(`fx_burst_${this.seq++}`, count * 2 + 8, this.scene);
    ps.particleTexture = this.assets.particleTex;
    ps.emitter = new Vector3(pos.x, y, pos.z);
    ps.minEmitBox = new Vector3(-0.15, -0.15, -0.15);
    ps.maxEmitBox = new Vector3(0.15, 0.15, 0.15);
    ps.color1 = color4(color, 1);
    ps.color2 = color4(color, 0.7);
    ps.colorDead = color4(color, 0);
    ps.minSize = size * 0.5;
    ps.maxSize = size * 1.5;
    ps.minLifeTime = life * 0.55;
    ps.maxLifeTime = life;
    ps.emitRate = 0;
    ps.manualEmitCount = count;
    ps.direction1 = new Vector3(-1, up, -1);
    ps.direction2 = new Vector3(1, up + 0.7, 1);
    ps.minEmitPower = speed * 0.35;
    ps.maxEmitPower = speed;
    ps.gravity = new Vector3(0, -gravity, 0);
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.start();
    this.addParticleSystem(ps, life + 0.15);
  }

  ring(pos: Vec2, color: string, opts: { radius?: number; duration?: number; y?: number; startScale?: number; endScale?: number } = {}): void {
    const radius = opts.radius ?? 3;
    const duration = opts.duration ?? 0.45;
    const plane = MeshBuilder.CreatePlane(`fx_ring_${this.seq++}`, { size: 2 }, this.scene);
    plane.rotation.x = Math.PI / 2;
    plane.position.set(pos.x, opts.y ?? 0.08, pos.z);
    const mat = this.assets.additiveMaterial(`fx_ring_mat_${this.seq}`, color, 1, this.assets.ringTex);
    plane.material = mat;
    plane.isPickable = false;
    const startScale = opts.startScale ?? 0.25;
    const endScale = opts.endScale ?? 1.15;
    this.items.push({
      age: 0,
      life: duration,
      update: (t) => {
        const s = radius * (startScale + (endScale - startScale) * (1 - Math.pow(1 - t, 2)));
        plane.scaling.set(s, s, s);
        mat.alpha = (1 - t) * 0.95;
      },
      dispose: () => {
        plane.dispose();
        mat.dispose();
      },
    });
  }

  explosion(pos: Vec2, radius: number, color: string): void {
    this.ring(pos, color, { radius, duration: 0.5, endScale: 1.05 });
    this.ring(pos, color, { radius: radius * 0.7, duration: 0.32, startScale: 0.1, endScale: 1.1 });
    this.burst(pos, color, { count: Math.min(26, 10 + Math.round(radius * 3)), speed: 5 + radius, size: 0.3, life: 0.65, up: 0.9 });
    this.burst(pos, '#ffffff', { count: 6, speed: 7, size: 0.18, life: 0.35, up: 1.2 });
  }

  telegraph(pos: Vec2, radius: number, duration: number, color: string): void {
    const plane = MeshBuilder.CreatePlane(`fx_tel_${this.seq++}`, { size: 2 }, this.scene);
    plane.rotation.x = Math.PI / 2;
    plane.position.set(pos.x, 0.06, pos.z);
    plane.scaling.set(radius, radius, radius);
    const mat = this.assets.additiveMaterial(`fx_tel_mat_${this.seq}`, color, 0.5, this.assets.ringTex);
    plane.material = mat;
    plane.isPickable = false;

    const fill = MeshBuilder.CreateDisc(`fx_tel_fill_${this.seq++}`, { radius: 1, tessellation: 28 }, this.scene);
    fill.rotation.x = Math.PI / 2;
    fill.position.set(pos.x, 0.05, pos.z);
    fill.scaling.set(radius, radius, radius);
    const fillMat = this.assets.additiveMaterial(`fx_tel_fill_mat_${this.seq}`, color, 0.16);
    fill.material = fillMat;
    fill.isPickable = false;

    this.items.push({
      age: 0,
      life: duration,
      update: (t) => {
        const pulse = 0.55 + 0.35 * Math.sin(t * Math.PI * 8);
        mat.alpha = pulse;
        fillMat.alpha = 0.08 + 0.2 * t;
        fill.scaling.set(radius * (0.15 + 0.85 * t), radius * (0.15 + 0.85 * t), radius * (0.15 + 0.85 * t));
      },
      dispose: () => {
        plane.dispose();
        mat.dispose();
        fill.dispose();
        fillMat.dispose();
      },
    });
  }

  slash(pos: Vec2, dir: Vec2, range: number, color: string, arcDeg = 120): void {
    const plane = MeshBuilder.CreatePlane(`fx_slash_${this.seq++}`, { size: 1 }, this.scene);
    plane.rotation.x = Math.PI / 2;
    const yaw = Math.atan2(dir.x, dir.z);
    plane.rotation.y = yaw;
    plane.position.set(pos.x + dir.x * range * 0.32, 0.14, pos.z + dir.z * range * 0.32);
    const mat = this.assets.additiveMaterial(`fx_slash_mat_${this.seq}`, color, 1, this.assets.slashTex);
    plane.material = mat;
    plane.isPickable = false;
    const baseSize = range * (arcDeg > 150 ? 2.6 : 2.1);
    this.items.push({
      age: 0,
      life: 0.24,
      update: (t) => {
        const s = baseSize * (0.75 + t * 0.35);
        plane.scaling.set(s, s * 0.95, s);
        mat.alpha = (1 - t) * (1 - t) * 1.2;
      },
      dispose: () => {
        plane.dispose();
        mat.dispose();
      },
    });
  }

  beam(a: Vec2, b: Vec2, color: string, duration = 0.18): void {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    const box = MeshBuilder.CreateBox(`fx_beam_${this.seq++}`, { width: 0.16, height: 0.16, depth: len }, this.scene);
    box.position.set((a.x + b.x) / 2, 0.9, (a.z + b.z) / 2);
    box.rotation.y = Math.atan2(dx, dz);
    const mat = this.assets.additiveMaterial(`fx_beam_mat_${this.seq}`, color, 1);
    box.material = mat;
    box.isPickable = false;
    this.items.push({
      age: 0,
      life: duration,
      update: (t) => {
        mat.alpha = (1 - t) * 1.1;
        box.scaling.x = 1 - t * 0.6;
        box.scaling.y = 1 - t * 0.6;
      },
      dispose: () => {
        box.dispose();
        mat.dispose();
      },
    });
  }

  lightning(a: Vec2, b: Vec2, color: string): void {
    const pts: Vector3[] = [];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const segs = 6;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const jitter = i === 0 || i === segs ? 0 : this.rng.range(-0.75, 0.75);
      pts.push(new Vector3(a.x + dx * t + nx * jitter, 0.85, a.z + dz * t + nz * jitter));
    }
    const lines: LinesMesh = MeshBuilder.CreateLines(`fx_light_${this.seq++}`, { points: pts }, this.scene);
    lines.color = Color3.FromHexString(color);
    lines.alpha = 1;
    lines.isPickable = false;
    this.items.push({
      age: 0,
      life: 0.22,
      update: (t) => {
        lines.alpha = (1 - t) * (0.6 + 0.4 * Math.random());
      },
      dispose: () => lines.dispose(),
    });
  }

  heal(pos: Vec2, color = '#7dffb0'): void {
    this.ring(pos, color, { radius: 2.2, duration: 0.55, startScale: 0.15, endScale: 1 });
    this.burst(pos, color, { count: 12, speed: 2.2, size: 0.2, life: 0.8, up: 2, gravity: -1.2 });
  }

  dashTrail(pos: Vec2, color: string): void {
    this.burst(pos, color, { count: 5, speed: 1.6, size: 0.28, life: 0.4, y: 0.7, up: 0.4, gravity: 1 });
    this.ring(pos, color, { radius: 1.2, duration: 0.3, startScale: 0.5, endScale: 1 });
  }

  portalBurst(pos: Vec2, color: string): void {
    this.ring(pos, color, { radius: 3.4, duration: 0.8, startScale: 0.1, endScale: 1.1 });
    this.ring(pos, color, { radius: 2.2, duration: 0.6, startScale: 1.1, endScale: 0.1 });
    this.burst(pos, color, { count: 26, speed: 4.5, size: 0.3, life: 0.9, y: 0.4, up: 2.2, gravity: -1 });
  }

  deathBurst(pos: Vec2, color: string): void {
    this.burst(pos, color, { count: 18, speed: 5.5, size: 0.28, life: 0.7, y: 0.9, up: 1.1 });
    this.ring(pos, color, { radius: 1.7, duration: 0.4, startScale: 0.3, endScale: 1 });
  }

  sparkle(pos: Vec2, color: string): void {
    this.burst(pos, color, { count: 5, speed: 1.4, size: 0.18, life: 0.5, y: 0.4, up: 1.4, gravity: -0.5 });
  }

  /** Создать светящуюся сферу-снаряд (меш возвращается, владелец сам управляет позицией). */
  makeProjectileMesh(color: string, size: number, kind: 'orb' | 'bolt' | 'bullet' | 'wave'): { node: TransformNode; dispose: () => void } {
    const node = new TransformNode(`proj_${this.seq++}`, this.scene);
    const mat = this.assets.additiveMaterial(`proj_mat_${this.seq++}`, color, 1, this.assets.glowTex);
    const parts: Mesh[] = [];
    if (kind === 'wave') {
      const disc = MeshBuilder.CreateDisc(`proj_wave_${this.seq++}`, { radius: size * 1.5, tessellation: 14 }, this.scene);
      disc.rotation.x = Math.PI / 2;
      disc.material = this.assets.additiveMaterial(`proj_wavemat_${this.seq++}`, color, 0.9, this.assets.ringTex);
      disc.parent = node;
      parts.push(disc);
    }
    const core = MeshBuilder.CreateSphere(`proj_core_${this.seq++}`, { diameter: size * (kind === 'orb' ? 1.7 : 1.1), segments: 6 }, this.scene);
    core.material = mat;
    core.parent = node;
    core.isPickable = false;
    parts.push(core);
    const glowMat = this.assets.additiveMaterial(`proj_glowmat_${this.seq++}`, color, 0.85, this.assets.glowTex);
    const glow = MeshBuilder.CreatePlane(`proj_glow_${this.seq++}`, { size: size * 4 }, this.scene);
    glow.billboardMode = Mesh.BILLBOARDMODE_ALL;
    glow.material = glowMat;
    glow.parent = node;
    glow.position.y = 1;
    glow.isPickable = false;
    parts.push(glow);
    return {
      node,
      dispose: () => {
        node.dispose(false, false);
        mat.dispose();
        glowMat.dispose();
        for (const p of parts) {
          const pm = p.material;
          p.dispose();
          if (pm && pm !== mat && pm !== glowMat) pm.dispose();
        }
      },
    };
  }
}
