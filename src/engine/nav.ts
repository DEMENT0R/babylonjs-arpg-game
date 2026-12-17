import type { Vec2 } from '../types';

interface HeapNode {
  idx: number;
  f: number;
}

class MinHeap {
  private data: HeapNode[] = [];

  get size(): number {
    return this.data.length;
  }

  push(node: HeapNode): void {
    const d = this.data;
    d.push(node);
    let i = d.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (d[p].f <= d[i].f) break;
      [d[p], d[i]] = [d[i], d[p]];
      i = p;
    }
  }

  pop(): HeapNode | undefined {
    const d = this.data;
    if (d.length === 0) return undefined;
    const top = d[0];
    const last = d.pop()!;
    if (d.length > 0) {
      d[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < d.length && d[l].f < d[m].f) m = l;
        if (r < d.length && d[r].f < d[m].f) m = r;
        if (m === i) break;
        [d[m], d[i]] = [d[i], d[m]];
        i = m;
      }
    }
    return top;
  }
}

const PATH_CLEARANCE = 0.45;

export type NavObstacle =
  | { kind: 'circle'; x: number; z: number; r: number }
  | { kind: 'box'; x: number; z: number; hw: number; hd: number; rot: number };

// Сеточная навигация: проходимость по клеткам, скольжение круга по стенам,
// A* с 8 направлениями и сглаживанием пути по прямой видимости.
export class NavGrid {
  readonly w: number;
  readonly h: number;
  readonly cell: number;
  readonly walk: Uint8Array;
  readonly obstacles: NavObstacle[] = [];
  private readonly blocked: Uint8Array;

  constructor(w: number, h: number, cell: number) {
    this.w = w;
    this.h = h;
    this.cell = cell;
    this.walk = new Uint8Array(w * h);
    this.blocked = new Uint8Array(w * h);
  }

  idx(cx: number, cz: number): number {
    return cz * this.w + cx;
  }

  inBounds(cx: number, cz: number): boolean {
    return cx >= 0 && cz >= 0 && cx < this.w && cz < this.h;
  }

  isWalk(cx: number, cz: number): boolean {
    return this.inBounds(cx, cz) && this.walk[cz * this.w + cx] === 1;
  }

  setWalk(cx: number, cz: number, v: boolean): void {
    if (this.inBounds(cx, cz)) this.walk[cz * this.w + cx] = v ? 1 : 0;
  }

  addObstacle(o: NavObstacle): void {
    this.obstacles.push(o);
    // Кэшируем клетки, недоступные для центров агентов при поиске пути.
    const bound = (o.kind === 'circle' ? o.r : Math.hypot(o.hw, o.hd)) + PATH_CLEARANCE;
    const minX = Math.floor((o.x - bound) / this.cell);
    const maxX = Math.floor((o.x + bound) / this.cell);
    const minZ = Math.floor((o.z - bound) / this.cell);
    const maxZ = Math.floor((o.z + bound) / this.cell);
    for (let cz = minZ; cz <= maxZ; cz++) {
      for (let cx = minX; cx <= maxX; cx++) {
        if (!this.inBounds(cx, cz)) continue;
        const px = (cx + 0.5) * this.cell;
        const pz = (cz + 0.5) * this.cell;
        if (this.hitsObstacle(px, pz, PATH_CLEARANCE, o)) this.blocked[this.idx(cx, cz)] = 1;
      }
    }
  }

  private hitsObstacle(x: number, z: number, r: number, o: NavObstacle): boolean {
    if (o.kind === 'circle') {
      const rr = o.r + r;
      const dx = o.x - x;
      const dz = o.z - z;
      return dx * dx + dz * dz < rr * rr - 1e-6;
    }
    const dx = x - o.x;
    const dz = z - o.z;
    const c = Math.cos(o.rot);
    const s = Math.sin(o.rot);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const nx = Math.max(-o.hw, Math.min(o.hw, lx));
    const nz = Math.max(-o.hd, Math.min(o.hd, lz));
    const ex = lx - nx;
    const ez = lz - nz;
    const d2 = ex * ex + ez * ez;
    if (d2 < 1e-9) return true;
    return d2 < r * r - 1e-6;
  }

  worldToCell(x: number, z: number): { cx: number; cz: number } {
    return { cx: Math.floor(x / this.cell), cz: Math.floor(z / this.cell) };
  }

  cellCenter(cx: number, cz: number): Vec2 {
    return { x: (cx + 0.5) * this.cell, z: (cz + 0.5) * this.cell };
  }

  isWalkableWorld(x: number, z: number): boolean {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    return this.isWalk(cx, cz);
  }

  circleBlocked(x: number, z: number, r: number): boolean {
    const c = this.cell;
    const minX = Math.floor((x - r) / c);
    const maxX = Math.floor((x + r) / c);
    const minZ = Math.floor((z - r) / c);
    const maxZ = Math.floor((z + r) / c);
    for (let cz = minZ; cz <= maxZ; cz++) {
      for (let cx = minX; cx <= maxX; cx++) {
        if (this.isWalk(cx, cz)) continue;
        const rx = cx * c;
        const rz = cz * c;
        const nx = Math.max(rx, Math.min(x, rx + c));
        const nz = Math.max(rz, Math.min(z, rz + c));
        const dx = x - nx;
        const dz = z - nz;
        if (dx * dx + dz * dz < r * r - 1e-6) return true;
      }
    }
    for (const o of this.obstacles) {
      if (this.hitsObstacle(x, z, r, o)) return true;
    }
    return false;
  }

