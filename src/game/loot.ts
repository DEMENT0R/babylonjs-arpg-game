import {
  Color3,
  Mesh,
  MeshBuilder,
  StandardMaterial,
  TransformNode,
} from '@babylonjs/core';
import type { Item, Vec2 } from '../types';
import { dist } from '../types';
import type { Game } from './game';
import type { Enemy } from './enemy';
import { getDifficulty } from '../content/difficulties';
import { RARITY_INFO, rollItem } from '../content/items';

export interface LootDrop {
  id: number;
  kind: 'gold' | 'globe' | 'item';
  pos: Vec2;
  amount: number;
  item?: Item;
  root: TransformNode;
  mats: StandardMaterial[];
  spinNode?: TransformNode;
  ring?: Mesh;
  beam?: Mesh;
  beamMat?: StandardMaterial;
  phase: number;
  picked: boolean;
  rarityColor: string;
}

// Добыча: золото, сферы здоровья и предметы с визуальными метками редкости.
export class LootManager {
  drops: LootDrop[] = [];
  private readonly game: Game;
  private nextId = 1;
  private lastFullToast = -10;

  constructor(game: Game) {
    this.game = game;
  }

  clear(): void {
    for (const d of this.drops) this.disposeDrop(d);
    this.drops = [];
  }

  dispose(): void {
    this.clear();
  }

  private disposeDrop(d: LootDrop): void {
    d.root.dispose(false, false);
    for (const m of d.mats) m.dispose();
    d.mats = [];
  }

  private scatter(pos: Vec2, radius: number): Vec2 {
    const a = this.game.rng.range(0, Math.PI * 2);
    const r = this.game.rng.range(radius * 0.4, radius);
    const p = { x: pos.x + Math.cos(a) * r, z: pos.z + Math.sin(a) * r };
    return this.game.zone.nav.nearestWalkableWorld(p.x, p.z, 6) ?? { ...pos };
  }

  private makeBase(pos: Vec2, kind: LootDrop['kind'], color: string): { drop: LootDrop; root: TransformNode } {
    const scene = this.game.render.scene;
    const assets = this.game.render.assets;
    const root = new TransformNode(`drop_${kind}_${this.nextId}`, scene);
    root.position.set(pos.x, 0, pos.z);
    const mats: StandardMaterial[] = [];
    const d: LootDrop = {
      id: this.nextId++,
      kind,
      pos,
      amount: 0,
      root,
      mats,
      phase: this.game.rng.range(0, 6.28),
      picked: false,
      rarityColor: color,
    };
    void assets;
    return { drop: d, root };
  }

  private solidMat(name: string, color: string, emissive: number): StandardMaterial {
    const m = new StandardMaterial(name, this.game.render.scene);
    m.diffuseColor = Color3.FromHexString(color).scale(0.5);
    m.emissiveColor = Color3.FromHexString(color).scale(emissive);
    m.specularColor = new Color3(0.3, 0.3, 0.3);
    return m;
  }

  private addRing(drop: LootDrop, size: number, color: string, alpha = 0.7): void {
    const assets = this.game.render.assets;
    const mat = assets.additiveMaterial(`dropring_mat_${drop.id}`, color, alpha, assets.ringTex);
    const ring = MeshBuilder.CreatePlane(`dropring_${drop.id}`, { size }, this.game.render.scene);
    ring.parent = drop.root;
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.055;
    ring.material = mat;
    ring.isPickable = false;
    drop.ring = ring;
    drop.mats.push(mat);
  }

  private addGlow(drop: LootDrop, size: number, color: string, y: number, alpha = 0.75): void {
    const assets = this.game.render.assets;
    const mat = assets.additiveMaterial(`dropglow_mat_${drop.id}`, color, alpha, assets.glowTex);
    const plane = MeshBuilder.CreatePlane(`dropglow_${drop.id}`, { size }, this.game.render.scene);
    plane.parent = drop.root;
    plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
    plane.position.y = y;
    plane.material = mat;
    plane.isPickable = false;
    drop.mats.push(mat);
  }

