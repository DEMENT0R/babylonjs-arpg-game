import {
  Color3,
  Mesh,
  MeshBuilder,
  StandardMaterial,
} from '@babylonjs/core';
import type { Vec2 } from '../types';
import { dist, norm2 } from '../types';
import { ENEMIES, ELITE_AFFIXES, type BossInfo, type EliteAffixDef, type EnemyDef } from '../content/enemies';
import { getDifficulty } from '../content/difficulties';
import { createCharacter, type CharacterModel, type CharacterStyle, type WeaponVisual } from '../engine/characters';
import type { Game } from './game';
import type { SfxName, SfxOpts } from '../core/audio';

export interface EnemySpawnOpts {
  depth?: number;
  elite?: boolean;
  eliteAffixes?: EliteAffixDef[];
  bossInfo?: BossInfo;
  guardian?: boolean;
  isSummon?: boolean;
}

const MODEL_TO_STYLE: Record<EnemyDef['model'], CharacterStyle> = {
  humanoid: 'humanoid',
  hound: 'hound',
  cultist: 'cultist',
  brute: 'brute',
  boss: 'boss',
  minion: 'minion',
};

const MODEL_TO_WEAPON: Record<EnemyDef['model'], WeaponVisual> = {
  humanoid: 'enemy',
  hound: 'none',
  cultist: 'rifle',
  brute: 'enemy',
  boss: 'boss',
  minion: 'enemy',
};

export class Enemy {
  readonly game: Game;
  readonly def: EnemyDef;
  readonly uid: number;
  pos: Vec2;
  radius: number;
  scale: number;
  hp: number;
  maxHp: number;
  damage: number;
  speed: number;
  xp: number;
  goldMin: number;
  goldMax: number;
  progress: number;
  elite: boolean;
  affixes: EliteAffixDef[];
  isBoss: boolean;
  isGuardian: boolean;
  isSummon: boolean;
  name: string;
  title = '';
  dead = false;
  removeMe = false;
  aggro = false;
  model: CharacterModel;
  facing: Vec2 = { x: 0, z: 1 };

  stunUntil = 0;
  slowUntil = 0;
  slowFactor = 1;
  windupT = 0;
  windupKind: 'melee' | 'ranged' | 'aoe' | null = null;
  windupPos: Vec2 = { x: 0, z: 0 };
  attackCd = 0;
  bossAttackIdx = 0;
  private affixCds: Record<string, number> = {};
  private plagueAt = 0;
  private plagueX = 0;
  private plagueZ = 0;
  private readonly plagueRadius = 2.4;
  summonPhase = 0;
  deathT = 0;
  private movingBlend = 0;
  private path: Vec2[] = [];
  private repathT = 0;
  private auraMesh: Mesh | null = null;
  private auraMat: StandardMaterial | null = null;
  private auraBaseAlpha = 0.4;
  private wasAggro = false;
  private stepTimer = 0;

