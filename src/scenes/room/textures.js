import * as THREE from "three";
import { canvas, dataTex } from "../../core/textures.js";
import { rng, tileNoise } from "../../core/noise.js";

// Materials of the living room, painted in code.

/** light oak floor: planks of random lengths, grain, tiny bevels. One tile = 2.4 m square. */
export function oakFloor() {
  const S = 2048, plankW = S / 12.6, R = rng(4);
  const grainN = tileNoise(256, 256, 8, 4, 33);
  const color = canvas(S, S, (g) => {
    g.fillStyle = "#c79d70"; g.fillRect(0, 0, S, S);
    for (let row = 0; row * plankW < S; row++) {
      const y = row * plankW; let x = -R() * S * .5;
      while (x < S) {
        const L = S * (.28 + R() * .45), k = (R() - .5) * 34, warm = R() * 14;
        g.fillStyle = `rgb(${214 + k + warm | 0},${180 + k * .9 | 0},${140 + k * .7 - warm * .5 | 0})`;
        for (const dx of [0, S, -S]) g.fillRect(x + dx, y, L, plankW);
        // grain: long wavy streaks
        for (let i = 0; i < 26; i++) {
          const yy = y + R() * plankW, a = .04 + R() * .09, dark = R() < .65;
          g.strokeStyle = dark ? `rgba(120,78,40,${a})` : `rgba(255,236,205,${a * .8})`; g.lineWidth = .8 + R() * 2.2;
          g.beginPath();
          for (let s = 0; s <= 24; s++) { const px = x + L * s / 24, py = yy + Math.sin(s * .55 + i) * 1.6 + (grainN[((i * 9 + s) & 255) * 256 + (row * 7 & 255)] - .5) * 7; s ? g.lineTo(px, py) : g.moveTo(px, py); }
          g.stroke();
          for (const dx of [S, -S]) { g.save(); g.translate(dx, 0); g.stroke(); g.restore(); }
        }
        if (R() < .35) { const kx = x + R() * L, ky = y + plankW * (.3 + R() * .4); g.fillStyle = "rgba(110,70,38,.35)"; g.beginPath(); g.ellipse(kx, ky, 7 + R() * 8, 3 + R() * 3, 0, 0, 7); g.fill(); }
        g.fillStyle = "rgba(70,45,25,.55)"; g.fillRect(x - 1, y, 2, plankW); g.fillRect(x + S - 1, y, 2, plankW);
        x += L;
      }
      g.fillStyle = "rgba(70,45,25,.5)"; g.fillRect(0, y - 1, S, 2);
    }
  }, { repeat: true });
  // roughness: the seams and grain are a little rougher than the varnished surface
  const rough = canvas(512, 512, (g) => {
    g.drawImage(color.image, 0, 0, 512, 512);
    const d = g.getImageData(0, 0, 512, 512), a = d.data;
    for (let i = 0; i < a.length; i += 4) { const l = (a[i] + a[i + 1] + a[i + 2]) / 765; const v = 255 * (.42 - (l - .6) * .9); a[i] = a[i + 1] = a[i + 2] = Math.max(60, Math.min(220, v)); }
    g.putImageData(d, 0, 0);
  }, { srgb: false, repeat: true });
  return { color, rough };
}

/** warm limewash plaster */
export function plaster() {
  const W = 256, n = tileNoise(W, W, 4, 5, 41, .55), d = new Uint8Array(W * W * 4);
  for (let i = 0; i < W * W; i++) { const v = .93 + (n[i] - .5) * .12; d[i * 4] = 236 * v; d[i * 4 + 1] = 226 * v; d[i * 4 + 2] = 212 * v; d[i * 4 + 3] = 255; }
  return dataTex(d, W, W, { srgb: true });
}

/** cream bouclé / woven fabric: albedo variation and a bump height in alpha */
export function boucle(base = [226, 214, 196]) {
  const W = 256, R = rng(7), n = tileNoise(W, W, 32, 2, 51), d = new Uint8Array(W * W * 4);
  const loops = new Float32Array(W * W);
  for (let k = 0; k < 2600; k++) {
    const cx = R() * W, cy = R() * W, r = 1.5 + R() * 2.5;
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const dd = Math.hypot(x, y); if (dd < r) { const i = ((Math.floor(cy + y) + W) % W) * W + ((Math.floor(cx + x) + W) % W); loops[i] = Math.max(loops[i], 1 - dd / r); } }
  }
  for (let i = 0; i < W * W; i++) { const v = .82 + .22 * loops[i] + (n[i] - .5) * .1; d[i * 4] = base[0] * v; d[i * 4 + 1] = base[1] * v; d[i * 4 + 2] = base[2] * v; d[i * 4 + 3] = loops[i] * 255; }
  return dataTex(d, W, W, { srgb: true });
}

