import * as THREE from 'three';
import { Rng } from '../core/math';

/**
 * Procedural canvas textures – no external/copyrighted image assets.
 * Generated once at startup; sizes are kept small for mobile memory budgets.
 */
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, rng: Rng, amount: number, alpha = 0.08): void {
  for (let i = 0; i < amount; i++) {
    const v = rng.int(0, 255);
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * rng.next()})`;
    const s = rng.range(1, 3);
    ctx.fillRect(rng.range(0, w), rng.range(0, h), s, s);
  }
}

function tex(c: HTMLCanvasElement, repeat = 1, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function asphaltTexture(): THREE.CanvasTexture {
  const S = 512, rng = new Rng(11);
  const [c, g] = canvas(S, S);
  g.fillStyle = '#2b2c2e';
  g.fillRect(0, 0, S, S);
  noise(g, S, S, rng, 26000, 0.18);
  // stains / patches
  for (let i = 0; i < 18; i++) {
    g.fillStyle = `rgba(${rng.pick([12, 20, 40])},${rng.pick([12, 18, 36])},${rng.pick([12, 16, 30])},${rng.range(0.15, 0.35)})`;
    g.beginPath();
    g.ellipse(rng.range(0, S), rng.range(0, S), rng.range(10, 60), rng.range(8, 40), rng.range(0, 3), 0, Math.PI * 2);
    g.fill();
  }
  // cracks
  g.strokeStyle = 'rgba(8,8,8,0.7)';
  for (let i = 0; i < 14; i++) {
    g.lineWidth = rng.range(0.6, 1.8);
    g.beginPath();
    let x = rng.range(0, S), y = rng.range(0, S);
    g.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      x += rng.range(-22, 22);
      y += rng.range(-22, 22);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  return tex(c);
}

export function sidewalkTexture(): THREE.CanvasTexture {
  const S = 256, rng = new Rng(21);
  const [c, g] = canvas(S, S);
  g.fillStyle = '#56585a';
  g.fillRect(0, 0, S, S);
  const tile = 64;
  for (let y = 0; y < S; y += tile)
    for (let x = 0; x < S; x += tile) {
      const v = rng.int(76, 96);
      g.fillStyle = `rgb(${v},${v},${v - 3})`;
      g.fillRect(x + 2, y + 2, tile - 4, tile - 4);
    }
  noise(g, S, S, rng, 9000, 0.22);
  g.strokeStyle = 'rgba(20,20,20,0.5)';
  for (let i = 0; i < 6; i++) {
    g.lineWidth = 1;
    g.beginPath();
    let x = rng.range(0, S), y = rng.range(0, S);
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) g.lineTo((x += rng.range(-15, 15)), (y += rng.range(-15, 15)));
    g.stroke();
  }
  return tex(c);
}

export type FacadeStyle = 'brick' | 'concrete' | 'store' | 'office';

/**
 * Facade texture covering 4 bays x 4 floors (16m x 12.8m of wall). Returns colour map and an
 * emissive map containing only the few lit windows (cheap "life" in the dark city).
 */
export function facadeTexture(style: FacadeStyle, seed: number): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const S = 256, B = 64, rng = new Rng(seed);
  const [c, g] = canvas(S, S);
  const [ec, eg] = canvas(S, S);
  eg.fillStyle = '#000';
  eg.fillRect(0, 0, S, S);
  const base = { brick: '#5a3127', concrete: '#67645f', store: '#4a4f52', office: '#3a4249' }[style];
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  if (style === 'brick') {
    for (let y = 0; y < S; y += 4)
      for (let x = (y / 4) % 2 ? -4 : 0; x < S; x += 8) {
        const v = rng.int(-14, 14);
        g.fillStyle = `rgb(${92 + v},${46 + v / 2},${36 + v / 2})`;
        g.fillRect(x + 0.5, y + 0.5, 7, 3);
      }
  } else if (style === 'concrete') {
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = 0; y < S; y += B) g.fillRect(0, y + B - 3, S, 3);
  } else if (style === 'office') {
    g.fillStyle = 'rgba(255,255,255,0.06)';
    for (let x = 0; x < S; x += B) g.fillRect(x, 0, 3, S);
  }
  noise(g, S, S, rng, 5000, 0.25);
  for (let fy = 0; fy < 4; fy++)
    for (let bx = 0; bx < 4; bx++) {
      const ox = bx * B, oy = fy * B;
      const wx = ox + (style === 'office' ? 6 : 16), ww = style === 'office' ? 52 : 32, wy = oy + 14, wh = 34;
      const lit = rng.chance(0.07);
      g.fillStyle = '#17191b';
      g.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
      const glass = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
      glass.addColorStop(0, lit ? '#e0b060' : '#1f2a33');
      glass.addColorStop(1, lit ? '#8a5a24' : '#0b0f13');
      g.fillStyle = glass;
      g.fillRect(wx, wy, ww, wh);
      if (lit) {
        eg.fillStyle = rng.pick(['#ffb45a', '#ffcf8a', '#d8e4ff']);
        eg.fillRect(wx, wy, ww, wh);
        eg.fillStyle = 'rgba(0,0,0,0.5)'; // curtain silhouette
        eg.fillRect(wx + ww * rng.range(0.3, 0.7), wy, 3, wh);
      } else if (rng.chance(0.25)) {
        g.fillStyle = '#040506';
        g.beginPath();
        g.moveTo(wx + rng.range(0, ww), wy);
        g.lineTo(wx + ww, wy + rng.range(0, wh));
        g.lineTo(wx + rng.range(0, ww), wy + wh);
        g.fill();
      } else if (rng.chance(0.2)) {
        g.fillStyle = '#5b4630';
        for (let i = 0; i < 3; i++) {
          g.save();
          g.translate(wx + ww / 2, wy + 6 + i * 11);
          g.rotate(rng.range(-0.15, 0.15));
          g.fillRect(-ww / 2 - 2, -3, ww + 4, 6);
          g.restore();
        }
      }
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(wx - 3, wy + wh + 2, ww + 6, 3);
      g.fillStyle = `rgba(0,0,0,${rng.range(0.05, 0.16)})`;
      g.fillRect(wx + rng.range(0, ww), wy + wh + 4, rng.range(1, 3), rng.range(6, 22));
    }
  const emissive = tex(ec, 1);
  return { map: tex(c, 1), emissive };
}

export function gravelTexture(): THREE.CanvasTexture {
  const S = 128, rng = new Rng(5);
  const [c, g] = canvas(S, S);
  g.fillStyle = '#5a5956';
  g.fillRect(0, 0, S, S);
  noise(g, S, S, rng, 6000, 0.35);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 6; i++) g.fillRect(rng.range(0, S), rng.range(0, S), rng.range(10, 40), rng.range(10, 40));
  return tex(c);
}

export function stripeTexture(a: string, b: string): THREE.CanvasTexture {
  const [c, g] = canvas(64, 16);
  g.fillStyle = a;
  g.fillRect(0, 0, 64, 16);
  g.fillStyle = b;
  for (let x = -16; x < 64; x += 16) {
    g.beginPath();
    g.moveTo(x, 16);
    g.lineTo(x + 8, 0);
    g.lineTo(x + 16, 0);
    g.lineTo(x + 8, 16);
    g.fill();
  }
  return tex(c);
}

/** Emissive mask for lit windows is baked into facade colour; this returns a storefront strip. */
export function storefrontTexture(seed: number): THREE.CanvasTexture {
  const W = 256, Hh = 128, rng = new Rng(seed);
  const [c, g] = canvas(W, Hh);
  g.fillStyle = '#1d1f21';
  g.fillRect(0, 0, W, Hh);
  // shutters or broken glass
  for (let i = 0; i < 2; i++) {
    const x = 10 + i * 124;
    if (rng.chance(0.55)) {
      g.fillStyle = '#5e6266';
      g.fillRect(x, 24, 112, 104);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      for (let y = 26; y < Hh; y += 6) g.fillRect(x, y, 112, 2);
      // graffiti-like scribble (abstract, original)
      g.strokeStyle = rng.pick(['#a33', '#3a8', '#d6c34a', '#7a4fc9']);
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(x + 10, 80);
      for (let k = 0; k < 6; k++) g.lineTo(x + 18 + k * 15, 60 + rng.range(-18, 18));
      g.stroke();
    } else {
      g.fillStyle = '#0e1418';
      g.fillRect(x, 24, 112, 104);
      g.strokeStyle = 'rgba(200,220,230,0.25)';
      g.lineWidth = 1;
      for (let k = 0; k < 5; k++) {
        g.beginPath();
        g.moveTo(x + 56, 76);
        g.lineTo(x + rng.range(0, 112), 24 + rng.range(0, 104));
        g.stroke();
      }
    }
  }
  // sign board
  g.fillStyle = rng.pick(['#2c3e50', '#4a2323', '#23402c', '#3d3320']);
  g.fillRect(0, 0, W, 20);
  g.fillStyle = 'rgba(230,220,200,0.55)';
  g.font = 'bold 14px sans-serif';
  g.fillText(rng.pick(['PHARMACY', 'LIQUOR', 'DELI & GROCERY', 'PAWN', 'LAUNDRY', 'HARDWARE']), 12, 15);
  noise(g, W, Hh, rng, 2500, 0.2);
  return tex(c, 1);
}

/** Soft radial gradient used for fake light pools, blood splats and blob shadows. */
export function radialTexture(inner: string, outer: string): THREE.CanvasTexture {
  const S = 128;
  const [c, g] = canvas(S, S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, outer);
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function bloodTexture(): THREE.CanvasTexture {
  const S = 128, rng = new Rng(77);
  const [c, g] = canvas(S, S);
  g.fillStyle = 'rgba(80,6,6,0.9)';
  for (let i = 0; i < 16; i++) {
    g.beginPath();
    const r = i === 0 ? 26 : rng.range(3, 12);
    const d = i === 0 ? 0 : rng.range(14, 50);
    const a = rng.range(0, Math.PI * 2);
    g.arc(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