  constructor(game: Game, defId: string, pos: Vec2, opts: EnemySpawnOpts = {}) {
    this.game = game;
    this.def = ENEMIES[defId] ?? ENEMIES.corrupted;
    this.uid = game.nextEntityId();
    this.pos = { x: pos.x, z: pos.z };

    const depth = Math.max(1, opts.depth ?? (game.zone && !game.zone.hub ? game.zone.depth : 1));
    const diff = getDifficulty(game.char?.difficulty ?? 0);
    const lvl = game.char?.level ?? 1;
    const lvlFactor = 1 + 0.16 * (lvl - 1) + 0.42 * (depth - 1);
    const dmgFactor = 1 + 0.11 * (lvl - 1) + 0.24 * (depth - 1);

    this.elite = !!opts.elite && this.def.eliteEligible && !opts.bossInfo;
    this.affixes = [];
    if (this.elite) {
      if (opts.eliteAffixes && opts.eliteAffixes.length) {
        this.affixes = opts.eliteAffixes.slice(0, 2);
      } else {
        const pool = ELITE_AFFIXES.slice();
        game.rng.shuffle(pool);
        // Как в Diablo 3: на низких уровнях у элиты один аффикс, дальше появляются комбинации из двух.
        const want = lvl >= 6 ? (game.rng.chance(0.65) ? 2 : 1) : 1;
        this.affixes = pool.slice(0, want);
      }
      for (const a of this.affixes) this.affixCds[a.id] = 1.2 + game.rng.range(0, 1.6);
    }
    this.isBoss = !!this.def.boss && !opts.isSummon;
    this.isGuardian = !!opts.guardian;
    this.isSummon = !!opts.isSummon;
    this.maxHp = this.def.hp * lvlFactor * diff.hpMult * (this.elite ? 3.2 : 1);
    this.hp = this.maxHp;
    this.damage = this.def.damage * dmgFactor * diff.dmgMult * (this.elite ? 1.3 : 1);
    this.xp = Math.round(this.def.xp * lvlFactor * diff.xpMult * (this.elite ? 3.2 : 1));
    this.goldMin = Math.round(this.def.goldMin * diff.goldMult * (this.elite ? 3 : 1));
    this.goldMax = Math.round(this.def.goldMax * diff.goldMult * (this.elite ? 3 : 1));
    const fast = this.hasAffix('fast');
    this.speed = this.def.speed * (1 + Math.min(0.25, 0.02 * (depth - 1))) * (fast ? 1.35 : 1);
    this.scale = this.def.scale * (this.elite ? 1.22 : 1);
    this.radius = this.def.radius * (this.elite ? 1.2 : 1);
    this.progress = this.def.progress * (this.elite ? 3 : 1);

    if (this.isBoss) {
      this.name = opts.bossInfo?.name ?? this.def.name;
      this.title = opts.bossInfo?.title ?? '';
    } else if (this.elite) {
      this.name = `${this.affixes.map((a) => a.name).join(' ')} ${this.def.name}`;
    } else {
      this.name = this.def.name;
    }

    const palette = game.render.skins.paletteForEnemy(this.def.id, this.def.palette);
    this.model = createCharacter(
      game.render.scene,
      game.render.assets,
      {
        style: MODEL_TO_STYLE[this.def.model],
        palette,
        weapon: MODEL_TO_WEAPON[this.def.model],
        weaponColor: palette.accent,
        scale: this.scale,
        softBlob: true,
        skinKey: `enemy:${this.def.id}`,
      },
      `enemy_${this.def.id}_${this.uid}`,
      game.render.skins,
    );
    this.model.setPosition(this.pos.x, this.pos.z);
    game.render.registerShadowCaster(this.model.root);

    if (this.elite || this.isBoss) {
      this.createAura();
    }
    this.attackCd = game.rng.range(0.35, 1.0);
    this.repathT = game.rng.range(0, 0.3);
  }

  private createAura(): void {
    const color = this.isBoss ? this.def.palette.accent : this.affixes[0]?.color ?? '#ffd24a';
    const assets = this.game.render.assets;
    const mat = assets.additiveMaterial(`aura_mat_${this.uid}`, color, 0.55, assets.ringTex);
    const size = (this.isBoss ? 1.35 : 1.5) * this.radius * 2 / this.scale;
    const plane = MeshBuilder.CreatePlane(`aura_${this.uid}`, { size }, this.game.render.scene);
    plane.parent = this.model.root;
    plane.rotation.x = Math.PI / 2;
    plane.position.y = 0.06 / this.scale;
    plane.material = mat;
    plane.isPickable = false;
    this.auraMesh = plane;
    this.auraMat = mat;
  }

  /** Пространственный SFX: панорама по X относительно игрока и затухание по дистанции. */
  private sfx(name: SfxName, opts: SfxOpts = {}): void {
    const p = this.game.player;
    if (!p) {
      this.game.audio.play(name, opts);
      return;
    }
    const dx = this.pos.x - p.pos.x;
    const dz = this.pos.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    const pan = Math.max(-0.75, Math.min(0.75, dx / 15));
    const falloff = Math.max(0.35, Math.min(1, 1 - d / 30));
    this.game.audio.play(name, {
      ...opts,
      vol: (opts.vol ?? 1) * falloff,
      pan: opts.pan ?? pan,
    });
  }