  spawnGold(pos: Vec2, amount: number): void {
    if (amount <= 0) return;
    const p = this.scatter(pos, 1.4);
    const { drop, root } = this.makeBase(p, 'gold', '#ffd24a');
    drop.amount = amount;
    const mat = this.solidMat(`gold_mat_${drop.id}`, '#ffcf4a', 1.1);
    drop.mats.push(mat);
    for (let i = 0; i < 3; i++) {
      const coin = MeshBuilder.CreateCylinder(`coin_${drop.id}_${i}`, { height: 0.07, diameter: 0.26, tessellation: 10 }, this.game.render.scene);
      coin.parent = root;
      coin.position.set((i - 1) * 0.14, 0.09 + (i === 1 ? 0.07 : 0), i === 1 ? 0.08 : -0.05);
      coin.rotation.y = i * 0.7;
      coin.material = mat;
      coin.isPickable = false;
    }
    this.addGlow(drop, 1.5, '#ffd24a', 0.25, 0.6);
    this.addRing(drop, 1.1, '#ffd24a', 0.5);
    this.drops.push(drop);
  }

  spawnGlobe(pos: Vec2): void {
    const p = this.scatter(pos, 1.8);
    const { drop, root } = this.makeBase(p, 'globe', '#ff4455');
    const mat = this.solidMat(`globe_mat_${drop.id}`, '#ff3344', 1.5);
    drop.mats.push(mat);
    const sphere = MeshBuilder.CreateSphere(`globe_${drop.id}`, { diameter: 0.48, segments: 10 }, this.game.render.scene);
    sphere.parent = root;
    sphere.position.y = 0.55;
    sphere.material = mat;
    sphere.isPickable = false;
    this.addGlow(drop, 1.8, '#ff5566', 0.6, 0.8);
    this.addRing(drop, 1.3, '#ff4455', 0.65);
    this.drops.push(drop);
  }

  spawnItem(item: Item, pos: Vec2, scatter = true): void {
    const p = scatter ? this.scatter(pos, 2.0) : { ...pos };
    const color = RARITY_INFO[item.rarity].color;
    const { drop, root } = this.makeBase(p, 'item', color);
    drop.item = item;
    const gemMat = this.solidMat(`gem_mat_${drop.id}`, color, 1.6);
    drop.mats.push(gemMat);
    const gem = MeshBuilder.CreatePolyhedron(`gem_${drop.id}`, { type: 1, size: 0.22 }, this.game.render.scene);
    gem.parent = root;
    gem.position.y = 0.55;
    gem.scaling.y = 1.25;
    gem.material = gemMat;
    gem.isPickable = false;
    drop.spinNode = gem;
    this.addGlow(drop, item.rarity === 'common' ? 1.2 : 1.9, color, 0.55, item.rarity === 'common' ? 0.35 : 0.7);
    this.addRing(drop, item.rarity === 'legendary' || item.rarity === 'set' ? 1.8 : 1.25, color, 0.65);
    if (item.rarity !== 'common' && item.rarity !== 'magic') {
      const beamMat = this.game.render.assets.additiveMaterial(`beam_mat_${drop.id}`, color, item.rarity === 'rare' ? 0.24 : 0.4);
      const beamH = item.rarity === 'legendary' || item.rarity === 'set' ? 5.5 : 3.6;
      const beam = MeshBuilder.CreateCylinder(`beam_${drop.id}`, { height: beamH, diameterTop: 0.1, diameterBottom: item.rarity === 'rare' ? 0.28 : 0.42, tessellation: 10 }, this.game.render.scene);
      beam.parent = root;
      beam.position.y = beamH / 2;
      beam.material = beamMat;
      beam.isPickable = false;
      drop.beam = beam;
      drop.beamMat = beamMat;
      drop.mats.push(beamMat);
    }
    this.drops.push(drop);
    if (item.rarity === 'legendary' || item.rarity === 'set') {
      const pl = this.game.player;
      if (pl) {
        const d = dist(pl.pos, p);
        if (d < 26) this.game.audio.play('dropLegendary', { vol: Math.max(0.35, 1 - d / 34) });
      }
    }
  }

