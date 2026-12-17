import type { TransformNode } from '@babylonjs/core';
import type { BuffMods, Vec2 } from '../types';
import { clamp, dist, norm2 } from '../types';
import type { Game } from './game';
import type { Enemy } from './enemy';
import type { Player } from './player';
import type { SfxName } from '../core/audio';

export interface MeleeOpts {
  color?: string;
  fx?: 'slash' | 'slam' | 'spin';
  stun?: number;
  knockback?: number;
  shake?: number;
}

export interface SlowSpec {
  factor: number;
  duration: number;
}

export interface ExplodeOpts {
  delay?: number;
  telegraph?: boolean;
  color?: string;
  shake?: number;
  stun?: number;
  knockback?: number;
  slow?: SlowSpec;
  fx?: 'nova' | 'slam' | 'spin' | 'meteor' | 'mine' | 'rain' | 'bell';
}

export interface ProjectileOpts {
  owner: 'player' | 'enemy';
  pos: Vec2;
  dir: Vec2;
  speed: number;
  range: number;
  radius?: number;
  mult?: number;
  raw?: number;
  color: string;
  kind?: 'orb' | 'bolt' | 'bullet' | 'wave';
  pierce?: number;
  explodeRadius?: number;
  count?: number;
  spreadDeg?: number;
  onHit?: (enemy: Enemy, pos: Vec2) => void;
  knockback?: number;
  stun?: number;
}

export interface EnemyProjectileOpts {
  pos: Vec2;
  dir: Vec2;
  speed: number;
  range: number;
  raw: number;
  color: string;
  count?: number;
  spreadDeg?: number;
  radius?: number;
  kind?: 'orb' | 'bolt' | 'bullet' | 'wave';
}

interface ActiveProjectile {
  owner: 'player' | 'enemy';
  pos: Vec2;
  dir: Vec2;
  speed: number;
  remaining: number;
  radius: number;
  mult: number;
  raw: number;
  color: string;
  pierce: number;
  explodeRadius: number;
  hitIds: Set<number>;
  visual: { node: TransformNode; dispose: () => void };
  onHit?: (enemy: Enemy, pos: Vec2) => void;
  knockback: number;
  stun: number;
  tags: string[];
  rankMult: number;
  dead: boolean;
}

interface PendingAction {
  at: number;
  fn: () => void;
}

// Боевое ядро: урон, криты, ближние дуги, взрывы с телеграфами, снаряды,
// рывки, баффы и эффекты специальных свойств предметов.
export class Combat {
  private readonly game: Game;
  private projectiles: ActiveProjectile[] = [];
  private pending: PendingAction[] = [];
  private castTags: string[] = [];
  private castRankMult = 1;

  constructor(game: Game) {
    this.game = game;
  }

  setCastContext(tags: string[], rankMult = 1): void {
    this.castTags = tags;
    this.castRankMult = rankMult;
  }

  clearCastContext(): void {
    this.castTags = [];
    this.castRankMult = 1;
  }

  private withCast<T>(tags: string[], rankMult: number, fn: () => T): T {
    const prevTags = this.castTags;
    const prevRank = this.castRankMult;
    this.castTags = tags;
    this.castRankMult = rankMult;
    try {
      return fn();
    } finally {
      this.castTags = prevTags;
      this.castRankMult = prevRank;
    }
  }

  private withTags<T>(tags: string[], fn: () => T): T {
    return this.withCast(tags, this.castRankMult, fn);
  }

  reset(): void {
    for (const pr of this.projectiles) pr.visual.dispose();
    this.projectiles = [];
    this.pending = [];
    this.castTags = [];
    this.castRankMult = 1;
  }

