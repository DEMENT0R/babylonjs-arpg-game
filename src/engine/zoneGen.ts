import { NavGrid, type NavObstacle } from './nav';
import { Rng, makeSeed } from '../core/rng';
import { CELL_SIZE, HUB_LAYOUT, THEMES, themeForDepth, type PropKind, type ThemeId, type ZoneTheme } from '../content/zones';
import { NPCS } from '../content/npcs';
import { ENEMIES } from '../content/enemies';
import type { Vec2 } from '../types';

export interface GenRoom {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  cx: number;
  cz: number;
  start: boolean;
}

export interface GenNpc {
  npcId: string;
  x: number;
  z: number;
}

export interface GenPortal {
  kind: 'rift' | 'exit';
  x: number;
  z: number;
}

export interface GenSpawn {
  defId: string;
  x: number;
  z: number;
  elite: boolean;
}

export interface PropPlacement {
  kind: PropKind;
  x: number;
  z: number;
  rotY: number;
  variant: number;
}

export interface GenZone {
  seed: number;
  theme: ThemeId;
  name: string;
  subtitle: string;
  nav: NavGrid;
  gridW: number;
  gridH: number;
  rooms: GenRoom[];
  startRoom: GenRoom;
  playerSpawn: Vec2;
  npcs: GenNpc[];
  portals: GenPortal[];
  spawns: GenSpawn[];
  props: PropPlacement[];
  hub: boolean;
  depth: number;
}

const cellCenter = (cx: number, cz: number): Vec2 => ({ x: (cx + 0.5) * CELL_SIZE, z: (cz + 0.5) * CELL_SIZE });

function carveRoom(nav: NavGrid, x1: number, z1: number, x2: number, z2: number): void {
  for (let z = z1; z <= z2; z++) for (let x = x1; x <= x2; x++) nav.setWalk(x, z, true);
}

function carveCorridor(nav: NavGrid, ax: number, az: number, bx: number, bz: number, rng: Rng): void {
  const horizFirst = rng.chance(0.5);
  const carveX = (x1: number, x2: number, z: number) => {
    const lo = Math.min(x1, x2);
    const hi = Math.max(x1, x2);
    for (let x = lo; x <= hi; x++) {
      for (let dz = 0; dz < 3; dz++) nav.setWalk(x, z + dz, true);
    }
  };
  const carveZ = (z1: number, z2: number, x: number) => {
    const lo = Math.min(z1, z2);
    const hi = Math.max(z1, z2);
    for (let z = lo; z <= hi; z++) {
      for (let dx = 0; dx < 3; dx++) nav.setWalk(x + dx, z, true);
    }
  };
  if (horizFirst) {
    carveX(ax, bx, az);
    carveZ(az, bz, bx);
  } else {
    carveZ(az, bz, ax);
    carveX(ax, bx, bz);
  }
}

function isEdgeCell(nav: NavGrid, cx: number, cz: number): boolean {
  return !nav.isWalk(cx + 1, cz) || !nav.isWalk(cx - 1, cz) || !nav.isWalk(cx, cz + 1) || !nav.isWalk(cx, cz - 1);
}

interface PropFootprint {
  obstacle: NavObstacle;
  radius: number;
}

/** Коллизия пропа в мировых координатах; совпадает с его визуальным силуэтом. */
function propFootprint(kind: PropKind, x: number, z: number, rotY: number): PropFootprint {
  const circle = (r: number): PropFootprint => ({ obstacle: { kind: 'circle', x, z, r }, radius: r });
  const box = (hw: number, hd: number): PropFootprint => ({
    obstacle: { kind: 'box', x, z, hw, hd, rot: rotY },
    radius: Math.hypot(hw, hd),
  });
  switch (kind) {
    case 'car':
      return box(1.08, 2.02);
    case 'streetlight':
      return circle(0.3);
    case 'sign':
      return box(1.25, 0.35);
    case 'crate':
      return circle(0.7);
    case 'barrel':
      return circle(0.45);
    case 'dumpster':
      return box(1.0, 0.68);
    case 'pillar':
      return circle(0.62);
    case 'obelisk':
      return circle(0.72);
    case 'server':
      return box(0.55, 0.46);
    case 'vending':
      return box(0.58, 0.47);
    case 'barrier':
      return box(0.98, 0.4);
    case 'statue':
      return circle(0.85);
    case 'pipes':
      return box(1.35, 0.3);
  }
}

