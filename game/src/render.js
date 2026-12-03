// Drawing only: the race state and the current screen in, pixels out. The 1280x720 playfield
// is scaled to fit the window and centred. The circuit itself is painted once, at boot, onto
// an offscreen canvas (grass, asphalt, kerbs, the chequered start line and the scenery), so a
// frame only draws that layer, the skid marks, the cars, the particles and the HUD. Text that
// holds a number is rebuilt only when the number changes, so a frame allocates nothing.

import { CARS, FIELD, FONT, PALETTE, RACE_LAPS, TRACKS } from './config.js';
import { CAR_HALF_LENGTH, CAR_HALF_WIDTH } from './car.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_RACE = 'race';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_RESULTS = 'results';

const PANEL = { width: 640, line: 34 };
const MINIMAP = { width: 216, height: 126, x: 1280 - 216 - 20, y: 720 - 126 - 20 };

function cachedLabel(prefix) {
  let value = null;
  let text = '';
  return function label(next) {
    if (next !== value) {
      value = next;
      text = prefix + next;
    }
    return text;
  };
}

function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--.--';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${minutes}:${rest.toFixed(2).padStart(5, '0')}`;
}

/** km/h shown for a speed in pixels per second. */
export function speedKmh(speed) {
  return Math.round(Math.abs(speed) * 0.38);
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const lapLabel = cachedLabel('LAP ');
  const timeLabel = cachedLabel('');
  const speedLabel = cachedLabel('');
  const bestLabel = cachedLabel('BEST LAP ');
  const particles = [];
  let staticLayer = null;
  let staticTrackId = null;

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align, weight) {
    const key = `${size}|${weight || ''}`;
    if (!fonts.has(key)) fonts.set(key, `${weight ? `${weight} ` : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function roundRect(x, y, w, h, r) {
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + w, y, x + w, y + h, r);
    context.arcTo(x + w, y + h, x, y + h, r);
    context.arcTo(x, y + h, x, y, r);
    context.arcTo(x, y, x + w, y, r);
    context.closePath();
  }

  /** Paint the circuit once: grass, asphalt, edges, kerbs, start line and scenery. */
  function paintStaticLayer(track, seed) {
    const layer = document.createElement('canvas');
    layer.width = FIELD.width;
    layer.height = FIELD.height;
    const c = layer.getContext('2d');
    c.fillStyle = PALETTE.grass;
    c.fillRect(0, 0, FIELD.width, FIELD.height);
    // Mown patches and dirt, seeded so the same track always looks the same.
    let s = seed;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 260; i += 1) {
      c.fillStyle = rnd() > 0.5 ? PALETTE.grassLight : PALETTE.grassDark;
      c.globalAlpha = 0.25 + rnd() * 0.3;
      const r = 12 + rnd() * 46;
      c.beginPath();
      c.arc(rnd() * FIELD.width, rnd() * FIELD.height, r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    const pts = track.points;
    // Runoff dirt ring, then the asphalt, then the edge lines.
    const path = () => {
      c.beginPath();
      c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i += 1) c.lineTo(pts[i][0], pts[i][1]);
      c.closePath();
    };
    c.lineJoin = 'round';
    c.lineCap = 'round';
    path();
    c.strokeStyle = PALETTE.dirt;
    c.lineWidth = track.halfWidth * 2 + 26;
    c.stroke();
    path();
    c.strokeStyle = PALETTE.asphalt;
    c.lineWidth = track.halfWidth * 2;
    c.stroke();
    // Kerbs on the sharp bends: short red/white dashes hugging the outside edge.
    for (let i = 0; i < pts.length; i += 1) {
      if (track.bend[i] < 0.0022) continue;
      const tan = track.tangents[i];
      const nx = -tan[1];
      const ny = tan[0];
      const side = track.bend[i] > 0 ? 1 : -1;
      c.fillStyle = (Math.floor(i / 3) % 2 === 0) ? PALETTE.kerbRed : PALETTE.kerbWhite;
      c.fillRect(pts[i][0] + nx * side * (track.halfWidth + 2) - 5, pts[i][1] + ny * side * (track.halfWidth + 2) - 5, 10, 10);
    }
    path();
    c.strokeStyle = PALETTE.edge;
    c.lineWidth = 3;
    c.stroke();
    // Dashed centre line.
    c.setLineDash([26, 30]);
    path();
    c.strokeStyle = PALETTE.centre;
    c.lineWidth = 3;
    c.globalAlpha = 0.75;
    c.stroke();
    c.setLineDash([]);
    c.globalAlpha = 1;
    // Chequered start/finish line across the road at progress 0.
    const start = track.pointAt(0);
    const nx = -start.ty;
    const ny = start.tx;
    const square = 9;
    for (let row = -1; row <= 1; row += 1) {
      for (let col = 0; col < 12; col += 1) {
        const along = -track.halfWidth + col * (track.halfWidth * 2 / 12);
        const across = row * square;
        c.fillStyle = (row + col) % 2 === 0 ? PALETTE.startWhite : PALETTE.startDark;
        c.fillRect(start.x + start.tx * across + nx * along - square / 2, start.y + start.ty * across + ny * along - square / 2, square, square);
      }
    }
    // Scenery: trees and tyre stacks, kept clear of the road.
    for (let i = 0; i < 46; i += 1) {
      const x = 30 + rnd() * (FIELD.width - 60);
      const y = 30 + rnd() * (FIELD.height - 60);
      if (track.locate(x, y).distance < track.halfWidth + 44) continue;
      if (rnd() > 0.45) {
        c.fillStyle = '#1d4d24';
        c.beginPath();
        c.arc(x, y, 13 + rnd() * 7, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#2f7a37';
        c.beginPath();
        c.arc(x - 3, y - 3, 9 + rnd() * 5, 0, Math.PI * 2);
        c.fill();
      } else {
        c.fillStyle = '#22252c';
        for (let t = 0; t < 3; t += 1) {
          c.beginPath();
          c.arc(x + (t - 1) * 4, y + t * 3, 7, 0, Math.PI * 2);
          c.fill();
        }
      }
    }
    return layer;
  }

  function drawSkids(cars) {
    context.lineCap = 'round';
    for (const entry of cars) {
      context.strokeStyle = 'rgba(12, 12, 14, 0.55)';
      for (const skid of entry.skids) {
        context.globalAlpha = Math.max(0, skid.life) * 0.5;
        context.lineWidth = 4;
        context.beginPath();
        context.moveTo(skid.x1, skid.y1);
        context.lineTo(skid.x2, skid.y2);
        context.stroke();
      }
    }
    context.globalAlpha = 1;
  }

  function drawCar(entry) {
    const c = entry.car;
    context.save();
    context.translate(c.x, c.y);
    context.rotate(c.angle);
    // Speed streaks behind a fast car: speed you can see in the frame.
    if (Math.abs(c.speed) > 380) {
      context.strokeStyle = 'rgba(255,255,255,0.35)';
      context.lineWidth = 2;
      for (let i = 0; i < 3; i += 1) {
        const yy = -10 + i * 10;
        context.beginPath();
        context.moveTo(-CAR_HALF_LENGTH - 6, yy);
        context.lineTo(-CAR_HALF_LENGTH - 6 - Math.abs(c.speed) * 0.05, yy);
        context.stroke();
      }
    }
    // Wheels.
    context.fillStyle = '#101216';
    const wheelW = 10;
    const wheelH = 5;
    for (const [wx, wy] of [[-11, -CAR_HALF_WIDTH - 2], [11, -CAR_HALF_WIDTH - 2], [-11, CAR_HALF_WIDTH - 3], [11, CAR_HALF_WIDTH - 3]]) {
      context.fillRect(wx - wheelW / 2, wy - wheelH / 2, wheelW, wheelH);
    }
    // Body: nose, cockpit, spoiler — a silhouette you can tell apart at a glance.
    context.fillStyle = entry.dark;
    roundRect(-CAR_HALF_LENGTH, -CAR_HALF_WIDTH, CAR_HALF_LENGTH * 2, CAR_HALF_WIDTH * 2, 6);
    context.fill();
    context.fillStyle = entry.color;
    roundRect(-CAR_HALF_LENGTH + 2, -CAR_HALF_WIDTH + 2, CAR_HALF_LENGTH * 2 - 4, CAR_HALF_WIDTH * 2 - 4, 5);
    context.fill();
    context.fillStyle = '#1b1e24';
    roundRect(-2, -6, 12, 12, 3);
    context.fill();
    context.fillStyle = entry.color;
    context.fillRect(CAR_HALF_LENGTH - 4, -CAR_HALF_WIDTH - 2, 4, CAR_HALF_WIDTH * 2 + 4);
    context.fillStyle = 'rgba(255,255,255,0.85)';
    context.fillRect(-CAR_HALF_LENGTH + 5, -2, 8, 4);
    if (entry.isPlayer) {
      context.strokeStyle = '#ffffff';
      context.lineWidth = 2;
      roundRect(-CAR_HALF_LENGTH - 2, -CAR_HALF_WIDTH - 2, CAR_HALF_LENGTH * 2 + 4, CAR_HALF_WIDTH * 2 + 4, 7);
      context.stroke();
    }
    context.restore();
    // Name tag above the car.
    context.textBaseline = 'alphabetic';
    text(entry.name, c.x, c.y - CAR_HALF_LENGTH - 6, 12, '#ffffff', 'center', '700');
  }

  function spawnDust(entry, dt) {
    const c = entry.car;
    if (c.offTrack && Math.abs(c.speed) > 90 && Math.random() < dt * 30) {
      particles.push({ x: c.x, y: c.y, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, life: 0.7, size: 5 + Math.random() * 6 });
    }
    if (c.scraping && Math.random() < dt * 40) {
      particles.push({ x: c.x, y: c.y, vx: (Math.random() - 0.5) * 120, vy: (Math.random() - 0.5) * 120, life: 0.35, size: 2, spark: true });
    }
  }

  function drawParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      context.globalAlpha = Math.min(1, p.life * 1.6) * (p.spark ? 1 : 0.5);
      context.fillStyle = p.spark ? '#ffd76a' : '#c9b18a';
      context.beginPath();
      context.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  function drawHud(state, screen) {
    const player = state.player;
    const race = state;
    context.textBaseline = 'top';
    // Top-left: lap counter and best lap.
    text(lapLabel(`${Math.min(player.lap, RACE_LAPS)}/${RACE_LAPS}`), 22, 16, 30, PALETTE.text, 'left', '800');
    text(bestLabel(formatTime(player.bestLap)), 22, 52, 16, PALETTE.muted, 'left');
    // Top-centre: position.
    text(ordinal(player.position), FIELD.width / 2 - 34, 12, 34, PALETTE.gold, 'right', '800');
    text(`/ ${state.cars.length}`, FIELD.width / 2 + 6, 22, 20, PALETTE.muted, 'left', '700');
    // Top-right: race clock.
    text(timeLabel(formatTime(race.time)), FIELD.width - 22, 16, 26, PALETTE.text, 'right', '700');
    text('RACE TIME', FIELD.width - 22, 48, 13, PALETTE.muted, 'right');
    // Bottom-left: speed readout.
    text(speedLabel(String(speedKmh(player.car.speed))), 22, FIELD.height - 84, 56, PALETTE.speed, 'left', '800');
    text('km/h', 118, FIELD.height - 48, 18, PALETTE.muted, 'left', '700');
    const ratio = Math.min(1, Math.abs(player.car.speed) / player.car.tuning.topSpeed);
    context.fillStyle = '#20242c';
    context.fillRect(22, FIELD.height - 26, 190, 8);
    context.fillStyle = ratio > 0.85 ? PALETTE.gold : PALETTE.speed;
    context.fillRect(22, FIELD.height - 26, 190 * ratio, 8);
    // Bottom-right: minimap with the field on it.
    drawMinimap(state);
    // Centre message (LAP 2, FINAL LAP, GO!, FINISH!).
    if (state.messageTimer > 0 && state.message) {
      context.globalAlpha = Math.min(1, state.messageTimer);
      text(state.message, FIELD.width / 2, 150, 44, PALETTE.gold, 'center', '800');
      context.globalAlpha = 1;
    }
    // Countdown lights.
    if (screen === SCREEN_COUNTDOWN) {
      const lit = 3 - Math.floor(state.countdown);
      for (let i = 0; i < 3; i += 1) {
        context.beginPath();
        context.arc(FIELD.width / 2 - 52 + i * 52, 250, 22, 0, Math.PI * 2);
        context.fillStyle = i < lit ? '#ff3b30' : '#3a2020';
        context.fill();
        context.strokeStyle = '#00000088';
        context.lineWidth = 3;
        context.stroke();
      }
      text('GET READY', FIELD.width / 2, 300, 26, PALETTE.text, 'center', '800');
    }
  }

  function drawMinimap(state) {
    const track = state.track;
    const x0 = MINIMAP.x;
    const y0 = MINIMAP.y;
    context.fillStyle = 'rgba(16, 19, 26, 0.82)';
    roundRect(x0 - 8, y0 - 8, MINIMAP.width + 16, MINIMAP.height + 16, 10);
    context.fill();
    // Fit the track's bounding box into the minimap.
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of track.points) {
      minX = Math.min(minX, p[0]);
      minY = Math.min(minY, p[1]);
      maxX = Math.max(maxX, p[0]);
      maxY = Math.max(maxY, p[1]);
    }
    const scale = Math.min(MINIMAP.width / (maxX - minX), MINIMAP.height / (maxY - minY));
    const ox = x0 + (MINIMAP.width - (maxX - minX) * scale) / 2;
    const oy = y0 + (MINIMAP.height - (maxY - minY) * scale) / 2;
    const mapX = (x) => ox + (x - minX) * scale;
    const mapY = (y) => oy + (y - minY) * scale;
    context.strokeStyle = PALETTE.edge;
    context.lineWidth = 3;
    context.lineJoin = 'round';
    context.beginPath();
    track.points.forEach((p, i) => {
      if (i === 0) context.moveTo(mapX(p[0]), mapY(p[1]));
      else context.lineTo(mapX(p[0]), mapY(p[1]));
    });
    context.closePath();
    context.stroke();
    for (const entry of state.cars) {
      context.fillStyle = entry.color;
      context.beginPath();
      context.arc(mapX(entry.car.x), mapY(entry.car.y), entry.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      context.fill();
      if (entry.isPlayer) {
        context.strokeStyle = '#ffffff';
        context.lineWidth = 1.5;
        context.stroke();
      }
    }
  }

  function drawPanel(title, lines, prompt, accent) {
    const height = 150 + lines.length * PANEL.line + 66;
    const x = (FIELD.width - PANEL.width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = 'rgba(10, 12, 16, 0.55)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.fillStyle = PALETTE.panel;
    roundRect(x, y, PANEL.width, height, 14);
    context.fill();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.stroke();
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 74, 46, accent || PALETTE.text, 'center', '800');
    for (let index = 0; index < lines.length; index += 1) {
      text(lines[index], FIELD.width / 2, y + 132 + index * PANEL.line, 20, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + height - 36, 22, PALETTE.gold, 'center', '700');
  }

  /**
   * Title-screen layout, in field coordinates: the track and car buttons and the start
   * button, so main.js can test clicks against the same rectangles drawn here.
   */
  function titleLayout() {
    const trackY = 330;
    const carY = 452;
    const buttons = {
      tracks: TRACKS.map((t, i) => ({ index: i, x: 290 + i * 350, y: trackY, w: 330, h: 52 })),
      cars: CARS.map((c, i) => ({ index: i, x: 215 + i * 290, y: carY, w: 270, h: 52 })),
      start: { x: FIELD.width / 2 - 130, y: 560, w: 260, h: 56 },
    };
    return buttons;
  }

  function drawTitle(best, selection) {
    const layout = titleLayout();
    // Dim the field behind the menu so the title and buttons read over the cars on the grid.
    context.fillStyle = 'rgba(10, 12, 16, 0.5)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    // A solid band behind the title: the grid sits right under it.
    context.fillStyle = PALETTE.panel;
    roundRect(FIELD.width / 2 - 340, 36, 680, 150, 14);
    context.fill();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.stroke();
    context.textBaseline = 'alphabetic';
    text('EMBERLOOP GP', FIELD.width / 2, 118, 64, PALETTE.gold, 'center', '800');
    text('A top-down circuit racer — four laps, five cars, one chequered flag.', FIELD.width / 2, 158, 20, PALETTE.muted, 'center');
    text('TRACK', FIELD.width / 2, 312, 18, PALETTE.text, 'center', '700');
    for (const b of layout.tracks) {
      const t = TRACKS[b.index];
      const selected = selection.track === b.index;
      context.fillStyle = selected ? '#2b3a2f' : PALETTE.panel;
      roundRect(b.x, b.y, b.w, b.h, 10);
      context.fill();
      context.strokeStyle = selected ? PALETTE.gold : PALETTE.panelEdge;
      context.lineWidth = selected ? 3 : 2;
      context.stroke();
      text(t.name, b.x + b.w / 2, b.y + 33, 21, selected ? PALETTE.gold : PALETTE.text, 'center', '700');
    }
    text(TRACKS[selection.track].blurb, FIELD.width / 2, 402, 16, PALETTE.muted, 'center');
    text('CAR', FIELD.width / 2, 436, 18, PALETTE.text, 'center', '700');
    for (const b of layout.cars) {
      const c = CARS[b.index];
      const selected = selection.car === b.index;
      context.fillStyle = selected ? '#2b3a2f' : PALETTE.panel;
      roundRect(b.x, b.y, b.w, b.h, 10);
      context.fill();
      context.strokeStyle = selected ? c.color : PALETTE.panelEdge;
      context.lineWidth = selected ? 3 : 2;
      context.stroke();
      context.fillStyle = c.color;
      context.beginPath();
      context.arc(b.x + 26, b.y + 26, 9, 0, Math.PI * 2);
      context.fill();
      text(c.name, b.x + b.w / 2 + 8, b.y + 33, 21, selected ? PALETTE.text : PALETTE.text, 'center', '700');
    }
    text(CARS[selection.car].blurb, FIELD.width / 2, 524, 16, PALETTE.muted, 'center');
    const s = layout.start;
    context.fillStyle = PALETTE.gold;
    roundRect(s.x, s.y, s.w, s.h, 12);
    context.fill();
    text('START RACE', FIELD.width / 2, s.y + 37, 24, '#17130a', 'center', '800');
    text('↑ accelerate · ↓ brake · ← → steer · Shift drift · P pause · T track · C car', FIELD.width / 2, 648, 16, PALETTE.muted, 'center');
    if (best) text(`Best lap ${formatTime(best)}`, FIELD.width / 2, 678, 16, PALETTE.muted, 'center');
    return layout;
  }

  function drawResults(state) {
    const player = state.player;
    const order = [...state.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    const lines = order.map((entry) => {
      const time = entry.finished ? formatTime(entry.finishTime) : `LAP ${Math.min(entry.lap, RACE_LAPS)}/${RACE_LAPS}`;
      const best = entry.bestLap ? `  best ${formatTime(entry.bestLap)}` : '';
      return `${ordinal(entry.position)}  ${entry.name}   ${time}${best}`;
    });
    const title = player.finished && player.position === 1 ? 'YOU WIN!' : player.finished ? 'RACE COMPLETE' : 'RACE OVER';
    const prompt = player.position === 1 ? 'Champion of the Emberloop. Press Space to race again' : 'Press Space to race again';
    drawPanel(title, lines, prompt, player.position === 1 ? PALETTE.gold : PALETTE.text);
  }

  /** Paint one frame: the field, then the HUD or a panel for the screen the game is on. */
  function draw(state, screen, ui, dt) {
    if (staticTrackId !== state.track.definition.id) {
      staticLayer = paintStaticLayer(state.track, state.track.definition.id === 'ember-loop' ? 1234 : 777);
      staticTrackId = state.track.definition.id;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    context.drawImage(staticLayer, 0, 0);
    for (const entry of state.cars) spawnDust(entry, dt);
    drawSkids(state.cars);
    for (const entry of state.cars) drawCar(entry);
    drawParticles(dt);
    if (screen === SCREEN_TITLE) {
      drawTitle(ui.best, ui.selection);
      return;
    }
    drawHud(state, screen);
    if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', ['The field waits for you.'], 'Press P to resume', PALETTE.text);
    } else if (screen === SCREEN_RESULTS) {
      drawResults(state);
    }
  }

  /** Convert a click in canvas pixels to field coordinates. */
  function toField(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (canvas.width / rect.width);
    const y = (clientY - rect.top) * (canvas.height / rect.height);
    return { x: (x - view.x) / view.scale, y: (y - view.y) / view.scale };
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, titleLayout, toField };
}