/** round jute rug, woven in concentric rows (uv of a disc) */
export function juteRug() {
  return canvas(2048, 2048, (g, w, h) => {
    const R = rng(12), c = w / 2;
    g.fillStyle = "#a88a63"; g.fillRect(0, 0, w, h);
    for (let r = 4; r < c; r += 9) {
      const k = (R() - .5) * 26;
      g.strokeStyle = `rgb(${172 + k | 0},${141 + k | 0},${102 + k * .8 | 0})`; g.lineWidth = 7;
      g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.stroke();
      // the braid: short slanted stitches
      const n = Math.floor(r * .9);
      g.strokeStyle = `rgba(90,66,40,.35)`; g.lineWidth = 1.6;
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, x = c + Math.cos(a) * r, y = c + Math.sin(a) * r; g.beginPath(); g.moveTo(x - Math.sin(a) * 3 - Math.cos(a) * 3, y + Math.cos(a) * 3 - Math.sin(a) * 3); g.lineTo(x + Math.sin(a) * 3 + Math.cos(a) * 3, y - Math.cos(a) * 3 + Math.sin(a) * 3); g.stroke(); }
    }
    g.strokeStyle = "#7f6443"; g.lineWidth = 16; g.beginPath(); g.arc(c, c, c - 14, 0, Math.PI * 2); g.stroke();
  });
}

/** walnut */
export function walnut() {
  return canvas(1024, 512, (g, w, h) => {
    const R = rng(19);
    g.fillStyle = "#6e4a30"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const y = R() * h, a = .06 + R() * .14;
      g.strokeStyle = R() < .6 ? `rgba(48,28,16,${a})` : `rgba(170,120,80,${a})`; g.lineWidth = .6 + R() * 2.4;
      g.beginPath(); for (let x = 0; x <= w; x += 16) { const yy = y + Math.sin(x * .012 + i) * 6 * R() + Math.sin(x * .004 + i * .3) * 10; x ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke();
    }
  }, { repeat: true });
}

/** an original abstract painting: overlapping arcs in earth tones */
export function abstractArt() {
  return canvas(768, 640, (g, w, h) => {
    g.fillStyle = "#e7ddcc"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#c9b79b"; g.fillRect(w * .52, 0, w * .48, h);
    g.fillStyle = "#2a2420"; g.beginPath(); g.arc(w * .34, h * .58, h * .34, Math.PI * .5, Math.PI * 1.5); g.fill();
    g.fillStyle = "#8c5a3a"; g.beginPath(); g.arc(w * .62, h * .36, h * .22, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#3b3430"; g.beginPath(); g.ellipse(w * .7, h * .76, h * .3, h * .16, 0, Math.PI, Math.PI * 2); g.fill();
    g.strokeStyle = "#2a2420"; g.lineWidth = 6; g.beginPath(); g.arc(w * .5, h * .5, h * .42, -.3, 1.2); g.stroke();
    const R = rng(3), d = g.getImageData(0, 0, w, h), a = d.data;
    for (let i = 0; i < a.length; i += 4) { const k = (R() - .5) * 14; a[i] += k; a[i + 1] += k; a[i + 2] += k; }
    g.putImageData(d, 0, 0);
  });
}

/** a monstera-like leaf (alpha) */
export function leafTex() {
  return canvas(256, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, w, 0); grd.addColorStop(0, "#1d4a1f"); grd.addColorStop(.5, "#2f6a2c"); grd.addColorStop(1, "#1b431d");
    g.fillStyle = grd; g.beginPath(); g.moveTo(w / 2, h * .02);
    g.bezierCurveTo(w * 1.02, h * .2, w * .98, h * .75, w / 2, h * .98); g.bezierCurveTo(w * .02, h * .75, -w * .02, h * .2, w / 2, h * .02); g.fill();
    g.strokeStyle = "rgba(170,200,120,.6)"; g.lineWidth = 4; g.beginPath(); g.moveTo(w / 2, h * .03); g.lineTo(w / 2, h * .97); g.stroke();
    g.lineWidth = 1.5; g.strokeStyle = "rgba(150,190,110,.35)";
    for (let i = 1; i < 14; i++) { const y = h * (.06 + i * .065); for (const s of [-1, 1]) { g.beginPath(); g.moveTo(w / 2, y); g.quadraticCurveTo(w / 2 + s * w * .25, y - h * .02, w / 2 + s * w * .45, y - h * .06); g.stroke(); } }
    g.globalCompositeOperation = "destination-out";
    for (let i = 2; i < 12; i++) for (const s of [-1, 1]) { if (i % 2) continue; const y = h * (.1 + i * .07); g.beginPath(); g.moveTo(w / 2 + s * w * .3, y); g.lineTo(w / 2 + s * w * .6, y - h * .03); g.lineTo(w / 2 + s * w * .6, y + h * .01); g.closePath(); g.fill(); }
  });
}

export { THREE };