  hasAffix(id: string): boolean {
    return this.affixes.some((a) => a.id === id);
  }

  takeDamage(amount: number, opts: { crit?: boolean; fromPlayer?: boolean } = {}): void {
    if (this.dead) return;
    const final = Math.max(1, amount);
    this.hp -= final;
    this.aggro = true;
    this.model.setFlash(true);
    this.game.showNumber(
      this.pos,
      1.75 * this.scale + 0.35,
      `${Math.round(final)}${opts.crit ? '!' : ''}`,
      opts.crit ? 'crit' : 'hit',
    );
    if (this.hp <= 0) {
      this.die();
    }
  }

  heal(amount: number): void {
    if (this.dead || amount <= 0) return;
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  applySlow(factor: number, duration: number): void {
    const now = this.game.time;
    if (now > this.slowUntil) this.slowFactor = factor;
    else this.slowFactor = Math.min(this.slowFactor, factor);
    this.slowUntil = Math.max(this.slowUntil, now + duration);
  }

  stun(duration: number): void {
    const now = this.game.time;
    this.stunUntil = Math.max(this.stunUntil, now + duration * (this.isBoss ? 0.35 : 1));
    this.cancelWindup();
  }

  cancelWindup(): void {
    if (this.windupT > 0) {
      this.windupT = 0;
      this.windupKind = null;
      this.attackCd = Math.max(this.attackCd, 0.45);
    }
  }

  knockback(from: Vec2, distance: number): void {
    if (this.dead || this.isBoss) return;
    const d = norm2({ x: this.pos.x - from.x, z: this.pos.z - from.z });
    const nav = this.game.zone.nav;
    const steps = 4;
    const step = (distance * (this.elite ? 0.6 : 1)) / steps;
    for (let i = 0; i < steps; i++) {
      const np = nav.moveCircle(this.pos, d.x * step, d.z * step, this.radius);
      this.pos = np;
    }
    this.model.setPosition(this.pos.x, this.pos.z);
  }

  onDealtDamage(dealt: number): void {
    if (this.hasAffix('vampiric') && dealt > 0) {
      this.heal(dealt * 0.35);
    }
  }

  die(): void {
    if (this.dead) return;
    this.dead = true;
    this.hp = 0;
    this.windupT = 0;
    this.windupKind = null;
    this.deathT = this.isBoss ? 0.9 : this.isSummon ? 0.3 : 0.55;
    this.model.setFlash(true);
    const fx = this.game.fx;
    fx.deathBurst(this.pos, this.def.palette.accent);
    if (this.isBoss) {
      fx.explosion(this.pos, 4.5, this.def.palette.accent);
      fx.ring(this.pos, '#ffffff', { radius: 6, duration: 0.8 });
      this.game.render.addShake(12);
    }
    if (this.isBoss) {
      this.sfx('bossDeath', { vol: 1.1 });
    } else if (this.def.model === 'hound') {
      this.sfx('enemyDeath', { variant: 1, vol: 0.85 });
    } else if (this.def.model === 'brute') {
      this.sfx('enemyDeath', { variant: 2, vol: 0.95 });
    } else {
      this.sfx('enemyDeath', { variant: 0, vol: 0.85 });
    }
    this.game.onEnemyKilled(this);
  }

  update(dt: number): void {
    const now = this.game.time;
    if (this.dead) {
      this.deathT -= dt;
      this.model.root.rotation.x = Math.min(1.45, this.model.root.rotation.x + dt * 4);
      this.model.root.position.y = Math.max(-0.6, this.model.root.position.y - dt * 1.1);
      if (this.auraMat) this.auraMat.alpha = Math.max(0, this.auraMat.alpha - dt * 1.5);
      this.model.update(dt);
      if (this.deathT <= 0) this.removeMe = true;
      return;
    }

    if (this.aggro && !this.wasAggro) {
      this.wasAggro = true;
      if (!this.isBoss && !this.isSummon) {
        const v = this.def.model === 'hound' ? 1 : this.def.model === 'brute' ? 2 : 0;
        this.sfx('enemyAlert', { variant: v, vol: this.elite ? 0.95 : 0.8 });
      }
    }

    // Отложенный ядовитый разрыв «Чумного» аффикса (срабатывает даже в стане).
    if (this.plagueAt > 0 && now >= this.plagueAt) {
      this.plagueAt = 0;
      const at = { x: this.plagueX, z: this.plagueZ };
      this.game.fx.explosion(at, this.plagueRadius, '#8fef5a');
      this.game.fx.ring(at, '#c8ff8a', { radius: this.plagueRadius, duration: 0.45 });
      this.sfx('plague', { vol: 0.9 });
      const pl = this.game.player;
      if (pl && !pl.dead && dist(pl.pos, at) <= this.plagueRadius + 0.4) {
        const dealt = this.game.combat.damagePlayer(this.damage * 0.85, this, false);
        this.onDealtDamage(dealt);
      }
    }

    if (this.auraMesh && this.auraMat) {
      const pulse = 1 + Math.sin(now * 3 + this.uid) * 0.06;
      this.auraMesh.scaling.set(pulse, pulse, pulse);
      this.auraMat.alpha = this.auraBaseAlpha + Math.sin(now * 4 + this.uid * 0.7) * 0.15;
    }

    if (this.stunUntil > now) {
      this.movingBlend = 0;
      this.model.moving = 0;
      this.model.update(dt);
      return;
    }
    if (this.slowUntil < now) this.slowFactor = 1;

    const player = this.game.player;
    if (!player || player.dead || this.game.state !== 'playing') {
      this.movingBlend = 0;
      this.model.moving = 0;
      this.model.update(dt);
      return;
    }

    const nav = this.game.zone.nav;
    const dToP = dist(this.pos, player.pos);
    if (!this.aggro) {
      if (dToP < 12 + this.radius * 3 || this.isBoss) {
        this.aggro = true;
        this.game.alertNearby(this.pos, 6.5, this);
      } else {
        this.movingBlend = 0;
        this.model.moving = 0;
        this.model.update(dt);
        return;
      }
    }

    this.attackCd = Math.max(0, this.attackCd - dt);
    if (this.elite) {
      for (const id of Object.keys(this.affixCds)) {
        if (this.affixCds[id] > 0) this.affixCds[id] = Math.max(0, this.affixCds[id] - dt);
      }
    }

    // Виндап (замах/прицеливание).
    if (this.windupT > 0 && this.windupKind) {
      this.windupT -= dt;
      const dir = norm2({ x: player.pos.x - this.pos.x, z: player.pos.z - this.pos.z });
      this.facing = dir;
      this.model.face(dir.x, dir.z);
      if (this.windupT <= 0) this.executeWindup();
      this.movingBlend = 0;
      this.model.moving = 0;
      this.model.update(dt);
      return;
    }

    // Способности элиты: у каждого аффикса свой откат, как у разных сил элит в Diablo 3.
    if (this.elite) {
      const ready = (id: string) => this.hasAffix(id) && (this.affixCds[id] ?? 0) <= 0;
      if (ready('electrified') && dToP < 12) {
        this.affixCds.electrified = 2.9;
        this.game.fx.lightning(this.pos, player.pos, '#7fd8ff');
        this.sfx('lightning', { vol: 0.8 });
        const dealt = this.game.combat.damagePlayer(this.damage * 0.55, this, false);
        this.onDealtDamage(dealt);
      } else if (ready('vortex') && dToP < 14 && dToP > 1.4) {
        this.affixCds.vortex = 6.4;
        const pull = Math.min(3.4, dToP - 1.2);
        const d = norm2({ x: this.pos.x - player.pos.x, z: this.pos.z - player.pos.z });
        const steps = 6;
        for (let i = 0; i < steps; i++) {
          player.pos = this.game.zone.nav.moveCircle(player.pos, (d.x * pull) / steps, (d.z * pull) / steps, player.radius);
        }
        player.movePath = [];
        player.moveTarget = null;
        player.model.setPosition(player.pos.x, player.pos.z);
        this.game.fx.ring(player.pos, '#9db4ff', { radius: 1.7, duration: 0.35 });
        this.game.fx.ring(this.pos, '#9db4ff', { radius: 2.1, duration: 0.42 });
        this.game.fx.dashTrail(player.pos, '#9db4ff');
        this.sfx('vortex', { vol: 0.9 });
      } else if (ready('arcane') && dToP < 15) {
        this.affixCds.arcane = 3.8;
        const dir = norm2({ x: player.pos.x - this.pos.x, z: player.pos.z - this.pos.z });
        this.game.combat.enemyProjectile({
          pos: { x: this.pos.x + dir.x * 0.7, z: this.pos.z + dir.z * 0.7 },
          dir,
          speed: 16,
          range: 13,
          raw: this.damage * 0.65,
          color: '#c77dff',
          kind: 'bolt',
          count: 3,
          spreadDeg: 32,
          radius: 0.42,
        });
        this.game.fx.ring(this.pos, '#c77dff', { radius: 1.5, duration: 0.35 });
        this.sfx('arcaneShot', { vol: 0.85 });
      } else if (ready('plagued') && dToP < 12) {
        this.affixCds.plagued = 4.8;
        this.plagueX = player.pos.x;
        this.plagueZ = player.pos.z;
        this.plagueAt = now + 0.9;
        this.game.fx.telegraph({ x: this.plagueX, z: this.plagueZ }, this.plagueRadius, 0.9, '#8fef5a');
        this.sfx('plague', { vol: 0.85 });
      }
    }

    // Призыв адъютантов боссом.
    if (this.isBoss && this.def.summon) {
      const frac = this.hp / this.maxHp;
      if (this.summonPhase === 0 && frac <= 0.66) {
        this.summonPhase = 1;
        this.sfx('bossPhase');
        this.game.render.addShake(6);
        this.summonAdds();
      } else if (this.summonPhase === 1 && frac <= 0.33) {
        this.summonPhase = 2;
        this.sfx('bossPhase', { rate: 0.9 });
        this.game.render.addShake(7);
        this.summonAdds();
      }
    }

    const isRanged = this.def.archetype === 'ranged';
    const isBoss = this.isBoss;
    const closeEnough =
      this.def.archetype === 'melee' || this.def.archetype === 'fast' || this.def.archetype === 'minion'
        ? dToP <= this.def.attackRange + player.radius
        : this.def.archetype === 'brute'
          ? dToP <= this.def.attackRange + 1.2
          : isRanged
            ? dToP <= this.def.attackRange && dToP >= 2.2
            : dToP <= (this.def.aoe ? this.def.aoe.radius + 0.8 : this.def.attackRange + 1.4);

    if (this.attackCd <= 0 && closeEnough) {
      let kind: 'melee' | 'ranged' | 'aoe' = 'melee';
      if (isRanged) kind = 'ranged';
      else if (this.def.archetype === 'brute') kind = 'aoe';
      else if (isBoss) {
        const pattern = this.bossAttackIdx % 3;
        this.bossAttackIdx++;
        if (pattern === 1 && this.def.aoe) kind = 'aoe';
        else if (pattern === 2) kind = dToP <= this.def.attackRange + 1.0 && dToP < 3 ? 'melee' : 'ranged';
        else kind = dToP <= this.def.attackRange + player.radius + 0.4 ? 'melee' : 'ranged';
        if (isBoss && kind === 'melee' && dToP > this.def.attackRange + 1.5) kind = 'ranged';
      }
      this.startWindup(kind);
      this.model.update(dt);
      return;
    }

    // Движение/позиционирование.
    const speedNow = this.speed * (now < this.slowUntil ? this.slowFactor : 1);
    let targetPos: Vec2 | null = null;
    if (isRanged) {
      if (dToP < 4.2) {
        const away = norm2({ x: this.pos.x - player.pos.x, z: this.pos.z - player.pos.z });
        targetPos = { x: this.pos.x + away.x * 7, z: this.pos.z + away.z * 7 };
      } else if (dToP > this.def.attackRange * 0.95) {
        targetPos = { x: player.pos.x, z: player.pos.z };
      }
    } else if (isBoss) {
      if (dToP > Math.max(2.5, this.def.attackRange * 0.7)) {
        targetPos = { x: player.pos.x, z: player.pos.z };
      }
    } else if (!closeEnough) {
      targetPos = { x: player.pos.x, z: player.pos.z };
    }

    let moving = false;
    if (targetPos) {
      this.repathT -= dt;
      if (this.repathT <= 0 || this.path.length === 0) {
        this.path = nav.findPath(this.pos, targetPos);
        this.repathT = 0.42 + this.game.rng.next() * 0.3;
      }
      if (this.path.length > 0) {
        const wp = this.path[0];
        const dx = wp.x - this.pos.x;
        const dz = wp.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.3) {
          this.path.shift();
        } else {
          const dir = { x: dx / d, z: dz / d };
          const step = Math.min(d, speedNow * dt);
          // Расталкивание соседей.
          let px = 0;
          let pz = 0;
          for (const other of this.game.enemies) {
            if (other === this || other.dead) continue;
            const ox = this.pos.x - other.pos.x;
            const oz = this.pos.z - other.pos.z;
            const od = Math.hypot(ox, oz);
            const minD = this.radius + other.radius + 0.15;
            if (od > 0.001 && od < minD) {
              const push = ((minD - od) / minD) * 0.9;
              px += (ox / od) * push;
              pz += (oz / od) * push;
            }
          }
          const np = nav.moveCircle(this.pos, dir.x * step + px * step, dir.z * step + pz * step, this.radius);
          const moved = Math.hypot(np.x - this.pos.x, np.z - this.pos.z);
          this.pos = np;
          if (moved > step * 0.12) {
            moving = true;
            this.facing = dir;
          }
        }
      }
    } else {
      // Стоит и смотрит на игрока.
      const dir = norm2({ x: player.pos.x - this.pos.x, z: player.pos.z - this.pos.z });
      this.facing = dir;
    }

    this.movingBlend += ((moving ? 1 : 0) - this.movingBlend) * Math.min(1, dt * 10);
    this.model.moving = this.movingBlend > 0.07 ? this.movingBlend : 0;
    const heavy = this.isBoss || this.def.archetype === 'brute';
    if (heavy) {
      if (moving && dToP < 20) {
        this.stepTimer -= dt;
        if (this.stepTimer <= 0) {
          this.sfx('stepHeavy', { vol: this.isBoss ? 0.95 : 0.6, rate: this.isBoss ? 0.82 : 0.96 });
          this.stepTimer = this.isBoss ? 0.52 : 0.38;
        }
      } else {
        this.stepTimer = Math.min(this.stepTimer, 0.08);
      }
    }
    this.model.setPosition(this.pos.x, this.pos.z);
    this.model.face(this.facing.x, this.facing.z);
    this.model.update(dt);
  }