  update(dt: number): void {
    const now = this.game.time;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.pending[i].at <= now) {
        const fn = this.pending[i].fn;
        this.pending.splice(i, 1);
        fn();
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      this.updateProjectile(pr, dt);
      if (pr.dead) {
        this.projectiles.splice(i, 1);
      } else {
        pr.visual.node.position.set(pr.pos.x, 1.0, pr.pos.z);
      }
    }
  }

  private updateProjectile(pr: ActiveProjectile, dt: number): void {
    const move = pr.speed * dt;
    const stepLen = Math.max(0.4, pr.radius + 0.25);
    const steps = Math.max(1, Math.ceil(move / stepLen));
    const step = move / steps;
    const nav = this.game.zone.nav;

    for (let s = 0; s < steps && !pr.dead; s++) {
      pr.pos.x += pr.dir.x * step;
      pr.pos.z += pr.dir.z * step;
      pr.remaining -= step;
      if (nav.circleBlocked(pr.pos.x, pr.pos.z, 0.1)) {
        this.projectileImpact(pr);
        return;
      }
      if (pr.owner === 'player') {
        for (const e of this.game.enemies) {
          if (e.dead || pr.hitIds.has(e.uid)) continue;
          if (dist(pr.pos, e.pos) > pr.radius + e.radius) continue;
          pr.hitIds.add(e.uid);
          if (pr.explodeRadius > 0) {
            this.detonate(pr, { x: e.pos.x, z: e.pos.z });
            return;
          }
          this.withCast(pr.tags, pr.rankMult, () => this.playerDamage(e, pr.mult));
          if (pr.stun) this.stunEnemy(e, pr.stun);
          if (pr.knockback) e.knockback(pr.pos, pr.knockback);
          pr.onHit?.(e, { ...pr.pos });
          this.game.fx.burst(pr.pos, pr.color, { count: 4, speed: 3, size: 0.18, life: 0.3, y: 1.0, up: 0.4 });
          if (pr.pierce > 0) pr.pierce--;
          else {
            this.game.audio.play('hit');
            pr.dead = true;
            pr.visual.dispose();
            return;
          }
        }
      } else {
        const pl = this.game.player;
        if (pl && !pl.dead && dist(pr.pos, pl.pos) <= pr.radius + 0.5) {
          if (pr.explodeRadius > 0) {
            this.detonate(pr, { ...pr.pos });
            return;
          }
          this.damagePlayer(pr.raw, undefined, false);
          this.game.fx.burst(pr.pos, pr.color, { count: 4, speed: 3, size: 0.2, life: 0.3, y: 1.0, up: 0.4 });
          this.game.audio.play('hit');
          pr.dead = true;
          pr.visual.dispose();
          return;
        }
      }
      if (pr.remaining <= 0) {
        this.projectileImpact(pr);
        return;
      }
    }
  }

  private projectileImpact(pr: ActiveProjectile): void {
    if (pr.explodeRadius > 0) {
      this.detonate(pr, { ...pr.pos });
      return;
    }
    this.game.fx.burst(pr.pos, pr.color, { count: 3, speed: 2, size: 0.16, life: 0.25, y: 1.0, up: 0.3 });
    pr.dead = true;
    pr.visual.dispose();
  }

  private detonate(pr: ActiveProjectile, pos: Vec2): void {
    pr.dead = true;
    pr.visual.dispose();
    if (pr.owner === 'player') {
      this.withCast(pr.tags, pr.rankMult, () => {
        this.explodeImmediate(pos, pr.explodeRadius, pr.mult, { color: pr.color, shake: 3 });
      });
    } else {
      this.game.fx.explosion(pos, pr.explodeRadius, pr.color);
      this.game.audio.play('explosion');
      this.game.render.addShake(3);
      const pl = this.game.player;
      if (pl && !pl.dead && dist(pl.pos, pos) <= pr.explodeRadius + 0.4) {
        this.damagePlayer(pr.raw, undefined, false);
      }
    }
  }

  /** Урон по врагу от игрока с учётом всех множителей, критов и свойств предметов. */
  playerDamage(enemy: Enemy, mult: number): number {
    if (enemy.dead) return 0;
    const p = this.game.player;
    if (!p || p.dead) return 0;
    const s = p.stats;
    const bm = p.buffMods();
    let raw = s.weaponAvg * s.damageMult * mult * (1 + s.skillDamage / 100) * bm.damageMult * this.castRankMult;
    if (s.special.meleeDamage && this.castTags.includes('melee')) raw *= 1 + s.special.meleeDamage / 100;
    if (s.special.aoeDamage && this.castTags.includes('aoe')) raw *= 1 + s.special.aoeDamage / 100;
    if (s.special.eliteDamage && (enemy.elite || enemy.isBoss)) raw *= 1 + s.special.eliteDamage / 100;
    const critChance = clamp(s.critChance + bm.critChanceAdd, 0, 1);
    const crit = this.game.rng.chance(critChance);
    if (crit) raw *= 1 + s.critDamage;
    const pos = { x: enemy.pos.x, z: enemy.pos.z };
    enemy.takeDamage(raw, { crit, fromPlayer: true });
    if (crit) this.game.audio.play('crit', { vol: 0.85 });
    if (!p.dead) {
      if (s.lifeOnHit > 0) p.heal(s.lifeOnHit, true);
      if (s.special.lifeSteal) p.heal(raw * (s.special.lifeSteal / 100), true);
    }
    if (crit && s.special.critNova) {
      this.withTags([], () => {
        this.explodeImmediate(pos, 2.7, 1.0, { color: '#ffd75e', canProcCritNova: false });
      });
      this.game.fx.ring(pos, '#ffd75e', { radius: 2.7, duration: 0.35 });
      this.game.audio.play('lightning');
    }
    return raw;
  }

  explodeImmediate(pos: Vec2, radius: number, mult: number, opts: { color?: string; shake?: number; canProcCritNova?: boolean; sfx?: SfxName | null } = {}): number {
    const color = opts.color ?? '#ffb347';
    let hits = 0;
    for (const e of this.game.enemies) {
      if (e.dead) continue;
      if (dist(e.pos, pos) <= radius + e.radius) {
        if (opts.canProcCritNova === false) {
          // Вторичные взрывы (эхо крита) не запускают новые эхо-взрывы.
          this.withTags([], () => {
            this.playerDamageNoNova(e, mult);
          });
        } else {
          this.playerDamage(e, mult);
        }
        hits++;
      }
    }
    this.game.fx.explosion(pos, radius, color);
    if (opts.shake) this.game.render.addShake(opts.shake);
    if (opts.sfx !== null) this.game.audio.play(opts.sfx ?? 'explosion');
    if (hits > 0 && opts.sfx === undefined) this.game.audio.play('hit');
    return hits;
  }

  private playerDamageNoNova(enemy: Enemy, mult: number): void {
    if (enemy.dead) return;
    const p = this.game.player;
    if (!p || p.dead) return;
    const s = p.stats;
    const bm = p.buffMods();
    let raw = s.weaponAvg * s.damageMult * mult * (1 + s.skillDamage / 100) * bm.damageMult * this.castRankMult;
    const crit = this.game.rng.chance(clamp(s.critChance + bm.critChanceAdd, 0, 1));
    if (crit) raw *= 1 + s.critDamage;
    enemy.takeDamage(raw, { crit, fromPlayer: true });
    if (crit) this.game.audio.play('crit', { vol: 0.7 });
    if (s.lifeOnHit > 0) p.heal(s.lifeOnHit, true);
    if (s.special.lifeSteal) p.heal(raw * (s.special.lifeSteal / 100), true);
  }

  explodeAt(pos: Vec2, radius: number, mult: number, opts: ExplodeOpts = {}): void {
    const color = opts.color ?? '#ffb347';
    const tags = this.castTags.slice();
    const rankMult = this.castRankMult;
    const run = () => {
      const impactByFx: Record<string, SfxName> = {
        slam: 'slam',
        spin: 'whirl',
        meteor: 'meteorImpact',
        mine: 'mineBlast',
        rain: 'rainBlast',
        bell: 'bellToll',
        nova: 'nova',
      };
      const impactSfx: SfxName = (opts.fx && impactByFx[opts.fx]) || 'explosion';
      const hits = this.explodeImmediate(pos, radius, mult, { color, shake: opts.shake, sfx: impactSfx });
      if (hits > 0) this.game.audio.play('hit');
      for (const e of this.game.enemies) {
        if (e.dead) continue;
        if (dist(e.pos, pos) > radius + e.radius) continue;
        if (opts.stun) this.stunEnemy(e, opts.stun);
        if (opts.slow) e.applySlow(opts.slow.factor, opts.slow.duration);
        if (opts.knockback) e.knockback(pos, opts.knockback);
      }
      if (opts.fx === 'meteor') {
        this.game.fx.ring(pos, '#ffd9a0', { radius: radius * 1.1, duration: 0.5 });
      } else if (opts.fx === 'bell') {
        this.game.fx.ring(pos, '#fff2c4', { radius: radius * 1.05, duration: 0.5 });
      } else if (opts.fx === 'mine') {
        this.game.fx.burst(pos, color, { count: 14, speed: 7, size: 0.24, life: 0.5, y: 0.5, up: 1.5 });
      }
    };
    const delay = opts.delay ?? 0;
    if (delay > 0) {
      if (opts.telegraph !== false) this.game.fx.telegraph(pos, radius, delay, color);
      this.pending.push({
        at: this.game.time + delay,
        fn: () => this.withCast(tags, rankMult, run),
      });
    } else {
      run();
    }
  }

  meleeArc(origin: Vec2, dir: Vec2, range: number, arcDeg: number, mult: number, opts: MeleeOpts = {}): number {
    const d = norm2(dir);
    const color = opts.color ?? '#ffb347';
    this.game.fx.slash(origin, d, range, color, arcDeg);
    this.game.audio.play(opts.fx === 'slam' ? 'execute' : 'swing');
    const cosHalf = Math.cos((arcDeg * Math.PI) / 360);
    let hits = 0;
    for (const e of this.game.enemies) {
      if (e.dead) continue;
      const dx = e.pos.x - origin.x;
      const dz = e.pos.z - origin.z;
      const ed = Math.hypot(dx, dz);
      if (ed > range + e.radius) continue;
      const dot = ed > 0.001 ? (dx * d.x + dz * d.z) / ed : 1;
      if (dot < cosHalf && ed > e.radius + 0.9) continue;
      this.playerDamage(e, mult);
      hits++;
      this.game.fx.burst(e.pos, color, { count: 4, speed: 3.4, size: 0.2, life: 0.3, y: 1.1, up: 0.5 });
      if (opts.stun) this.stunEnemy(e, opts.stun);
      if (opts.knockback) e.knockback(origin, opts.knockback);
    }
    if (hits > 0) {
      this.game.audio.play('hit');
      this.game.render.addShake(opts.shake ?? 2.2);
    } else if (opts.shake) {
      this.game.render.addShake(opts.shake);
    }
    return hits;
  }

  projectile(opts: ProjectileOpts): void {
    const count = Math.max(1, opts.count ?? 1);
    const spread = ((opts.spreadDeg ?? 0) * Math.PI) / 180;
    const baseAngle = Math.atan2(opts.dir.x, opts.dir.z);
    for (let i = 0; i < count; i++) {
      const angle = count > 1 ? baseAngle + (i / (count - 1) - 0.5) * spread : baseAngle;
      const dir = { x: Math.sin(angle), z: Math.cos(angle) };
      const pos = { x: opts.pos.x + dir.x * 0.55, z: opts.pos.z + dir.z * 0.55 };
      const kind = opts.kind ?? 'bolt';
      const size = kind === 'orb' ? 0.5 : kind === 'wave' ? 0.6 : 0.36;
      const visual = this.game.fx.makeProjectileMesh(opts.color, size, kind);
      visual.node.position.set(pos.x, 1.0, pos.z);
      visual.node.rotation.y = angle;
      this.projectiles.push({
        owner: opts.owner,
        pos,
        dir,
        speed: opts.speed,
        remaining: opts.range,
        radius: opts.radius ?? (kind === 'orb' ? 0.6 : kind === 'wave' ? 0.65 : 0.4),
        mult: opts.mult ?? 1,
        raw: opts.raw ?? 0,
        color: opts.color,
        pierce: opts.pierce ?? 0,
        explodeRadius: opts.explodeRadius ?? 0,
        hitIds: new Set(),
        visual,
        onHit: opts.onHit,
        knockback: opts.knockback ?? 0,
        stun: opts.stun ?? 0,
        tags: this.castTags.slice(),
        rankMult: opts.owner === 'player' ? this.castRankMult : 1,
        dead: false,
      });
    }
    if (opts.owner === 'player') {
      const kind = opts.kind ?? 'bolt';
      const launch: SfxName =
        kind === 'bullet' ? (count > 1 ? 'shotgun' : 'shoot') : kind === 'orb' ? 'orb' : kind === 'wave' ? 'wave' : 'bolt';
      this.game.audio.play(launch);
    }
  }

  enemyProjectile(opts: EnemyProjectileOpts): void {
    this.projectile({
      owner: 'enemy',
      pos: opts.pos,
      dir: opts.dir,
      speed: opts.speed,
      range: opts.range,
      radius: opts.radius ?? 0.45,
      raw: opts.raw,
      color: opts.color,
      kind: opts.kind ?? 'bolt',
      count: opts.count ?? 1,
      spreadDeg: opts.spreadDeg ?? 0,
    });
  }

  damagePlayer(raw: number, source?: Enemy, melee = false): number {
    const p = this.game.player;
    if (!p || p.dead) return 0;
    return p.takeDamage(raw, source, melee);
  }

  dashActor(
    player: Player,
    dir: Vec2,
    distance: number,
    opts: { damageMult?: number; color?: string; stun?: number; shake?: number } = {},
  ): void {
    const d = norm2(dir);
    const nav = this.game.zone.nav;
    const color = opts.color ?? player.def.palette.accent;
    const stepLen = 0.38;
    const steps = Math.ceil(distance / stepLen);
    const hitIds = new Set<number>();
    const tags = this.castTags.slice();
    const rankMult = this.castRankMult;
    for (let i = 0; i < steps; i++) {
      const np = nav.moveCircle(player.pos, d.x * stepLen, d.z * stepLen, player.radius);
      const moved = Math.hypot(np.x - player.pos.x, np.z - player.pos.z);
      player.pos = np;
      if (i % 3 === 0) this.game.fx.dashTrail(player.pos, color);
      if (opts.damageMult) {
        for (const e of this.game.enemies) {
          if (e.dead || hitIds.has(e.uid)) continue;
          if (dist(e.pos, player.pos) <= 1.6 + e.radius) {
            hitIds.add(e.uid);
            this.withCast(tags, rankMult, () => this.playerDamage(e, opts.damageMult ?? 1));
            this.game.fx.burst(e.pos, color, { count: 4, speed: 3.5, size: 0.2, life: 0.3 });
            if (opts.stun) this.stunEnemy(e, opts.stun);
            e.knockback(player.pos, 0.8);
          }
        }
      }
      if (moved < stepLen * 0.3) break;
    }
    player.model.setPosition(player.pos.x, player.pos.z);
    this.game.fx.ring(player.pos, color, { radius: 1.5, duration: 0.3 });
    this.game.audio.play('dash');
    if (hitIds.size > 0) {
      this.game.audio.play('hit');
      this.game.render.addShake(opts.shake ?? 3);
    } else if (opts.shake) {
      this.game.render.addShake(opts.shake);
    }
  }

  blinkPlayer(target: Vec2): boolean {
    const p = this.game.player;
    if (!p) return false;
    const nav = this.game.zone.nav;
    const dest = nav.nearestWalkableWorld(target.x, target.z, 10);
    if (!dest) return false;
    if (nav.circleBlocked(dest.x, dest.z, p.radius)) return false;
    const old = { ...p.pos };
    p.pos = { x: dest.x, z: dest.z };
    p.movePath = [];
    p.moveTarget = null;
    this.game.fx.ring(old, '#57d6ff', { radius: 1.6, duration: 0.35 });
    this.game.fx.burst(old, '#57d6ff', { count: 8, speed: 3, size: 0.2, life: 0.35, y: 1.0 });
    this.game.fx.ring(p.pos, '#57d6ff', { radius: 2.4, duration: 0.42 });
    p.model.setPosition(p.pos.x, p.pos.z);
    this.game.audio.play('blink');
    return true;
  }

  healPlayer(amount: number, withFx = false): void {
    const p = this.game.player;
    if (!p || p.dead) return;
    p.heal(amount, false);
    if (withFx) {
      this.game.fx.heal(p.pos, '#8dffb0');
      this.game.audio.play('heal');
    }
  }

  buff(player: Player, mods: BuffMods): void {
    player.addBuff(mods);
    this.game.fx.ring(player.pos, player.def.palette.accent, { radius: 2.3, duration: 0.55, startScale: 0.25, endScale: 1 });
    this.game.fx.burst(player.pos, player.def.palette.accent, { count: 10, speed: 2.4, size: 0.2, life: 0.6, y: 1.0, up: 1.4, gravity: -1 });
    this.game.audio.play('buff');
  }

  stunEnemy(e: Enemy, duration: number): void {
    e.stun(duration);
    this.game.fx.burst(e.pos, '#ffe08a', { count: 5, speed: 2.6, size: 0.18, life: 0.35, y: 1.4 * e.scale, up: 0.6 });
  }

  nearestEnemy(pos: Vec2, range: number, filter?: (e: Enemy) => boolean): Enemy | null {
    let best: Enemy | null = null;
    let bestD = Infinity;
    for (const e of this.game.enemies) {
      if (e.dead) continue;
      if (filter && !filter(e)) continue;
      const d = dist(e.pos, pos);
      if (d <= range + e.radius && d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }
}