/** Проверяет, что силуэт пропа целиком лежит на полу и не задевает стены/другие пропы. */
function footprintFits(nav: NavGrid, o: NavObstacle): boolean {
  if (o.kind === 'circle') return !nav.circleBlocked(o.x, o.z, o.r + 0.06);
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  for (let ix = 0; ix <= 4; ix++) {
    for (let iz = 0; iz <= 4; iz++) {
      const lx = (ix / 4 * 2 - 1) * o.hw;
      const lz = (iz / 4 * 2 - 1) * o.hd;
      const wx = o.x + lx * c + lz * s;
      const wz = o.z - lx * s + lz * c;
      if (nav.circleBlocked(wx, wz, 0.06)) return false;
    }
  }
  return true;
}

interface ClearPoint {
  x: number;
  z: number;
  r: number;
}

function generateProps(
  rng: Rng,
  nav: NavGrid,
  rooms: GenRoom[],
  mix: PropKind[],
  avoid: ClearPoint[],
  density = 1,
): PropPlacement[] {
  const props: PropPlacement[] = [];
  const used: ClearPoint[] = [...avoid];
  const interiorKinds: PropKind[] = ['crate', 'barrel', 'server', 'sign', 'streetlight', 'pillar', 'obelisk', 'statue', 'vending', 'pipes', 'barrier'];
  for (const room of rooms) {
    const rw = room.x2 - room.x1 + 1;
    const rh = room.z2 - room.z1 + 1;
    const count = Math.max(1, Math.round(rw * rh * 0.075 * density));
    for (let i = 0; i < count; i++) {
      for (let attempt = 0; attempt < 36; attempt++) {
        const cx = rng.int(room.x1, room.x2);
        const cz = rng.int(room.z1, room.z2);
        if (!nav.isWalk(cx, cz)) continue;
        const edge = isEdgeCell(nav, cx, cz);
        const x = (cx + 0.5) * CELL_SIZE + rng.range(-0.4, 0.4);
        const z = (cz + 0.5) * CELL_SIZE + rng.range(-0.4, 0.4);
        const pool = edge ? mix : mix.filter((k) => interiorKinds.includes(k));
        const kind = rng.pick(pool.length ? pool : mix);
        let rotY = rng.chance(0.5) ? 0 : Math.PI / 2;
        if (kind === 'car' || kind === 'dumpster' || kind === 'vending' || kind === 'barrier') rotY += rng.chance(0.5) ? 0 : Math.PI;
        const shape = propFootprint(kind, x, z, rotY);
        if (!footprintFits(nav, shape.obstacle)) continue;
        let ok = true;
        for (const u of used) {
          const dx = u.x - x;
          const dz = u.z - z;
          const minD = u.r + shape.radius + 0.35;
          if (dx * dx + dz * dz < minD * minD) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        props.push({ kind, x, z, rotY, variant: rng.int(0, 5) });
        nav.addObstacle(shape.obstacle);
        used.push({ x, z, r: shape.radius + 0.35 });
        break;
      }
    }
  }
  return props;
}

export interface RoomWallEdge {
  horizontal: boolean;
  /** Координата начала ребра в клетках по x (для горизонтального) или по z (для вертикального). */
  x: number;
  z: number;
  len: number;
  /** Направление внутрь комнаты по нормали (±1). */
  inward: number;
  room: number;
}

/**
 * Рёбра стен комнат (в клетках): границы объединения комнат, обращённые к неигровому
 * пространству. Проёмы в коридоры и общие границы смежных комнат не рисуются,
 * поэтому контуры комнат не пересекаются и не перекрывают проходы.
 */
export function roomWallEdges(zone: GenZone): RoomWallEdge[] {
  const nav = zone.nav;
  const w = zone.gridW;
  const h = zone.gridH;
  const roomOf = new Int16Array(w * h).fill(-1);
  zone.rooms.forEach((r, idx) => {
    for (let z = Math.max(0, r.z1); z <= Math.min(h - 1, r.z2); z++) {
      for (let x = Math.max(0, r.x1); x <= Math.min(w - 1, r.x2); x++) roomOf[z * w + x] = idx;
    }
  });
  const isRoom = (x: number, z: number) => x >= 0 && z >= 0 && x < w && z < h && roomOf[z * w + x] >= 0;
  const lines = new Map<string, number[]>();
  const add = (key: string, start: number) => {
    let list = lines.get(key);
    if (!list) {
      list = [];
      lines.set(key, list);
    }
    list.push(start);
  };
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const room = roomOf[z * w + x];
      if (room < 0) continue;
      if (!isRoom(x + 1, z) && !nav.isWalk(x + 1, z)) add(`v:${x + 1}:${room}:-1`, z);
      if (!isRoom(x - 1, z) && !nav.isWalk(x - 1, z)) add(`v:${x}:${room}:1`, z);
      if (!isRoom(x, z + 1) && !nav.isWalk(x, z + 1)) add(`h:${z + 1}:${room}:-1`, x);
      if (!isRoom(x, z - 1) && !nav.isWalk(x, z - 1)) add(`h:${z}:${room}:1`, x);
    }
  }
  const out: RoomWallEdge[] = [];
  for (const [key, starts] of lines) {
    starts.sort((a, b) => a - b);
    const [axis, posStr, roomStr, inwardStr] = key.split(':');
    const pos = Number(posStr);
    const room = Number(roomStr);
    const inward = Number(inwardStr);
    let start = starts[0];
    let prev = starts[0];
    for (let i = 1; i <= starts.length; i++) {
      if (i < starts.length && starts[i] === prev + 1) {
        prev = starts[i];
        continue;
      }
      const len = prev - start + 1;
      if (axis === 'v') out.push({ horizontal: false, x: pos, z: start, len, inward, room });
      else out.push({ horizontal: true, x: start, z: pos, len, inward, room });
      if (i < starts.length) {
        start = starts[i];
        prev = starts[i];
      }
    }
  }
  return out;
}