  private startWindup(kind: 'melee' | 'ranged' | 'aoe'): void {
    const fast = this.hasAffix('fast');
    this.windupKind = kind;
    this.windupT = (this.def.windup / (fast ? 1.25 : 1)) * (kind === 'aoe' && this.isBoss ? 1.05 : 1);
    this.attackCd = (this.def.attackCooldown / (fast ? 1.25 : 1)) + this.windupT;
    this.windupPos = this.game.player ? { ...this.game.player.pos } : { ...this.pos };
    this.sfx('enemyWindup', {
      variant: kind === 'aoe' ? 2 : kind === 'ranged' ? 1 : 0,
      vol: this.isBoss ? 1.05 : this.elite ? 0.8 : 0.55,
      rate: fast ? 1.15 : 1,
    });
    if (kind === 'aoe') {
      const radius = this.def.aoe?.radius ?? 3;
      this.game.fx.telegraph(this.windupPos, radius, this.windupT, this.def.palette.accent);
    }
    if (kind === 'melee') this.model.playAttack();
    else this.model.playCast();
  }

  private executeWindup(): void {
    const kind = this.windupKind;
    this.windupKind = null;
    this.windupT = 0;
    const player = this.game.player;
    if (!player || player.dead) return;
    const color = this.def.palette.accent;

    if (kind === 'melee') {
      const d = dist(this.pos, player.pos);
      this.game.fx.slash(this.pos, this.facing, this.def.attackRange + 0.7, color, 100);
      if (d <= this.def.attackRange + player.radius + 0.6) {
        this.sfx('playerHurt', { vol: 0.95 });
        const dealt = this.game.combat.damagePlayer(this.damage, this, true);
        this.onDealtDamage(dealt);
        if (this.hasAffix('chilling') && dealt > 0) player.applySlow(0.7, 2);
      }
    } else if (kind === 'ranged') {
      const dir = norm2({ x: player.pos.x - this.pos.x, z: player.pos.z - this.pos.z });
      const r = this.def.ranged ?? { speed: 15, range: 12, count: 1, spreadDeg: 0 };
      this.game.combat.enemyProjectile({
        pos: { x: this.pos.x + dir.x * 0.6, z: this.pos.z + dir.z * 0.6 },
        dir,
        speed: r.speed,
        range: r.range,
        raw: this.damage * 0.9,
        color,
        count: r.count,
        spreadDeg: r.spreadDeg,
        radius: 0.45,
        kind: r.count > 1 ? 'orb' : 'bolt',
      });
      this.sfx('enemyShoot', { variant: r.count > 1 ? 1 : 0, vol: this.isBoss ? 1 : 0.72 });
    } else if (kind === 'aoe') {
      const aoe = this.def.aoe ?? { radius: 3, delay: 0.7 };
      this.game.fx.explosion(this.windupPos, aoe.radius, color);
      this.sfx('stomp', { vol: this.isBoss ? 1.1 : 0.8 });
      this.game.render.addShake(this.isBoss ? 9 : 5);
      this.model.playAttack();
      if (dist(player.pos, this.windupPos) <= aoe.radius + player.radius * 0.4) {
        const dealt = this.game.combat.damagePlayer(this.damage * 1.15, this, false);
        this.onDealtDamage(dealt);
        if (this.hasAffix('chilling') && dealt > 0) player.applySlow(0.7, 2);
      }
    }
  }

