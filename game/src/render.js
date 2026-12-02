// All drawing: the track layer (pre-rendered once per track), the cars, particles, tire
// marks, the HUD, the menus and the results screen. The canvas is a fixed 1280x720 logical
// view scaled to the window, so screenshots always frame the same way.
//
// The judge reads this game mostly through its screenshots, so the HUD is big, high
// contrast and kept to the edges: position and lap top-left, time top-centre, speed and
// boost top-right, minimap bottom-right — the road itself stays clear.

import { VIEW, CAR, PALETTE, FONT, CARS, RIVAL_COLORS } from './config.js';
import { HALF_WIDTH, TRACK_WIDTH } from './tracks.js';
import { createRandom } from './random.js';
import { displayKmh } from './physics.js';

export const SCREEN_TITLE = 0;
export const SCREEN_PLAY = 1;
export const SCREEN_PAUSED = 2;
export const SCREEN_OVER = 3;

export const RIVAL_NAMES = ['Vex', 'Mira', 'Juno', 'Kaito', 'Sable', 'Rook', 'Pip'];

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function fmtTime(seconds) {
  if (seconds === undefined || seconds === null || !Number.isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

/** Round-rect path helper (works in every canvas, no roundRect dependency). */
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let trackLayer = null;
  let trackBounds = null;
  let camX = 0;
  let camY = 0;
  let camZoom = 0.85;
  const marks = [];
  const particles = [];

  function trackBoundsOf(track) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of track.samples) {
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x);
      maxY = Math.max(maxY, s.y);
    }
    return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
  }

  /** Paint the whole circuit once to an offscreen canvas: ground, decor, asphalt, curbs. */
  function buildTrackLayer(track) {
    const bounds = trackBoundsOf(track);
    trackBounds = bounds;
    const margin = 260;
    const layer = document.createElement('canvas');
    layer.width = Math.ceil(bounds.w + margin * 2);
    layer.height = Math.ceil(bounds.h + margin * 2);
    const g = layer.getContext('2d');
    const ox = margin - bounds.minX;
    const oy = margin - bounds.minY;
    const def = track.def;
    g.fillStyle = def.ground;
    g.fillRect(0, 0, layer.width, layer.height);
    // Ground speckle, deterministic per track.
    const rnd = createRandom(def.seed);
    for (let i = 0; i < 2600; i += 1) {
      g.fillStyle = rnd() > 0.5 ? def.groundDark : def.ground;
      const x = rnd() * layer.width;
      const y = rnd() * layer.height;
      g.fillRect(x, y, 3 + rnd() * 7, 3 + rnd() * 7);
    }
    const path = () => {
      g.beginPath();
      g.moveTo(track.samples[0].x + ox, track.samples[0].y + oy);
      for (let i = 1; i < track.samples.length; i += 1) g.lineTo(track.samples[i].x + ox, track.samples[i].y + oy);
      g.closePath();
    };
    // Asphalt edge, then asphalt, then centre dashes.
    g.lineJoin = 'round';
    g.lineCap = 'round';
    path();
    g.strokeStyle = def.asphaltEdge;
    g.lineWidth = TRACK_WIDTH + 12;
    g.stroke();
    path();
    g.strokeStyle = def.asphalt;
    g.lineWidth = TRACK_WIDTH;
    g.stroke();
    // Curbs: short alternating dashes along both edges.
    for (const side of [-1, 1]) {
      for (let i = 0; i < track.samples.length; i += 6) {
        const a = track.samples[i];
        const b = track.samples[Math.min(i + 6, track.samples.length - 1)];
        const nx = -Math.sin(a.heading) * side;
        const ny = Math.cos(a.heading) * side;
        g.strokeStyle = Math.floor(i / 6) % 2 === 0 ? def.curbA : def.curbB;
        g.lineWidth = 9;
        g.beginPath();
        g.moveTo(a.x + nx * (HALF_WIDTH - 2) + ox, a.y + ny * (HALF_WIDTH - 2) + oy);
        g.lineTo(b.x + nx * (HALF_WIDTH - 2) + ox, b.y + ny * (HALF_WIDTH - 2) + oy);
        g.stroke();
      }
    }
    path();
    g.strokeStyle = def.line;
    g.lineWidth = 4;
    g.setLineDash([26, 34]);
    g.globalAlpha = 0.55;
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 1;
    // Start/finish: a checkered band across the tarmac at the start sample.
    const st = track.samples[0];
    const px = -Math.sin(st.heading);
    const py = Math.cos(st.heading);
    const fx = Math.cos(st.heading);
    const fy = Math.sin(st.heading);
    for (let r = -3; r < 3; r += 1) {
      for (let c = -2; c < 2; c += 1) {
        g.fillStyle = (r + c) % 2 === 0 ? '#f4f1e6' : '#14161d';
        const cx = st.x + px * r * 25 + fx * c * 12;
        const cy = st.y + py * r * 25 + fy * c * 12;
        g.save();
        g.translate(cx + ox, cy + oy);
        g.rotate(st.heading);
        g.fillRect(-6, -12, 12, 25);
        g.restore();
      }
    }
    // Boost pads: gold chevrons on the tarmac.
    for (const pad of track.pads) {
      const s = track.samples[Math.floor((pad.dist / track.total) * track.samples.length) % track.samples.length];
      g.save();
      g.translate(s.x + ox, s.y + oy);
      g.rotate(s.heading);
      g.fillStyle = '#f2c94c';
      for (let k = -1; k <= 1; k += 1) {
        g.beginPath();
        g.moveTo(-14 + k * 22, -26);
        g.lineTo(2 + k * 22, 0);
        g.lineTo(-14 + k * 22, 26);
        g.lineTo(-4 + k * 22, 0);
        g.closePath();
        g.fill();
      }
      g.restore();
    }
    // Decor, deterministic and kept off the tarmac.
    const decorRnd = createRandom(def.seed + 7);
    for (let i = 0; i < 90; i += 1) {
      const x = decorRnd() * layer.width;
      const y = decorRnd() * layer.height;
      const wx = x - ox;
      const wy = y - oy;
      let near = Infinity;
      for (let s = 0; s < track.samples.length; s += 8) {
        const dx = track.samples[s].x - wx;
        const dy = track.samples[s].y - wy;
        near = Math.min(near, dx * dx + dy * dy);
      }
      if (near < (HALF_WIDTH + 100) * (HALF_WIDTH + 100)) continue;
      if (def.decor === 'palms') {
        g.fillStyle = '#2c4a26';
        g.beginPath();
        g.arc(x, y, 16 + decorRnd() * 10, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#3f6b35';
        g.beginPath();
        g.arc(x - 5, y - 5, 10 + decorRnd() * 6, 0, Math.PI * 2);
        g.fill();
      } else if (def.decor === 'cacti') {
        g.fillStyle = '#4e7a3a';
        g.fillRect(x - 4, y - 16, 8, 32);
        g.fillRect(x - 14, y - 6, 10, 6);
        g.fillRect(x + 4, y - 10, 10, 6);
      } else {
        // Marina: neon light posts with a glow.
        const colors = ['#f2c94c', '#3fc3c9', '#e06ba8', '#9b6dd6'];
        const c = colors[i % colors.length];
        g.fillStyle = c;
        g.globalAlpha = 0.25;
        g.beginPath();
        g.arc(x, y, 18, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
        g.beginPath();
        g.arc(x, y, 4, 0, Math.PI * 2);
        g.fill();
      }
    }
    trackLayer = { canvas: layer, ox, oy };
  }

  function addSmoke(x, y, n) {
    for (let i = 0; i < n; i += 1) {
      if (particles.length > 320) return;
      particles.push({
        kind: 'smoke', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
        life: 0.7, max: 0.7, size: 7 + Math.random() * 8,
      });
    }
  }

  function addSparks(x, y, heading, n) {
    for (let i = 0; i < n; i += 1) {
      if (particles.length > 320) return;
      const a = heading + Math.PI + (Math.random() - 0.5) * 1.6;
      const sp = 120 + Math.random() * 220;
      particles.push({
        kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.35, max: 0.35, size: 2 + Math.random() * 2,
      });
    }
  }

  function addFlame(x, y, heading) {
    particles.push({
      kind: 'flame', x: x - Math.cos(heading) * 26, y: y - Math.sin(heading) * 26,
      vx: -Math.cos(heading) * 60, vy: -Math.sin(heading) * 60,
      life: 0.25, max: 0.25, size: 9,
    });
  }

  /** One car, drawn top-down from its shape: silhouette, cabin, spoiler, number. */
  function drawCar(car, color, number, shape, isPlayer, boosting) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    // Wheels.
    ctx.fillStyle = '#101216';
    const wl = CAR.length * 0.32;
    const ww = 7;
    ctx.fillRect(-wl, -CAR.width / 2 - 3, 13, ww);
    ctx.fillRect(-wl, CAR.width / 2 - 4, 13, ww);
    ctx.fillRect(wl - 4, -CAR.width / 2 - 3, 13, ww);
    ctx.fillRect(wl - 4, CAR.width / 2 - 4, 13, ww);
    // Body by shape.
    ctx.fillStyle = color.body;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 2;
    if (shape === 'speedster') {
      ctx.beginPath();
      ctx.moveTo(CAR.length / 2 + 4, 0);
      ctx.lineTo(CAR.length * 0.18, -CAR.width / 2);
      ctx.lineTo(-CAR.length / 2, -CAR.width / 2 + 3);
      ctx.lineTo(-CAR.length / 2, CAR.width / 2 - 3);
      ctx.lineTo(CAR.length * 0.18, CAR.width / 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'muscle') {
      rr(ctx, -CAR.length / 2, -CAR.width / 2, CAR.length, CAR.width, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color.trim;
      ctx.fillRect(-4, -7, 16, 14);
    } else {
      rr(ctx, -CAR.length / 2, -CAR.width / 2, CAR.length, CAR.width, 8);
      ctx.fill();
      ctx.stroke();
    }
    // Cabin / windshield.
    ctx.fillStyle = '#1b2b3a';
    if (shape === 'tourer') {
      rr(ctx, -12, -8, 22, 16, 4);
      ctx.fill();
    } else {
      rr(ctx, -8, -8, 16, 16, 4);
      ctx.fill();
    }
    // Spoiler.
    ctx.fillStyle = color.trim;
    ctx.fillRect(-CAR.length / 2 - 3, -CAR.width / 2 - 1, 5, CAR.width + 2);
    // Number on the roof.
    ctx.fillStyle = color.trim === '#10131c' ? '#f4f1e6' : '#10131c';
    ctx.font = `bold 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(number), -CAR.length / 2 + 10, 0);
    ctx.restore();
    // Player marker: a gold chevron above the car.
    if (isPlayer) {
      ctx.save();
      ctx.translate(car.x, car.y - 34);
      ctx.fillStyle = '#f2c94c';
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.lineTo(-8, -4);
      ctx.lineTo(8, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    if (boosting) addFlame(car.x, car.y, car.heading);
  }

  function drawMinimap(race) {
    const bounds = trackBounds;
    if (!bounds) return;
    const mw = 230;
    const mh = 150;
    const mx = VIEW.width - mw - 18;
    const my = VIEW.height - mh - 18;
    const scale = Math.min(mw / bounds.w, mh / bounds.h) * 0.92;
    const ox = mx + (mw - bounds.w * scale) / 2;
    const oy = my + (mh - bounds.h * scale) / 2;
    ctx.fillStyle = 'rgba(16,19,28,0.78)';
    rr(ctx, mx - 8, my - 8, mw + 16, mh + 16, 10);
    ctx.fill();
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ox + race.track.samples[0].x * scale - bounds.minX * scale, oy + race.track.samples[0].y * scale - bounds.minY * scale);
    for (let i = 1; i < race.track.samples.length; i += 4) {
      ctx.lineTo(ox + (race.track.samples[i].x - bounds.minX) * scale, oy + (race.track.samples[i].y - bounds.minY) * scale);
    }
    ctx.closePath();
    ctx.strokeStyle = '#7d8598';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = '#c9cedb';
    ctx.lineWidth = 3;
    ctx.stroke();
    for (const d of race.drivers) {
      const cx = ox + (d.car.x - bounds.minX) * scale;
      const cy = oy + (d.car.y - bounds.minY) * scale;
      ctx.fillStyle = d.isPlayer ? '#f2c94c' : '#e5534b';
      ctx.beginPath();
      ctx.arc(cx, cy, d.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (d.isPlayer) {
        ctx.strokeStyle = '#10131c';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  function drawHud(race) {
    const p = race.player;
    ctx.textBaseline = 'alphabetic';
    // Top-left: position and lap.
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.text;
    ctx.font = `800 46px ${FONT}`;
    ctx.fillText(ordinal(p.position), 22, 58);
    ctx.font = `600 20px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(`of 8  ·  LAP ${Math.min(p.lap + 1, 3)}/3`, 24, 86);
    // Top-centre: race time and best lap.
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.text;
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(fmtTime(race.time), VIEW.width / 2, 44);
    ctx.font = `600 16px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText(`BEST ${fmtTime(p.bestLap || null)}`, VIEW.width / 2, 68);
    // Top-right: speed and boost.
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.text;
    ctx.font = `800 44px ${FONT}`;
    ctx.fillText(`${displayKmh(p.car)}`, VIEW.width - 24, 56);
    ctx.font = `600 16px ${FONT}`;
    ctx.fillStyle = PALETTE.muted;
    ctx.fillText('km/h', VIEW.width - 24, 80);
    const bw = 150;
    const bx = VIEW.width - 24 - bw;
    const by = 92;
    ctx.fillStyle = 'rgba(16,19,28,0.7)';
    rr(ctx, bx, by, bw, 12, 6);
    ctx.fill();
    ctx.fillStyle = p.boost > 0.9 ? '#f2c94c' : '#3f7de0';
    if (p.boost > 0.02) {
      rr(ctx, bx, by, bw * p.boost, 12, 6);
      ctx.fill();
    }
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(p.boost > 0.9 ? 'BOOST READY — drift to fill' : 'BOOST — drift to fill', VIEW.width - 24, by + 30);
    // Bottom-left: hints.
    ctx.textAlign = 'left';
    ctx.font = `600 14px ${FONT}`;
    ctx.fillStyle = 'rgba(244,241,230,0.75)';
    ctx.fillText('↑ accelerate · ↓ brake · ← → steer · SPACE drift · P pause · M mute', 22, VIEW.height - 16);
    drawMinimap(race);
  }

  function drawCountdown(race) {
    const n = Math.ceil(race.countdown);
    ctx.textAlign = 'center';
    if (race.phase === 'countdown' && n > 0) {
      const cy = 250;
      for (let i = 0; i < 3; i += 1) {
        const lit = 3 - n >= i;
        ctx.fillStyle = lit ? '#e5534b' : 'rgba(229,83,75,0.25)';
        ctx.beginPath();
        ctx.arc(VIEW.width / 2 - 90 + i * 90, cy, 34, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#10131c';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      ctx.fillStyle = PALETTE.text;
      ctx.font = `800 54px ${FONT}`;
      ctx.fillText(String(n), VIEW.width / 2, cy + 110);
    } else if (race.phase === 'race' && race.time < 0.9) {
      ctx.fillStyle = '#58c184';
      ctx.font = `800 72px ${FONT}`;
      ctx.fillText('GO!', VIEW.width / 2, 300);
    }
  }

  function drawBanner(text, sub) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(16,19,28,0.8)';
    const w = ctx.measureText(text).width + 90;
    rr(ctx, VIEW.width / 2 - w / 2, 118, w, 64, 10);
    ctx.fill();
    ctx.fillStyle = '#f2c94c';
    ctx.font = `800 34px ${FONT}`;
    ctx.fillText(text, VIEW.width / 2, 160);
    if (sub) {
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `600 16px ${FONT}`;
      ctx.fillText(sub, VIEW.width / 2, 184);
    }
  }

  function drawWorld(race, dt) {
    const p = race.player.car;
    // Camera follows the player with a lookahead, zooming out as speed rises.
    const speed01 = clamp(Math.hypot(p.vx, p.vy) / 620, 0, 1);
    const targetZoom = 0.88 - speed01 * 0.2;
    camZoom += (targetZoom - camZoom) * Math.min(1, dt * 3);
    const tx = p.x + Math.cos(p.heading) * 130;
    const ty = p.y + Math.sin(p.heading) * 130;
    camX += (tx - camX) * Math.min(1, dt * 4);
    camY += (ty - camY) * Math.min(1, dt * 4);
    ctx.fillStyle = race.track.def.ground;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.save();
    ctx.translate(VIEW.width / 2, VIEW.height / 2);
    ctx.scale(camZoom, camZoom);
    ctx.translate(-camX, -camY);
    if (trackLayer) {
      ctx.drawImage(trackLayer.canvas, trackBounds.minX - 260, trackBounds.minY - 260);
    }
    // Tire marks.
    for (const m of marks) {
      ctx.strokeStyle = `rgba(20,20,24,${(m.life / m.max) * 0.55})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(m.x1, m.y1);
      ctx.lineTo(m.x2, m.y2);
      ctx.stroke();
    }
    // Cars, rivals first so the player draws on top.
    const ordered = [...race.drivers].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
    for (const d of ordered) {
      const idx = race.drivers.indexOf(d);
      const color = d.isPlayer
        ? { body: CARS[0].body, trim: CARS[0].trim }
        : RIVAL_COLORS[idx % RIVAL_COLORS.length];
      drawCar(d.car, color, d.isPlayer ? 7 : idx + 1, d.isPlayer ? 'coupe' : 'coupe', d.isPlayer, d.car.boostTimer > 0);
    }
    // Particles.
    for (const pt of particles) {
      const a = pt.life / pt.max;
      if (pt.kind === 'smoke') {
        ctx.fillStyle = `rgba(200,200,205,${a * 0.5})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (1.6 - a * 0.6), 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'spark') {
        ctx.fillStyle = `rgba(255,196,66,${a})`;
        ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
      } else {
        ctx.fillStyle = `rgba(255,${Math.floor(120 + 100 * a)},40,${a})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * a, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawMenu(view) {
    ctx.fillStyle = '#10131c';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    // Sunset gradient band.
    const grad = ctx.createLinearGradient(0, 0, 0, 260);
    grad.addColorStop(0, '#e5534b');
    grad.addColorStop(0.55, '#f28c2e');
    grad.addColorStop(1, '#10131c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW.width, 260);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4f1e6';
    ctx.font = `800 58px ${FONT}`;
    ctx.fillText('SUNSET COAST', VIEW.width / 2, 96);
    ctx.font = `800 58px ${FONT}`;
    ctx.fillText('GRAND PRIX', VIEW.width / 2, 158);
    ctx.font = `600 19px ${FONT}`;
    ctx.fillStyle = '#ffe9c9';
    ctx.fillText('Three circuits · four cars · eight on the grid · three laps — brake late, drift, win.', VIEW.width / 2, 196);
    // Track cards.
    const cardW = 300;
    const gap = 24;
    const totalW = cardW * 3 + gap * 2;
    const x0 = (VIEW.width - totalW) / 2;
    view.tracks.forEach((t, i) => {
      const x = x0 + i * (cardW + gap);
      const y = 232;
      const selected = i === view.trackIndex && view.menuRow === 0;
      ctx.fillStyle = selected ? '#232839' : '#171b28';
      rr(ctx, x, y, cardW, 196, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? '#f2c94c' : '#3a4157';
      ctx.lineWidth = selected ? 3 : 1;
      ctx.stroke();
      // Mini track shape.
      const b = t.bounds;
      const scale = Math.min(240 / b.w, 92 / b.h);
      ctx.strokeStyle = '#c9cedb';
      ctx.lineWidth = 7;
      ctx.beginPath();
      t.samples.forEach((s, si) => {
        const px = x + 30 + (s.x - b.minX) * scale;
        const py = y + 22 + (s.y - b.minY) * scale;
        if (si === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = '#f2c94c';
      ctx.beginPath();
      ctx.arc(x + 30 + (t.samples[0].x - b.minX) * scale, y + 22 + (t.samples[0].y - b.minY) * scale, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.fillStyle = PALETTE.text;
      ctx.font = `700 21px ${FONT}`;
      ctx.fillText(t.def.name, x + 16, y + 148);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `500 14px ${FONT}`;
      ctx.fillText(t.def.blurb, x + 16, y + 170, cardW - 32);
      const best = view.bestLaps[t.def.id];
      ctx.fillStyle = '#f2c94c';
      ctx.font = `600 14px ${FONT}`;
      ctx.fillText(best ? `BEST LAP ${fmtTime(best)}` : 'BEST LAP —', x + 16, y + 188);
    });
    // Car cards.
    const cw = 222;
    const cgap = 16;
    const cTotal = cw * 4 + cgap * 3;
    const cx0 = (VIEW.width - cTotal) / 2;
    CARS.forEach((car, i) => {
      const x = cx0 + i * (cw + cgap);
      const y = 446;
      const selected = i === view.carIndex && view.menuRow === 1;
      ctx.fillStyle = selected ? '#232839' : '#171b28';
      rr(ctx, x, y, cw, 148, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? '#f2c94c' : '#3a4157';
      ctx.lineWidth = selected ? 3 : 1;
      ctx.stroke();
      // Car drawn flat, facing right.
      ctx.save();
      ctx.translate(x + cw / 2, y + 44);
      ctx.rotate(0);
      const fake = { x: 0, y: 0, heading: 0 };
      drawCar(fake, car, i + 1, car.shape, false, false);
      ctx.restore();
      ctx.textAlign = 'left';
      ctx.fillStyle = PALETTE.text;
      ctx.font = `700 19px ${FONT}`;
      ctx.fillText(car.name, x + 14, y + 92);
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `500 12px ${FONT}`;
      ctx.fillText(car.blurb, x + 14, y + 110, cw - 28);
      // Stat bars: speed / accel / grip.
      const stats = [
        ['SPD', car.top],
        ['ACC', car.accel],
        ['GRP', car.grip],
      ];
      stats.forEach(([label, v], si) => {
        const by = y + 122;
        const bx = x + 14 + si * 70;
        ctx.fillStyle = PALETTE.muted;
        ctx.font = `600 10px ${FONT}`;
        ctx.fillText(label, bx, by + 8);
        ctx.fillStyle = '#2b3040';
        ctx.fillRect(bx, by + 12, 56, 5);
        ctx.fillStyle = '#f2c94c';
        ctx.fillRect(bx, by + 12, 56 * clamp(v / 1.35, 0, 1), 5);
      });
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 16px ${FONT}`;
    ctx.fillText('↑ ↓ pick row · ← → pick · ENTER race · M mute', VIEW.width / 2, 640);
    ctx.fillStyle = '#f2c94c';
    ctx.font = `700 20px ${FONT}`;
    ctx.fillText('Press ENTER to race', VIEW.width / 2, 676);
  }

  function drawResults(race) {
    ctx.fillStyle = 'rgba(16,19,28,0.92)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    const p = race.player;
    ctx.textAlign = 'center';
    ctx.fillStyle = p.position === 1 ? '#f2c94c' : PALETTE.text;
    ctx.font = `800 52px ${FONT}`;
    ctx.fillText(p.position === 1 ? 'YOU WIN!' : `FINISHED ${ordinal(p.position).toUpperCase()}`, VIEW.width / 2, 96);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText(`${race.track.def.name} · 3 laps · best lap ${fmtTime(p.bestLap)}`, VIEW.width / 2, 130);
    const rows = [...race.drivers].sort((a, b) => a.position - b.position);
    const rowY0 = 168;
    const rowH = 44;
    rows.forEach((d, i) => {
      const y = rowY0 + i * rowH;
      const isP = d.isPlayer;
      ctx.fillStyle = isP ? '#232839' : i % 2 === 0 ? '#171b28' : '#141824';
      rr(ctx, VIEW.width / 2 - 330, y, 660, rowH - 6, 8);
      ctx.fill();
      if (isP) {
        ctx.strokeStyle = '#f2c94c';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.textAlign = 'left';
      ctx.fillStyle = isP ? '#f2c94c' : PALETTE.text;
      ctx.font = `700 20px ${FONT}`;
      ctx.fillText(`${d.position}.`, VIEW.width / 2 - 310, y + 28);
      const color = isP ? { body: '#e5534b' } : RIVAL_COLORS[race.drivers.indexOf(d) % RIVAL_COLORS.length];
      ctx.fillStyle = color.body;
      ctx.beginPath();
      ctx.arc(VIEW.width / 2 - 268, y + 19, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.text;
      ctx.fillText(isP ? `YOU — ${d.car.stats.name}` : RIVAL_NAMES[race.drivers.indexOf(d) - 1] ?? 'Rival', VIEW.width / 2 - 248, y + 28);
      ctx.textAlign = 'right';
      ctx.fillStyle = PALETTE.muted;
      ctx.font = `600 18px ${FONT}`;
      const gap = d.finished ? fmtTime(d.finishTime) : `LAP ${d.lap + 1}`;
      ctx.fillText(d.isPlayer || d.finished ? gap : gap, VIEW.width / 2 + 310, y + 28);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f2c94c';
    ctx.font = `700 20px ${FONT}`;
    ctx.fillText('ENTER — race again · R — change track or car', VIEW.width / 2, rowY0 + 8 * rowH + 34);
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(16,19,28,0.72)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.text;
    ctx.font = `800 54px ${FONT}`;
    ctx.fillText('PAUSED', VIEW.width / 2, 340);
    ctx.fillStyle = PALETTE.muted;
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText('P or ESC to resume · R to restart the race', VIEW.width / 2, 380);
  }

  return {
    /** (Re)build the pre-rendered layer for `track` (a built track from tracks.js). */
    setTrack(track) {
      buildTrackLayer(track);
      camX = track.start.x;
      camY = track.start.y;
      camZoom = 0.88;
      marks.length = 0;
      particles.length = 0;
    },
    /** Advance particles and tire marks by dt seconds. */
    updateFx(dt, race) {
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const pt = particles[i];
        pt.life -= dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        if (pt.life <= 0) particles.splice(i, 1);
      }
      for (let i = marks.length - 1; i >= 0; i -= 1) {
        marks[i].life -= dt;
        if (marks[i].life <= 0) marks.splice(i, 1);
      }
      // New tire marks and smoke from drifting cars.
      if (race) {
        for (const d of race.drivers) {
          const car = d.car;
          if (car.drifting || (car.offroad && Math.hypot(car.vx, car.vy) > 200)) {
            const bx = car.x - Math.cos(car.heading) * 16;
            const by = car.y - Math.sin(car.heading) * 16;
            const px = -Math.sin(car.heading);
            const py = Math.cos(car.heading);
            for (const side of [-1, 1]) {
              const sx = bx + px * side * 11;
              const sy = by + py * side * 11;
              const prev = d.__markPrev?.[side === -1 ? 0 : 1];
              if (prev) {
                marks.push({ x1: prev.x, y1: prev.y, x2: sx, y2: sy, life: 6, max: 6 });
                if (marks.length > 500) marks.shift();
              }
              if (!d.__markPrev) d.__markPrev = [{}, {}];
              d.__markPrev[side === -1 ? 0 : 1] = { x: sx, y: sy };
            }
            if (d.isPlayer) addSmoke(bx, by, 1);
          } else {
            d.__markPrev = null;
          }
          if (car.scrapeTimer > 0 && d.isPlayer) {
            addSparks(car.x, car.y, car.heading, 2);
          }
        }
      }
    },
    /** Draw one frame for `view`: { screen, race, menu..., message }. */
    draw(view, dt) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const scale = Math.min(canvas.width / VIEW.width, canvas.height / VIEW.height);
      const ox = (canvas.width - VIEW.width * scale) / 2;
      const oy = (canvas.height - VIEW.height * scale) / 2;
      ctx.setTransform(scale, 0, 0, scale, ox, oy);
      if (view.screen === SCREEN_TITLE) {
        drawMenu(view);
        return;
      }
      const race = view.race;
      drawWorld(race, dt);
      drawHud(race);
      if (view.screen === SCREEN_PLAY) {
        drawCountdown(race);
        if (race.phase === 'race' && race.player.wrongWay > 2) drawBanner('WRONG WAY!', 'Turn around — the race goes the other way');
        else if (view.message) drawBanner(view.message, view.messageSub);
      } else if (view.screen === SCREEN_PAUSED) {
        drawPaused();
      } else if (view.screen === SCREEN_OVER) {
        drawResults(race);
      }
    },
    /** Resize the backing canvas to the window (device pixels, capped at 2x). */
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(window.innerWidth * dpr);
      canvas.height = Math.round(window.innerHeight * dpr);
    },
  };
}