export function generateHub(themeOverride?: ZoneTheme): GenZone {
  const nav = new NavGrid(HUB_LAYOUT.width, HUB_LAYOUT.height, CELL_SIZE);
  for (const r of HUB_LAYOUT.rooms) carveRoom(nav, r.x1, r.z1, r.x2, r.z2);
  const theme = themeOverride ?? THEMES.hub;
  const startRoom: GenRoom = {
    x1: HUB_LAYOUT.rooms[0].x1,
    z1: HUB_LAYOUT.rooms[0].z1,
    x2: HUB_LAYOUT.rooms[0].x2,
    z2: HUB_LAYOUT.rooms[0].z2,
    cx: Math.floor((HUB_LAYOUT.rooms[0].x1 + HUB_LAYOUT.rooms[0].x2) / 2),
    cz: Math.floor((HUB_LAYOUT.rooms[0].z1 + HUB_LAYOUT.rooms[0].z2) / 2),
    start: true,
  };
  const rooms: GenRoom[] = HUB_LAYOUT.rooms.map((r, i) => ({
    ...r,
    cx: Math.floor((r.x1 + r.x2) / 2),
    cz: Math.floor((r.z1 + r.z2) / 2),
    start: i === 0,
  }));
  const playerSpawn = cellCenter(HUB_LAYOUT.playerSpawn.x, HUB_LAYOUT.playerSpawn.z);
  const npcs: GenNpc[] = NPCS.map((n) => {
    const p = cellCenter(n.cell.x, n.cell.z);
    return { npcId: n.id, x: p.x, z: p.z };
  });
  const portalPos = cellCenter(HUB_LAYOUT.portal.x, HUB_LAYOUT.portal.z);
  const portals: GenPortal[] = [{ kind: 'rift', x: portalPos.x, z: portalPos.z }];
  const avoid: ClearPoint[] = [
    { x: playerSpawn.x, z: playerSpawn.z, r: 2.2 },
    { x: portalPos.x, z: portalPos.z, r: 3.2 },
    ...npcs.map((n) => ({ x: n.x, z: n.z, r: 2.4 })),
  ];
  const rng = new Rng(0x51ed270b);
  const props = generateProps(rng, nav, rooms, theme.propMix, avoid, 1.25);
  return {
    seed: 0x51ed270b,
    theme: 'hub',
    name: theme.name,
    subtitle: theme.subtitle,
    nav,
    gridW: nav.w,
    gridH: nav.h,
    rooms,
    startRoom,
    playerSpawn,
    npcs,
    portals,
    spawns: [],
    props,
    hub: true,
    depth: 0,
  };
}

