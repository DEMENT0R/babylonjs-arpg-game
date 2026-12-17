import type { Game } from '../game/game';
import { CELL_SIZE } from '../content/zones';
import { roomWallEdges } from '../engine/zoneGen';
import { RARITY_INFO } from '../content/items';

function hexA(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Отрисовка миникарты (локальный обзор вокруг игрока) и полноэкранной карты.
export function drawZoneMap(canvas: HTMLCanvasElement, game: Game, mode: 'minimap' | 'full'): void {
  const ctx = canvas.getContext('2d');
  if (!ctx || !game.zone) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const zone = game.zone;
  const nav = zone.nav;
  const theme = game.zoneTheme(zone.theme);
  const accent = theme.accentColors[0] ?? '#35c8ff';

  let cellPx: number;
  let ox: number;
  let oy: number;
  if (mode === 'full') {
    cellPx = Math.min((W - 20) / nav.w, (H - 20) / nav.h);
    ox = (W - nav.w * cellPx) / 2;
    oy = (H - nav.h * cellPx) / 2;
  } else {
    cellPx = 12.5;
    const p = game.player;
    const cx = p ? p.pos.x / CELL_SIZE : nav.w / 2;
    const cz = p ? p.pos.z / CELL_SIZE : nav.h / 2;
    ox = W / 2 - cx * cellPx;
    oy = H / 2 - (nav.h - cz) * cellPx;
  }
  const toPx = (wx: number, wz: number) => ({
    x: ox + (wx / CELL_SIZE) * cellPx,
    y: oy + (nav.h - wz / CELL_SIZE) * cellPx,
  });

  if (mode === 'full') {
    ctx.fillStyle = 'rgba(8,10,16,0.88)';
    ctx.fillRect(0, 0, W, H);
  }

  // Пол.
  for (let cz = 0; cz < nav.h; cz++) {
    for (let cx = 0; cx < nav.w; cx++) {
      if (!nav.walk[cz * nav.w + cx]) continue;
      const x = ox + cx * cellPx;
      const y = oy + (nav.h - 1 - cz) * cellPx;
      if (mode === 'minimap' && (x < -cellPx || y < -cellPx || x > W || y > H)) continue;
      ctx.fillStyle = (cx + cz) % 2 === 0 ? hexA(theme.floorColors[2], 0.62) : hexA(theme.floorColors[2], 0.48);
      ctx.fillRect(x, y, cellPx + 0.5, cellPx + 0.5);
    }
  }
  // Контуры стен комнат: только границы с недоступной областью, без пересечений и линий поперёк проёмов.
  ctx.strokeStyle = hexA(accent, mode === 'full' ? 0.5 : 0.42);
  ctx.lineWidth = mode === 'full' ? 1.4 : 1.1;
  ctx.beginPath();
  for (const e of roomWallEdges(zone)) {
    if (e.horizontal) {
      const x = ox + e.x * cellPx;
      const y = oy + (nav.h - e.z) * cellPx;
      const len = e.len * cellPx;
      if (mode === 'minimap' && (x + len < 0 || x > W || y < 0 || y > H)) continue;
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y);
    } else {
      const x = ox + e.x * cellPx;
      const y = oy + (nav.h - (e.z + e.len)) * cellPx;
      const len = e.len * cellPx;
      if (mode === 'minimap' && (x < 0 || x > W || y + len < 0 || y > H)) continue;
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + len);
    }
  }
  ctx.stroke();

  const dot = (wx: number, wz: number, color: string, r: number, shape: 'circle' | 'diamond' | 'ring' = 'circle') => {
    const p = toPx(wx, wz);
    if (mode === 'minimap' && (p.x < -8 || p.y < -8 || p.x > W + 8 || p.y > H + 8)) return;
    ctx.beginPath();
    if (shape === 'diamond') {
      ctx.moveTo(p.x, p.y - r * 1.5);
      ctx.lineTo(p.x + r * 1.3, p.y);
      ctx.lineTo(p.x, p.y + r * 1.5);
      ctx.lineTo(p.x - r * 1.3, p.y);
      ctx.closePath();
    } else {
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    }
    if (shape === 'ring') {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
  };

  for (const n of game.npcs) {
    dot(n.pos.x, n.pos.z, '#ffd75e', mode === 'full' ? 4 : 3.2, 'diamond');
  }
  for (const pv of game.portalVisuals) {
    dot(pv.pos.x, pv.pos.z, game.render.skins.portalColor(pv.kind), mode === 'full' ? 5 : 4, 'ring');
  }
  for (const d of game.loot.drops) {
    if (d.kind !== 'item' || !d.item) continue;
    if (d.item.rarity === 'common' || d.item.rarity === 'magic') continue;
    dot(d.pos.x, d.pos.z, RARITY_INFO[d.item.rarity].color, mode === 'full' ? 2.5 : 2);
  }
  for (const e of game.enemies) {
    if (e.dead) continue;
    if (mode === 'minimap' && game.player) {
      const dx = e.pos.x - game.player.pos.x;
      const dz = e.pos.z - game.player.pos.z;
      if (dx * dx + dz * dz > 40 * 40) continue;
    }
    if (e.isBoss) dot(e.pos.x, e.pos.z, '#ff4444', mode === 'full' ? 6 : 5, 'diamond');
    else if (e.elite) dot(e.pos.x, e.pos.z, e.affixes[0]?.color ?? '#ffb347', mode === 'full' ? 4.2 : 3.4, 'diamond');
    else dot(e.pos.x, e.pos.z, '#ff5555', mode === 'full' ? 2.4 : 2);
  }

  const p = game.player;
  if (p) {
    const pp = toPx(p.pos.x, p.pos.z);
    const r = mode === 'full' ? 7 : 6;
    ctx.save();
    ctx.translate(pp.x, pp.y);
    ctx.rotate(Math.atan2(p.facing.x, p.facing.z));
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.72, r * 0.8);
    ctx.lineTo(0, r * 0.35);
    ctx.lineTo(-r * 0.72, r * 0.8);
    ctx.closePath();
    ctx.fillStyle = '#eaf6ff';
    ctx.strokeStyle = '#35c8ff';
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