  private cellFree(cx: number, cz: number): boolean {
    return this.isWalk(cx, cz) && this.blocked[this.idx(cx, cz)] === 0;
  }

  moveCircle(pos: Vec2, dx: number, dz: number, r: number): Vec2 {
    const dist = Math.hypot(dx, dz);
    const stepLen = Math.max(0.05, r * 0.5);
    const steps = Math.max(1, Math.ceil(dist / stepLen));
    let x = pos.x;
    let z = pos.z;
    const sx = dx / steps;
    const sz = dz / steps;
    for (let i = 0; i < steps; i++) {
      if (!this.circleBlocked(x + sx, z, r)) x += sx;
      if (!this.circleBlocked(x, z + sz, r)) z += sz;
    }
    return { x, z };
  }

  lineOfSight(a: Vec2, b: Vec2, r = 0.4): boolean {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-4) return !this.circleBlocked(a.x, a.z, r);
    const step = this.cell * 0.28;
    const n = Math.ceil(d / step);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      if (this.circleBlocked(a.x + dx * t, a.z + dz * t, r)) return false;
    }
    return true;
  }

  nearestWalkableWorld(x: number, z: number, searchRadius = 8): Vec2 | null {
    const { cx, cz } = this.worldToCell(x, z);
    if (this.isWalk(cx, cz) && !this.circleBlocked(x, z, 0.45)) return { x, z };
    for (let rad = 1; rad <= searchRadius; rad++) {
      let best: Vec2 | null = null;
      let bestD = Infinity;
      for (let dz = -rad; dz <= rad; dz++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (!this.cellFree(nx, nz)) continue;
          const p = this.cellCenter(nx, nz);
          const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
          if (d < bestD) {
            bestD = d;
            best = p;
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  findPath(from: Vec2, to: Vec2): Vec2[] {
    const c = this.cell;
    let t = this.worldToCell(to.x, to.z);
    if (!this.cellFree(t.cx, t.cz)) {
      const nw = this.nearestWalkableWorld(to.x, to.z);
      if (!nw) return [];
      to = nw;
      t = this.worldToCell(to.x, to.z);
    }
    if (this.lineOfSight(from, to, 0.45)) return [to];

    let s = this.worldToCell(from.x, from.z);
    if (!this.cellFree(s.cx, s.cz)) {
      const nw = this.nearestWalkableWorld(from.x, from.z);
      if (!nw) return [];
      s = this.worldToCell(nw.x, nw.z);
    }

    const n = this.w * this.h;
    const g = new Float32Array(n);
    g.fill(Infinity);
    const parent = new Int32Array(n);
    parent.fill(-1);
    const closed = new Uint8Array(n);
    const startIdx = this.idx(s.cx, s.cz);
    const targetIdx = this.idx(t.cx, t.cz);
    const heap = new MinHeap();
    g[startIdx] = 0;
    heap.push({ idx: startIdx, f: this.heuristic(s.cx, s.cz, t.cx, t.cz) });

    const dirs: [number, number, number][] = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.4142],
      [1, -1, 1.4142],
      [-1, 1, 1.4142],
      [-1, -1, 1.4142],
    ];

    let found = false;
    while (heap.size > 0) {
      const node = heap.pop()!;
      if (closed[node.idx]) continue;
      closed[node.idx] = 1;
      if (node.idx === targetIdx) {
        found = true;
        break;
      }
      const cx = node.idx % this.w;
      const cz = Math.floor(node.idx / this.w);
      for (const [dx, dz, cost] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (!this.cellFree(nx, nz)) continue;
        if (dx !== 0 && dz !== 0 && (!this.cellFree(cx + dx, cz) || !this.cellFree(cx, cz + dz))) continue;
        const nIdx = this.idx(nx, nz);
        if (closed[nIdx]) continue;
        const ng = g[node.idx] + cost;
        if (ng < g[nIdx]) {
          g[nIdx] = ng;
          parent[nIdx] = node.idx;
          heap.push({ idx: nIdx, f: ng + this.heuristic(nx, nz, t.cx, t.cz) });
        }
      }
    }
    if (!found) return [];

    const cells: Vec2[] = [];
    let cur = targetIdx;
    let guard = 0;
    while (cur !== -1 && guard++ < n + 5) {
      const cx = cur % this.w;
      const cz = Math.floor(cur / this.w);
      cells.push(this.cellCenter(cx, cz));
      if (cur === startIdx) break;
      cur = parent[cur];
    }
    cells.reverse();
    cells[0] = from;
    cells[cells.length - 1] = to;

    // Сглаживание: оставляем только узловые точки, видимые по прямой.
    const smooth: Vec2[] = [];
    let anchor = 0;
    while (anchor < cells.length - 1) {
      let next = cells.length - 1;
      for (; next > anchor + 1; next--) {
        if (this.lineOfSight(cells[anchor], cells[next], 0.45)) break;
      }
      smooth.push(cells[next]);
      anchor = next;
    }
    return smooth;
  }

  private heuristic(ax: number, az: number, bx: number, bz: number): number {
    const dx = Math.abs(ax - bx);
    const dz = Math.abs(az - bz);
    return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
  }
}