  dropItemFromInventory(item: Item, pos: Vec2): void {
    this.spawnItem(item, pos, true);
  }

  goldAmount(base: number): number {
    const p = this.game.player;
    if (!p) return base;
    const stats = p.stats;
    const bonus = stats.goldFind + (stats.special.goldMult ?? 0) * 100;
    return Math.max(1, Math.round(base * (1 + bonus / 100)));
  }

  onEnemyKilled(enemy: Enemy): void {
    const game = this.game;
    const player = game.player;
    if (!player || enemy.isSummon) return;
    const char = game.char;
    if (!char) return;
    const diff = getDifficulty(char.difficulty);
    const depth = game.zone.hub ? 1 : game.zone.depth;
    const stats = player.stats;
    const mf = stats.magicFind + diff.mf + depth * 2;
    const ilvl = Math.max(1, player.data.level + diff.ilvlBonus + Math.floor(depth / 2));
    const rng = game.rng;

    // Золото.
    const rawGold = rng.int(enemy.goldMin, enemy.goldMax);
    if (rawGold > 0) {
      const total = this.goldAmount(rawGold);
      if (enemy.isBoss) {
        const parts = 6;
        for (let i = 0; i < parts; i++) this.spawnGold(enemy.pos, Math.max(1, Math.round(total / parts)));
      } else if (enemy.elite) {
        this.spawnGold(enemy.pos, Math.max(1, Math.round(total * 0.6)));
        this.spawnGold(enemy.pos, Math.max(1, Math.round(total * 0.4)));
      } else {
        this.spawnGold(enemy.pos, total);
      }
    }

    // Сферы здоровья.
    if (enemy.isBoss) {
      for (let i = 0; i < 3; i++) this.spawnGlobe(enemy.pos);
    } else if (enemy.elite) {
      if (rng.chance(0.55)) this.spawnGlobe(enemy.pos);
    } else if (rng.chance(0.18)) {
      this.spawnGlobe(enemy.pos);
    }

    // Предметы.
    const classId = char.classId;
    if (enemy.isBoss) {
      const count = 4;
      for (let i = 0; i < count; i++) {
        const minRarity = i === 0 || i === 1 ? 'rare' : undefined;
        const item = rollItem(rng, {
          ilvl: ilvl + 1,
          classId,
          magicFind: mf + 60,
          minRarity: i === 0 && enemy.def.id === 'architect' ? 'legendary' : minRarity,
        });
        this.spawnItem(item, enemy.pos);
      }
    } else if (enemy.elite) {
      const count = rng.chance(0.55) ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const item = rollItem(rng, {
          ilvl,
          classId,
          magicFind: mf + 20,
          minRarity: i === 0 ? 'rare' : 'magic',
        });
        this.spawnItem(item, enemy.pos);
      }
    } else if (rng.chance(0.085 + Math.min(0.12, mf / 800))) {
      const item = rollItem(rng, { ilvl, classId, magicFind: mf });
      this.spawnItem(item, enemy.pos);
    }
  }

  update(dt: number): void {
    const game = this.game;
    const player = game.player;
    if (!player) return;
    const t = game.time;
    const stats = player.stats;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (d.picked) continue;
      // Анимация.
      if (d.spinNode) {
        d.spinNode.rotation.y += dt * 1.4;
        d.spinNode.position.y = 0.55 + Math.sin(t * 2.2 + d.phase) * 0.09;
      }
      if (d.ring) d.ring.rotation.z += dt * 0.6;
      if (d.beamMat) d.beamMat.alpha = (d.beam && d.item && (d.item.rarity === 'legendary' || d.item.rarity === 'set') ? 0.36 : 0.22) + Math.sin(t * 3 + d.phase) * 0.06;
      if (d.kind === 'globe') {
        const s = 1 + Math.sin(t * 3 + d.phase) * 0.08;
        d.root.scaling.set(s, s, s);
      }

      const dd = dist(player.pos, d.pos);
      if (d.kind === 'gold') {
        if (dd <= stats.pickupRadius + 0.4) this.pickup(d);
      } else if (d.kind === 'globe') {
        const radius = stats.special.autoGlobe ? Math.max(stats.pickupRadius, 12) : stats.pickupRadius;
        if (dd <= radius && player.hp < stats.life - 1) {
          const nx = d.pos.x - player.pos.x;
          const nz = d.pos.z - player.pos.z;
          if (dd > 0.5) {
            const len = Math.hypot(nx, nz) || 1;
            const move = Math.min(dd, (stats.special.autoGlobe ? 16 : 9) * dt);
            d.pos = { x: d.pos.x - (nx / len) * move, z: d.pos.z - (nz / len) * move };
            d.root.position.set(d.pos.x, 0, d.pos.z);
          }
          if (dd <= 1.2) this.pickup(d);
        }
      }
      // Предметы, как в Diablo 3, не подбираются простым проходом: клик по метке/предмету или E/кнопка взаимодействия.
    }
  }

  pickup(drop: LootDrop): boolean {
    if (drop.picked) return false;
    const game = this.game;
    const player = game.player;
    const char = game.char;
    if (!player || !char) return false;
    if (drop.kind === 'gold') {
      char.gold += drop.amount;
      game.showNumber(drop.pos, 1.3, `+${drop.amount}`, 'gold');
      game.audio.play('gold');
      this.removeDrop(drop);
      return true;
    }
    if (drop.kind === 'globe') {
      if (player.hp >= player.stats.life - 1) return false;
      const healAmt = player.stats.life * 0.15 * (1 + (player.stats.special.globeBonus ?? 0));
      player.heal(healAmt, true);
      game.showNumber(player.pos, 2.1, `+${Math.round(healAmt)}`, 'heal');
      game.fx.heal(drop.pos, '#ff6677');
      game.audio.play('pickup', { variant: 1, rate: 0.8 });
      this.removeDrop(drop);
      return true;
    }
    const item = drop.item;
    if (!item) return false;
    const idx = char.inventory.indexOf(null);
    if (idx < 0) {
      if (game.time - this.lastFullToast > 2.5) {
        this.lastFullToast = game.time;
        game.toast('Инвентарь полон', 'warn');
        game.audio.play('deny');
      }
      return false;
    }
    char.inventory[idx] = item;
    game.ui.markItemNew(item.uid);
    const rarityIdx = item.rarity === 'magic' ? 1 : item.rarity === 'rare' ? 2 : item.rarity === 'legendary' ? 3 : item.rarity === 'set' ? 4 : 0;
    game.audio.play('pickup', { variant: rarityIdx });
    game.onInventoryChanged();
    this.removeDrop(drop);
    return true;
  }

  pickupNearest(pos: Vec2, radius: number): boolean {
    let best: LootDrop | null = null;
    let bestD = Infinity;
    for (const d of this.drops) {
      if (d.picked) continue;
      const dd = dist(pos, d.pos);
      if (dd <= radius && dd < bestD) {
        bestD = dd;
        best = d;
      }
    }
    if (best && this.pickup(best)) return true;
    return false;
  }

  private removeDrop(drop: LootDrop): void {
    drop.picked = true;
    this.disposeDrop(drop);
    const i = this.drops.indexOf(drop);
    if (i >= 0) this.drops.splice(i, 1);
  }
}
