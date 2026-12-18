// Procedurally generated national flags. Each nation's flag comes from a seed
// (its id), so it is the same everywhere without storing any images.

import { makeRng } from './util/rng.js';

const PALETTE = ['#c8102e', '#012169', '#ffffff', '#ffcc00', '#007a3d', '#000000', '#0072ce', '#ff8200', '#7a1f3d', '#00a3a3', '#5b2c86', '#d4af37'];
const cache = new Map();

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastPick(rng, against, pool) {
  const ok = pool.filter((c) => Math.abs(luminance(c) - luminance(against)) > 70 && c !== against);
  return rng.pick(ok.length ? ok : ['#ffffff', '#000000']);
}

function star(ctx, x, y, r, points, inner = 0.45) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rad = i % 2 ? r * inner : r;
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
}

function emblem(ctx, rng, kind, x, y, r, color, bg) {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  switch (kind) {
    case 'star': star(ctx, x, y, r, rng.pick([5, 6, 7, 8])); break;
    case 'disc': ctx.beginPath(); ctx.arc(x, y, r * 0.8, 0, Math.PI * 2); ctx.fill(); break;
    case 'ring':
      ctx.lineWidth = r * 0.25; ctx.beginPath(); ctx.arc(x, y, r * 0.75, 0, Math.PI * 2); ctx.stroke();
      star(ctx, x, y, r * 0.4, 5); break;
    case 'sun': {
      const rays = rng.int(8, 16);
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a - 0.12) * r * 0.5, y + Math.sin(a - 0.12) * r * 0.5);
        ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        ctx.lineTo(x + Math.cos(a + 0.12) * r * 0.5, y + Math.sin(a + 0.12) * r * 0.5);
        ctx.fill();
      }
      ctx.beginPath(); ctx.arc(x, y, r * 0.48, 0, Math.PI * 2); ctx.fill(); break;
    }
    case 'diamond':
      ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.7, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.7, y); ctx.fill();
      ctx.fillStyle = bg; star(ctx, x, y, r * 0.35, 4); break;
    case 'cluster': {
      const n = rng.int(3, 7);
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
        star(ctx, x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.28, 5);
      }
      break;
    }
    case 'chevrons':
      ctx.lineWidth = r * 0.22;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(x - r * 0.7, y + i * r * 0.45 + r * 0.25);
        ctx.lineTo(x, y + i * r * 0.45 - r * 0.2);
        ctx.lineTo(x + r * 0.7, y + i * r * 0.45 + r * 0.25);
        ctx.stroke();
      }
      break;
  }
}

export function drawFlag(nation, width = 120) {
  const key = `${nation.id}:${width}`;
  if (cache.has(key)) return cache.get(key);
  const rng = makeRng(`flag-v1:${nation.id}`);
  const W = width, H = Math.round(width * 0.62);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  const main = nation.color === '#e9ecef' ? '#ffffff' : nation.color === '#343a40' ? '#012169' : nation.color;
  const pool = PALETTE.filter((c) => c !== main);
  const second = contrastPick(rng, main, pool);
  const third = rng.pick(pool.filter((c) => c !== second));
  const emblemKind = rng.pick(['star', 'disc', 'ring', 'sun', 'diamond', 'cluster', 'chevrons']);
  const layout = rng.pick(['hstripes', 'vtricolor', 'cross', 'diagonal', 'canton', 'hoist', 'centre', 'border']);

  ctx.fillStyle = main;
  ctx.fillRect(0, 0, W, H);
  let ex = W / 2, ey = H / 2, er = H * 0.28, ebg = main;
  let emblemColor = second;

  switch (layout) {
    case 'hstripes': {
      const n = rng.int(2, 4);
      const cols = [main, second, third, main];
      for (let i = 0; i < n; i++) { ctx.fillStyle = cols[i % cols.length]; ctx.fillRect(0, (i * H) / n, W, H / n + 1); }
      ebg = cols[Math.floor(n / 2) % cols.length];
      emblemColor = contrastPick(rng, ebg, PALETTE);
      break;
    }
    case 'vtricolor': {
      const cols = [main, second, third];
      for (let i = 0; i < 3; i++) { ctx.fillStyle = cols[i]; ctx.fillRect((i * W) / 3, 0, W / 3 + 1, H); }
      ebg = second; emblemColor = contrastPick(rng, second, PALETTE); er = H * 0.2;
      break;
    }
    case 'cross': {
      ctx.fillStyle = second;
      const cx = W * 0.36, t = H * 0.2;
      ctx.fillRect(cx - t / 2, 0, t, H); ctx.fillRect(0, H / 2 - t / 2, W, t);
      ex = W * 0.75; ey = H * 0.26; er = H * 0.16; emblemColor = second;
      break;
    }
    case 'diagonal': {
      ctx.fillStyle = second;
      ctx.beginPath(); ctx.moveTo(0, H); ctx.lineTo(0, H * 0.7); ctx.lineTo(W * 0.85, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H * 0.3); ctx.lineTo(W * 0.15, H); ctx.fill();
      ex = W * 0.2; ey = H * 0.25; er = H * 0.17; emblemColor = contrastPick(rng, main, PALETTE);
      break;
    }
    case 'canton': {
      const n = rng.int(3, 7);
      for (let i = 0; i < n; i++) if (i % 2) { ctx.fillStyle = second; ctx.fillRect(0, (i * H) / n, W, H / n + 1); }
      ctx.fillStyle = third; ctx.fillRect(0, 0, W * 0.42, H * 0.55);
      ex = W * 0.21; ey = H * 0.275; er = H * 0.2; ebg = third; emblemColor = contrastPick(rng, third, PALETTE);
      break;
    }
    case 'hoist': {
      ctx.fillStyle = second; ctx.fillRect(0, H / 2, W, H / 2);
      ctx.fillStyle = third; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 0.42, H / 2); ctx.lineTo(0, H); ctx.fill();
      ex = W * 0.14; er = H * 0.15; ebg = third; emblemColor = contrastPick(rng, third, PALETTE);
      break;
    }
    case 'centre': {
      ctx.fillStyle = second; ctx.fillRect(0, 0, W, H * 0.18); ctx.fillRect(0, H * 0.82, W, H * 0.18);
      er = H * 0.3; emblemColor = contrastPick(rng, main, PALETTE);
      break;
    }
    case 'border': {
      ctx.fillStyle = second; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = main; ctx.fillRect(W * 0.08, H * 0.12, W * 0.84, H * 0.76);
      emblemColor = second;
      break;
    }
  }
  emblem(ctx, rng, emblemKind, ex, ey, er, emblemColor, ebg);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = Math.max(1, W / 120);
  ctx.strokeRect(0, 0, W, H);

  const result = { canvas, url: canvas.toDataURL('image/png'), layout, emblem: emblemKind };
  cache.set(key, result);
  return result;
}