export function generateRift(depth: number, seed = makeSeed(), themeOverride?: ZoneTheme): GenZone {
  const rng = new Rng(seed);
  const theme = themeOverride ?? themeForDepth(depth);
  const size = 40;
  const nav = new NavGrid(size, size, CELL_SIZE);
  const rooms: GenRoom[] = [];

  const targetRooms = 10;
  const tryPlace = (w: number, h: number, near?: GenRoom): GenRoom | null => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const x1 = near ? Math.max(2, Math.min(size - w - 3, near.cx + rng.int(-14, 14) - Math.floor(w / 2))) : rng.int(3, size - w - 4);
      const z1 = near ? Math.max(2, Math.min(size - h - 3, near.cz + rng.int(-14, 14) - Math.floor(h / 2))) : rng.int(3, size - h - 4);
      const x2 = x1 + w - 1;
      const z2 = z1 + h - 1;
      if (x1 < 2 || z1 < 2 || x2 > size - 3 || z2 > size - 3) continue;
      let overlap = false;
      for (const r of rooms) {
        if (x1 - 3 <= r.x2 && x2 + 3 >= r.x1 && z1 - 3 <= r.z2 && z2 + 3 >= r.z1) {
          overlap = true;
          break;
        }
      }
      if (overlap) continue;
      return { x1, z1, x2, z2, cx: Math.floor((x1 + x2) / 2), cz: Math.floor((z1 + z2) / 2), start: rooms.length === 0 };
    }
    return null;
  };

  let first: GenRoom | null = null;
  for (let i = 0; i < 40 && !first; i++) {
    const w = rng.int(6, 8);
    const h = rng.int(6, 7);
    first = tryPlace(w, h);
  }
  if (!first) first = { x1: 16, z1: 16, x2: 23, z2: 22, cx: 19, cz: 19, start: true };
  rooms.push(first);

  let guard = 0;
  while (rooms.length < targetRooms && guard++ < 160) {
    const prev = rooms[rooms.length - 1];
    const w = rng.int(4, 8);
    const h = rng.int(4, 7);
    const room = tryPlace(w, h, prev) ?? tryPlace(w, h);
    if (room) rooms.push(room);
  }

  for (const r of rooms) carveRoom(nav, r.x1, r.z1, r.x2, r.z2);
  for (let i = 1; i < rooms.length; i++) {
    carveCorridor(nav, rooms[i - 1].cx, rooms[i - 1].cz, rooms[i].cx, rooms[i].cz, rng);
  }
  const extraLoops = Math.min(3, Math.floor(rooms.length / 4));
  for (let i = 0; i < extraLoops; i++) {
    const a = rng.pick(rooms);
    const b = rng.pick(rooms);
    if (a === b) continue;
    carveCorridor(nav, a.cx, a.cz, b.cx, b.cz, rng);
  }

  const playerSpawn = cellCenter(first.cx, first.cz);

  // Спавны: по одному «элитному» пакету на часть комнат (минимум 2), остальные — обычные.
  const spawns: GenSpawn[] = [];
  const eliteRoomCount = Math.max(2, Math.min(rooms.length - 1, Math.round((rooms.length - 1) * Math.min(0.55, theme.eliteChance + 0.03 * depth + 0.12))));
  const order = rng.shuffle(rooms.filter((r) => !r.start).map((r) => r));
  const eliteRooms = new Set(order.slice(0, eliteRoomCount));
  const pool = theme.enemyPool.length ? theme.enemyPool : ['corrupted'];

  for (const room of rooms) {
    if (room.start) continue;
    const rw = room.x2 - room.x1 + 1;
    const rh = room.z2 - room.z1 + 1;
    const baseCount = Math.max(2, Math.min(5, Math.round((rw * rh) / 16) + Math.floor(depth / 3)));
    const isEliteRoom = eliteRooms.has(room);
    for (let i = 0; i < baseCount; i++) {
      const defId = rng.pick(pool);
      const elite = isEliteRoom && i === 0 && ENEMIES[defId]?.eliteEligible !== false;
      let pos: Vec2 | null = null;
      for (let attempt = 0; attempt < 12; attempt++) {
        const cx = rng.int(room.x1, room.x2);
        const cz = rng.int(room.z1, room.z2);
        if (!nav.isWalk(cx, cz)) continue;
        const p = { x: (cx + 0.5) * CELL_SIZE + rng.range(-0.7, 0.7), z: (cz + 0.5) * CELL_SIZE + rng.range(-0.7, 0.7) };
        if (nav.circleBlocked(p.x, p.z, 0.6)) continue;
        const dx = p.x - playerSpawn.x;
        const dz = p.z - playerSpawn.z;
        if (dx * dx + dz * dz < 10 * 10 && room === first) continue;
        pos = p;
        break;
      }
      if (!pos) pos = cellCenter(rng.int(room.x1, room.x2), rng.int(room.z1, room.z2));
      spawns.push({ defId, x: pos.x, z: pos.z, elite });
    }
  }

  const avoid: ClearPoint[] = [{ x: playerSpawn.x, z: playerSpawn.z, r: 2.2 }];
  for (const s of spawns) avoid.push({ x: s.x, z: s.z, r: 2.2 });
  const props = generateProps(rng, nav, rooms, theme.propMix, avoid, 1);

  return {
    seed,
    theme: theme.id,
    name: theme.name,
    subtitle: theme.subtitle,
    nav,
    gridW: nav.w,
    gridH: nav.h,
    rooms,
    startRoom: first,
    playerSpawn,
    npcs: [],
    portals: [],
    spawns,
    props,
    hub: false,
    depth,
  };
}

/** Случайная проходимая точка в комнате (для призыва босса/элиты). */
export function randomPointInRoom(nav: NavGrid, room: GenRoom, rng: Rng, avoid?: Vec2[], avoidRadius = 3): Vec2 {
  for (let attempt = 0; attempt < 40; attempt++) {
    const cx = rng.int(room.x1, room.x2);
    const cz = rng.int(room.z1, room.z2);
    if (!nav.isWalk(cx, cz)) continue;
    const p = { x: (cx + 0.5) * CELL_SIZE + rng.range(-0.6, 0.6), z: (cz + 0.5) * CELL_SIZE + rng.range(-0.6, 0.6) };
    if (nav.circleBlocked(p.x, p.z, 0.6)) continue;
    if (avoid) {
      let bad = false;
      for (const a of avoid) {
        const dx = a.x - p.x;
        const dz = a.z - p.z;
        if (dx * dx + dz * dz < avoidRadius * avoidRadius) {
          bad = true;
          break;
        }
      }
      if (bad) continue;
    }
    return p;
  }
  return cellCenter(room.cx, room.cz);
}