  private summonAdds(): void {
    const s = this.def.summon;
    if (!s) return;
    const baseAngle = this.game.rng.range(0, Math.PI * 2);
    for (let i = 0; i < s.count; i++) {
      const a = baseAngle + (i / s.count) * Math.PI * 2;
      const p = this.game.zone.nav.nearestWalkableWorld(this.pos.x + Math.cos(a) * 3.4, this.pos.z + Math.sin(a) * 3.4, 4);
      if (!p) continue;
      const e = this.game.spawnEnemy(s.enemyId, p, { depth: this.game.zone.depth, isSummon: true });
      if (e) {
        e.aggro = true;
        this.game.fx.portalBurst(p, this.def.palette.accent);
      }
    }
    this.sfx('portal', { rate: 0.82, vol: 0.85 });
    this.game.toast(`${this.name} призывает подмогу!`, 'warn');
  }

  /** Пересобирает модель врага под текущую тему, не сбрасывая бой и ауру. */
  rebuildModel(): void {
    const palette = this.game.render.skins.paletteForEnemy(this.def.id, this.def.palette);
    this.model.rebuild({ palette, weaponColor: palette.accent });
    this.game.render.registerShadowCaster(this.model.root);
  }

  cleanup(): void {
    if (this.auraMesh) {
      this.auraMesh.dispose();
      this.auraMesh = null;
    }
    if (this.auraMat) {
      this.auraMat.dispose();
      this.auraMat = null;
    }
    this.model.dispose();
  }
}
