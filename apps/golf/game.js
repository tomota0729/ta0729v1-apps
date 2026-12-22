'use strict';
// ちいさな ミニゴルフ — テーブルの上の ジオラマ コースで あそぶ ミニゴルフ
// ひっぱって はなすと うてる。ワールド座標は 360 x 640。

const W = 360, H = 640;
const BALL_R = 6.5, CUP_R = 11, WALL_HALF = 5;
const MAX_POWER = 950, MAX_DRAG = 150, MAX_STROKES = 10;

// ---------- コース ----------
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

const HOLES = [
  { // 1: まっすぐ
    par: 2, tee: [180, 545], cup: [180, 125],
    outline: rect(100, 60, 160, 540),
    bumpers: [[180, 335, 16]],
  },
  { // 2: L じ
    par: 3, tee: [100, 545], cup: [270, 135],
    outline: [[40, 60], [320, 60], [320, 220], [160, 220], [160, 600], [40, 600]],
    slopes: [{ r: [160, 60, 160, 160], ax: 0, ay: 110 }],
  },
  { // 3: すなばと バンパー
    par: 3, tee: [180, 560], cup: [180, 110],
    outline: rect(40, 60, 280, 540),
    sand: [[110, 250, 140, 80], [40, 60, 70, 90], [250, 60, 70, 90]],
    bumpers: [[100, 190, 15], [260, 190, 15], [180, 430, 18], [90, 380, 12], [270, 380, 12]],
    walls: [[40, 480, 110, 520], [320, 480, 250, 520]],
  },
  { // 4: ふうしゃ
    par: 3, tee: [180, 555], cup: [180, 110],
    outline: [[120, 60], [240, 60], [240, 255], [300, 255], [300, 405], [240, 405], [240, 600],
      [120, 600], [120, 405], [60, 405], [60, 255], [120, 255]],
    windmills: [{ x: 180, y: 330, len: 78, n: 4, w: 1.4 }],
  },
  { // 5: いけと はし
    par: 3, tee: [100, 545], cup: [262, 118],
    outline: rect(40, 60, 280, 540),
    water: [[40, 255, 125, 115], [205, 255, 115, 115]],
    sand: [[205, 60, 115, 40]],
    slopes: [{ r: [40, 420, 280, 60], ax: 120, ay: 0 }],
  },
  { // 6: ジグザグと うごく ブロック
    par: 4, tee: [80, 550], cup: [262, 130],
    outline: rect(40, 60, 280, 540),
    walls: [[40, 450, 240, 450], [120, 260, 320, 260]],
    movers: [{ cx: 180, cy: 355, w: 60, h: 26, ax: 85, ay: 0, sp: 1.6 }],
    sand: [[40, 60, 80, 70]],
    slopes: [{ r: [120, 120, 200, 140], ax: 0, ay: 90 }],
  },
];

// ---------- 状態 ----------
const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const $ = id => document.getElementById(id);

let hi = 0, hole, scores = [], strokes = 0;
let ball = { x: 0, y: 0, vx: 0, vy: 0, scale: 1 };
let lastPos = [0, 0];
let state = 'title'; // title | aim | roll | sink | splash | done
let stateT = 0, time = 0;
let drag = null; // {sx,sy,cx,cy}
let particles = [];
let view = { s: 1, ox: 0, oy: 0 };
let soundOn = true;
let segs = []; // 固定かべ

// ---------- サウンド ----------
let ac = null;
function tone(f, d = 0.1, type = 'sine', v = 0.2, slide = 0) {
  if (!soundOn) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + 0.02);
  } catch (e) { /* 音なしで続行 */ }
}
const sfx = {
  hit: p => tone(300 + p * 300, 0.08, 'triangle', 0.25),
  wall: v => tone(180, 0.05, 'square', Math.min(0.12, v / 4000)),
  boing: () => tone(500, 0.15, 'sine', 0.2, 400),
  cup: () => { tone(660, 0.12, 'triangle', 0.25); setTimeout(() => tone(990, 0.25, 'triangle', 0.25), 110); },
  splash: () => tone(400, 0.35, 'sawtooth', 0.08, -320),
  fan: () => [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.18, 'triangle', 0.2), i * 110)),
};

// ---------- 画面サイズ ----------
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = innerWidth, ch = innerHeight;
  cv.width = cw * dpr; cv.height = ch * dpr;
  const top = 58; // HUD のぶん
  const s = Math.min(cw / (W + 16), (ch - top - 8) / (H + 16));
  view = { s: s * dpr, ox: (cw - W * s) / 2 * dpr, oy: (top + (ch - top - H * s) / 2) * dpr, dpr };
}
addEventListener('resize', resize);
const toWorld = (px, py) => [(px * view.dpr - view.ox) / view.s, (py * view.dpr - view.oy) / view.s];

// ---------- ホール準備 ----------
function loadHole(i) {
  hi = i; hole = HOLES[i]; strokes = 0;
  segs = [];
  const o = hole.outline;
  for (let k = 0; k < o.length; k++) {
    const a = o[k], b = o[(k + 1) % o.length];
    segs.push([a[0], a[1], b[0], b[1]]);
  }
  (hole.walls || []).forEach(w => segs.push(w));
  ball = { x: hole.tee[0], y: hole.tee[1], vx: 0, vy: 0, scale: 1 };
  lastPos = [...hole.tee];
  particles = [];
  state = 'aim';
  updateHud();
}

function updateHud() {
  $('h-hole').textContent = hi + 1;
  $('h-total').textContent = HOLES.length;
  $('h-par').textContent = hole.par;
  $('h-stroke').textContent = strokes;
}

// ---------- 判定ヘルパ ----------
const inRect = (x, y, r) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3];
function inPoly(x, y, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i][1] > y) !== (p[j][1] > y) &&
      x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  }
  return c;
}

function collideSeg(ax, ay, bx, by, R, e, svx = 0, svy = 0) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((ball.x - ax) * dx + (ball.y - ay) * dy) / l2));
  const px = ax + t * dx, py = ay + t * dy;
  let nx = ball.x - px, ny = ball.y - py;
  const d = Math.hypot(nx, ny);
  if (d >= R || d === 0) return false;
  nx /= d; ny /= d;
  ball.x = px + nx * R; ball.y = py + ny * R;
  let rvx = ball.vx - svx, rvy = ball.vy - svy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    rvx -= (1 + e) * vn * nx; rvy -= (1 + e) * vn * ny;
    ball.vx = rvx + svx; ball.vy = rvy + svy;
    if (-vn > 40) sfx.wall(-vn);
  } else if (svx || svy) {
    ball.vx += (svx - ball.vx) * 0.5 * (vn < 1 ? 1 : 0);
    ball.vy += (svy - ball.vy) * 0.5 * (vn < 1 ? 1 : 0);
  }
  return true;
}

function collideCircle(cx, cy, r, e) {
  let nx = ball.x - cx, ny = ball.y - cy;
  const d = Math.hypot(nx, ny), R = r + BALL_R;
  if (d >= R || d === 0) return false;
  nx /= d; ny /= d;
  ball.x = cx + nx * R; ball.y = cy + ny * R;
  const vn = ball.vx * nx + ball.vy * ny;
  if (vn < 0) {
    ball.vx -= (1 + e) * vn * nx; ball.vy -= (1 + e) * vn * ny;
    return -vn;
  }
  return 0;
}

// うごく ものの 位置
function windmillBlades(m, t) {
  const out = [];
  for (let k = 0; k < m.n; k++) {
    const a = t * m.w + k * Math.PI * 2 / m.n;
    out.push([m.x, m.y, m.x + Math.cos(a) * m.len, m.y + Math.sin(a) * m.len]);
  }
  return out;
}
function moverRect(m, t) {
  const s = Math.sin(t * m.sp), c = Math.cos(t * m.sp);
  return { x: m.cx + m.ax * s - m.w / 2, y: m.cy + m.ay * s - m.h / 2, w: m.w, h: m.h,
    vx: m.ax * m.sp * c, vy: m.ay * m.sp * c };
}

// ---------- 物理 ----------
function physics(dt) {
  if (state !== 'roll') return;
  const steps = 8, h = dt / steps;
  for (let s = 0; s < steps; s++) {
    const tt = time + h * s;
    // ゆか の しゅるい
    let fric = 1.15, lin = 45;
    if ((hole.sand || []).some(r => inRect(ball.x, ball.y, r))) { fric = 5.5; lin = 130; }
    (hole.slopes || []).forEach(sl => {
      if (inRect(ball.x, ball.y, sl.r)) { ball.vx += sl.ax * h; ball.vy += sl.ay * h; }
    });
    // カップ の ひきこみ
    const cdx = hole.cup[0] - ball.x, cdy = hole.cup[1] - ball.y, cd = Math.hypot(cdx, cdy);
    if (cd < CUP_R + 2) { ball.vx += cdx / cd * 900 * h; ball.vy += cdy / cd * 900 * h; }

    let sp = Math.hypot(ball.vx, ball.vy);
    if (sp > 0) {
      const ns = Math.max(0, sp * Math.exp(-fric * h) - lin * h);
      ball.vx *= ns / sp; ball.vy *= ns / sp;
    }
    ball.x += ball.vx * h; ball.y += ball.vy * h;

    // かべ
    for (const g of segs) collideSeg(g[0], g[1], g[2], g[3], BALL_R + WALL_HALF, 0.72);
    for (const b of hole.bumpers || []) {
      const v = collideCircle(b[0], b[1], b[2], 0.95);
      if (v > 30) { sfx.boing(); b.hitT = time; }
    }
    for (const m of hole.windmills || []) {
      collideCircle(m.x, m.y, 10, 0.6);
      for (const bl of windmillBlades(m, tt)) {
        // はね の さきっぽ の そくど を つかう
        const rx = ball.x - m.x, ry = ball.y - m.y;
        collideSeg(bl[0], bl[1], bl[2], bl[3], BALL_R + 4, 0.6, -m.w * ry, m.w * rx);
      }
    }
    for (const m of hole.movers || []) {
      const r = moverRect(m, tt);
      const c = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
      for (let k = 0; k < 4; k++) {
        const a = c[k], b = c[(k + 1) % 4];
        collideSeg(a[0], a[1], b[0], b[1], BALL_R + 1, 0.7, r.vx, r.vy);
      }
    }

    // そと に でた ときの きゅうさい
    if (!inPoly(ball.x, ball.y, hole.outline)) {
      ball.x = lastPos[0]; ball.y = lastPos[1]; ball.vx = ball.vy = 0;
    }

    // いけ
    if ((hole.water || []).some(r => inRect(ball.x, ball.y, r))) {
      state = 'splash'; stateT = 0; sfx.splash();
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 90;
        particles.push({ x: ball.x, y: ball.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7, c: '#bde3ff' });
      }
      return;
    }

    // カップ イン
    sp = Math.hypot(ball.vx, ball.vy);
    if (cd < CUP_R - 1.5 && sp < 430) {
      state = 'sink'; stateT = 0; sfx.cup();
      ball.vx = ball.vy = 0;
      return;
    }
    if (sp < 5 && cd > CUP_R) {
      ball.vx = ball.vy = 0;
      if (strokes >= MAX_STROKES) { finishHole(); return; }
      state = 'aim';
      return;
    }
  }
}

function shoot(dx, dy) {
  const len = Math.min(Math.hypot(dx, dy), MAX_DRAG);
  if (len < 8) return;
  const p = len / MAX_DRAG, a = Math.atan2(dy, dx);
  lastPos = [ball.x, ball.y];
  ball.vx = Math.cos(a) * MAX_POWER * p * p * 0.35 + Math.cos(a) * MAX_POWER * p * 0.65;
  ball.vy = Math.sin(a) * MAX_POWER * p * p * 0.35 + Math.sin(a) * MAX_POWER * p * 0.65;
  strokes++; updateHud(); sfx.hit(p);
  state = 'roll';
}

// ---------- 入力 ----------
cv.addEventListener('pointerdown', e => {
  if (state !== 'aim') return;
  const [x, y] = toWorld(e.clientX, e.clientY);
  drag = { sx: x, sy: y, cx: x, cy: y };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener('pointermove', e => {
  if (!drag) return;
  const [x, y] = toWorld(e.clientX, e.clientY);
  drag.cx = x; drag.cy = y;
});
const endDrag = () => {
  if (!drag) return;
  if (state === 'aim') shoot(drag.sx - drag.cx, drag.sy - drag.cy);
  drag = null;
};
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('pointercancel', () => { drag = null; });

// ---------- ホール おわり ----------
const NAMES = {
  '-3': ['アルバトロス！', '🦅'], '-2': ['イーグル！', '🦅'], '-1': ['バーディー！', '🐦'],
  '0': ['パー！', '👍'], '1': ['ボギー', '🙂'], '2': ['ダブルボギー', '😅'],
};
function finishHole() {
  state = 'done';
  scores[hi] = strokes;
  const diff = strokes - hole.par;
  let name, emoji;
  if (strokes === 1) { name = 'ホールインワン！！'; emoji = '🌟'; sfx.fan(); }
  else if (NAMES[diff]) [name, emoji] = NAMES[diff];
  else { name = `+${diff}`; emoji = '💪'; }
  if (diff <= 0 && strokes > 1) sfx.fan();
  $('r-emoji').textContent = emoji;
  $('r-name').textContent = name;
  $('r-detail').textContent = `${strokes}かい で はいったよ（パー ${hole.par}）`;
  $('btn-next').textContent = hi + 1 < HOLES.length ? 'つぎの ホールへ' : 'けっかを みる';
  setTimeout(() => { $('p-hole').hidden = false; }, 350);
}

$('btn-next').onclick = () => {
  $('p-hole').hidden = true;
  if (hi + 1 < HOLES.length) loadHole(hi + 1);
  else showEnd();
};

function showEnd() {
  const total = scores.reduce((a, b) => a + b, 0);
  const par = HOLES.reduce((a, h) => a + h.par, 0);
  const diff = total - par;
  let rows = '<tr><th>ホール</th><th>パー</th><th>うった</th></tr>';
  HOLES.forEach((h, i) => {
    const d = scores[i] - h.par;
    rows += `<tr><td>${i + 1}</td><td>${h.par}</td><td class="${d < 0 ? 'good' : d > 1 ? 'bad' : ''}">${scores[i]}</td></tr>`;
  });
  rows += `<tr><th>ごうけい</th><th>${par}</th><th>${total}</th></tr>`;
  $('e-table').innerHTML = rows;
  const stars = diff <= -2 ? 3 : diff <= 2 ? 2 : 1;
  $('e-stars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
  $('e-msg').textContent = diff < 0 ? `パーより ${-diff} すくない！ すごい！`
    : diff === 0 ? 'ぴったり パー！ じょうず！' : `パーより ${diff} おおい。 つぎは もっと すくなく！`;
  const best = +localStorage.getItem('golf-best') || 0;
  if (!best || total < best) {
    localStorage.setItem('golf-best', total);
    $('e-msg').textContent += ' 🎉 じこベスト こうしん！';
  }
  $('hud').hidden = true;
  $('p-end').hidden = false;
  state = 'title';
}

function startGame() {
  scores = [];
  $('p-title').hidden = true; $('p-end').hidden = true;
  $('hud').hidden = false;
  loadHole(0);
}
$('btn-start').onclick = startGame;
$('btn-again').onclick = startGame;
$('btn-snd').onclick = () => { soundOn = !soundOn; $('btn-snd').textContent = soundOn ? '🔊' : '🔇'; };
(() => {
  const b = +localStorage.getItem('golf-best');
  if (b) $('best').textContent = `じこベスト: ${b}かい`;
})();

// ---------- 描画 ----------
function polyPath(p) {
  ctx.beginPath();
  p.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]));
  ctx.closePath();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
}

function drawTable() {
  // テーブル の もくめ
  ctx.fillStyle = '#7a5332';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.strokeStyle = '#6b4729';
  ctx.lineWidth = 2 * view.dpr;
  for (let y = 0; y < cv.height; y += 26 * view.dpr) {
    ctx.beginPath();
    for (let x = 0; x <= cv.width; x += 20) ctx.lineTo(x, y + Math.sin(x * 0.01 + y) * 4 * view.dpr);
    ctx.stroke();
  }
}

function drawCourse() {
  const o = hole.outline;
  // ジオラマ の だいざ（あつみ）
  ctx.save();
  ctx.translate(0, 14);
  polyPath(o); ctx.fillStyle = '#00000040'; ctx.filter = 'blur(6px)'; ctx.fill(); ctx.filter = 'none';
  ctx.restore();
  for (let d = 12; d > 0; d -= 2) {
    ctx.save(); ctx.translate(0, d); polyPath(o);
    ctx.fillStyle = d > 6 ? '#8b6b4a' : '#a5825c'; ctx.fill(); ctx.restore();
  }
  // しばふ（しまもよう）
  ctx.save();
  polyPath(o); ctx.clip();
  ctx.fillStyle = '#5cb85c'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#54ad54';
  for (let y = 0; y < H; y += 40) ctx.fillRect(0, y, W, 20);

  // さか（やじるし）
  for (const sl of hole.slopes || []) {
    const [x, y, w, h] = sl.r;
    ctx.fillStyle = '#4fa34f'; ctx.fillRect(x, y, w, h);
    const a = Math.atan2(sl.ay, sl.ax), off = (time * 18) % 30;
    ctx.fillStyle = '#ffffff55';
    for (let gx = x + 15; gx < x + w; gx += 30) for (let gy = y + 15; gy < y + h; gy += 30) {
      ctx.save();
      ctx.translate(gx + Math.cos(a) * (off - 15) * 0.4, gy + Math.sin(a) * (off - 15) * 0.4);
      ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(7, 0); ctx.lineTo(-5, -6); ctx.lineTo(-2, 0); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  // すなば
  for (const r of hole.sand || []) {
    roundRect(r[0], r[1], r[2], r[3], 14); ctx.fillStyle = '#e9d39a'; ctx.fill();
    ctx.fillStyle = '#d8bf80';
    for (let i = 0; i < r[2] * r[3] / 90; i++) {
      const sx = r[0] + ((i * 37.7) % r[2]), sy = r[1] + ((i * 53.3) % r[3]);
      ctx.fillRect(sx, sy, 1.6, 1.6);
    }
  }
  // いけ
  for (const r of hole.water || []) {
    ctx.fillStyle = '#3d8fd6'; ctx.fillRect(r[0], r[1], r[2], r[3]);
    ctx.strokeStyle = '#ffffff66'; ctx.lineWidth = 1.5;
    for (let y = r[1] + 12; y < r[1] + r[3]; y += 16) {
      ctx.beginPath();
      for (let x = r[0]; x <= r[0] + r[2]; x += 6) ctx.lineTo(x, y + Math.sin(x * 0.12 + time * 2 + y) * 2);
      ctx.stroke();
    }
  }
  // はし
  if (hole.water) {
    const bx = hole.water[0][0] + hole.water[0][2], by = hole.water[0][1], bw = hole.water[1][0] - bx;
    ctx.fillStyle = '#b07a48'; ctx.fillRect(bx, by - 4, bw, hole.water[0][3] + 8);
    ctx.strokeStyle = '#8a5a30'; ctx.lineWidth = 1.5;
    for (let y = by; y < by + hole.water[0][3]; y += 10) { ctx.beginPath(); ctx.moveTo(bx, y); ctx.lineTo(bx + bw, y); ctx.stroke(); }
  }
  // ティー
  ctx.fillStyle = '#ffffff44';
  roundRect(hole.tee[0] - 18, hole.tee[1] - 10, 36, 20, 6); ctx.fill();
  ctx.restore();

  // カップ
  const [cx, cy] = hole.cup;
  ctx.fillStyle = '#2b2b2b'; ctx.beginPath(); ctx.arc(cx, cy, CUP_R, 0, 7); ctx.fill();
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(cx, cy + 2, CUP_R - 2, 0, 7); ctx.fill();
}

function drawWall(a, b, x1, y1, x2, y2, col = '#f2efe6', side = '#c9b99a') {
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#00000033'; ctx.lineWidth = WALL_HALF * 2 + 2;
  ctx.beginPath(); ctx.moveTo(a + 3, b + 5); ctx.lineTo(x1 + 3, y1 + 5); ctx.stroke();
  ctx.strokeStyle = side; ctx.lineWidth = WALL_HALF * 2;
  ctx.beginPath(); ctx.moveTo(a, b + 4); ctx.lineTo(x1, y1 + 4); ctx.stroke();
  ctx.strokeStyle = col;
  ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(x1, y1); ctx.stroke();
}

function drawObjects() {
  for (const g of segs) drawWall(g[0], g[1], g[2], g[3]);

  for (const b of hole.bumpers || []) {
    const k = b.hitT && time - b.hitT < 0.2 ? 1 + 0.25 * Math.sin((time - b.hitT) * 30) : 1;
    ctx.fillStyle = '#0003'; ctx.beginPath(); ctx.arc(b[0] + 3, b[1] + 5, b[2], 0, 7); ctx.fill();
    ctx.fillStyle = '#c2185b'; ctx.beginPath(); ctx.arc(b[0], b[1] + 3, b[2] * k, 0, 7); ctx.fill();
    ctx.fillStyle = '#ec407a'; ctx.beginPath(); ctx.arc(b[0], b[1], b[2] * k, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff8'; ctx.beginPath(); ctx.arc(b[0] - b[2] * 0.3, b[1] - b[2] * 0.3, b[2] * 0.3, 0, 7); ctx.fill();
  }

  for (const m of hole.movers || []) {
    const r = moverRect(m, time);
    ctx.fillStyle = '#0003'; roundRect(r.x + 3, r.y + 6, r.w, r.h, 5); ctx.fill();
    ctx.fillStyle = '#e65100'; roundRect(r.x, r.y + 4, r.w, r.h, 5); ctx.fill();
    ctx.fillStyle = '#ffa726'; roundRect(r.x, r.y, r.w, r.h, 5); ctx.fill();
    ctx.fillStyle = '#fff6'; ctx.fillRect(r.x + 6, r.y + 4, r.w - 12, 3);
  }
}

function drawWindmills() {
  for (const m of hole.windmills || []) {
    for (const bl of windmillBlades(m, time)) {
      drawWall(bl[0], bl[1], bl[2], bl[3], 0, 0, '#fff', '#90a4ae');
    }
    // ちいさな こや
    ctx.fillStyle = '#0003'; ctx.beginPath(); ctx.arc(m.x + 3, m.y + 6, 14, 0, 7); ctx.fill();
    ctx.fillStyle = '#d84315'; ctx.beginPath(); ctx.arc(m.x, m.y + 2, 14, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff7043'; ctx.beginPath(); ctx.arc(m.x, m.y, 12, 0, 7); ctx.fill();
    ctx.fillStyle = '#5d4037'; ctx.beginPath(); ctx.arc(m.x, m.y, 4, 0, 7); ctx.fill();
  }
}

function drawFlag() {
  const [cx, cy] = hole.cup;
  const near = state === 'roll' && Math.hypot(ball.x - cx, ball.y - cy) < 60;
  ctx.globalAlpha = near || state === 'sink' ? 0.35 : 1;
  ctx.strokeStyle = '#0003'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 18, cy - 6); ctx.stroke();
  ctx.strokeStyle = '#eee'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy - 46); ctx.stroke();
  ctx.fillStyle = '#e53935';
  ctx.beginPath(); ctx.moveTo(cx, cy - 46);
  for (let i = 0; i <= 6; i++) ctx.lineTo(cx + i * 4, cy - 46 + Math.sin(time * 6 - i) * 1.5 + i * 0.8);
  ctx.lineTo(cx + 24, cy - 34); ctx.lineTo(cx, cy - 32); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;
}

function drawAim() {
  if (!drag || state !== 'aim') return;
  const dx = drag.sx - drag.cx, dy = drag.sy - drag.cy;
  const len = Math.min(Math.hypot(dx, dy), MAX_DRAG);
  if (len < 8) return;
  const p = len / MAX_DRAG, a = Math.atan2(dy, dx);
  const col = p < 0.4 ? '#66bb6a' : p < 0.75 ? '#ffca28' : '#ef5350';
  // ガイド の てんてん
  ctx.fillStyle = '#ffffffcc';
  const n = 5 + Math.round(p * 9);
  for (let i = 1; i <= n; i++) {
    const d = i * 14;
    ctx.globalAlpha = 1 - i / (n + 1);
    ctx.beginPath(); ctx.arc(ball.x + Math.cos(a) * d, ball.y + Math.sin(a) * d, 2.4, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // ひっぱり の ゴム
  ctx.strokeStyle = col; ctx.lineWidth = 4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(ball.x, ball.y);
  ctx.lineTo(ball.x - Math.cos(a) * len * 0.5, ball.y - Math.sin(a) * len * 0.5); ctx.stroke();
  // パワー の わっか
  ctx.strokeStyle = col; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(ball.x, ball.y, 16, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
}

function drawBall() {
  if (state === 'splash') return;
  const s = ball.scale;
  ctx.fillStyle = '#0004'; ctx.beginPath(); ctx.ellipse(ball.x + 2, ball.y + 3, BALL_R * s, BALL_R * s * 0.8, 0, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(ball.x - 2, ball.y - 2, 1, ball.x, ball.y, BALL_R * s);
  g.addColorStop(0, '#fff'); g.addColorStop(1, '#d6d6d6');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ball.x, ball.y, BALL_R * s, 0, 7); ctx.fill();
  if (state === 'aim' && !drag) {
    const k = 1 + Math.sin(time * 4) * 0.15;
    ctx.strokeStyle = '#ffffffaa'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(ball.x, ball.y, 14 * k, 0, 7); ctx.stroke();
  }
}

function drawParticles(dt) {
  particles = particles.filter(p => (p.life -= dt) > 0);
  for (const p of particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.95; p.vy *= 0.95;
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawHint() {
  if (state !== 'aim' || strokes > 0 || hi > 0 || drag) return;
  ctx.fillStyle = '#fffaf0ee';
  roundRect(W / 2 - 120, H - 30, 240, 26, 13); ctx.fill();
  ctx.fillStyle = '#3a2a1a'; ctx.font = '800 13px "M PLUS Rounded 1c", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('どこでも タッチして うしろへ ひっぱろう', W / 2, H - 12);
}

// ---------- ループ ----------
let prev = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - prev) / 1000); prev = now;
  if (hole) {
    physics(dt);
    time += dt;
    stateT += dt;
    if (state === 'sink') {
      const [cx, cy] = hole.cup;
      ball.x += (cx - ball.x) * 0.25; ball.y += (cy - ball.y) * 0.25;
      ball.scale = Math.max(0, 1 - stateT * 2.5);
      if (stateT > 0.45) { ball.scale = 0; finishHole(); }
    }
    if (state === 'splash' && stateT > 0.8) {
      ball = { x: lastPos[0], y: lastPos[1], vx: 0, vy: 0, scale: 1 };
      strokes++; updateHud();
      state = strokes >= MAX_STROKES ? (finishHole(), 'done') : 'aim';
    }
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawTable();
  if (hole) {
    ctx.setTransform(view.s, 0, 0, view.s, view.ox, view.oy);
    drawCourse();
    drawObjects();
    drawFlag();
    drawBall();
    drawWindmills();
    drawParticles(dt);
    drawAim();
    drawHint();
  }
  requestAnimationFrame(frame);
}

resize();
loadHole(0); state = 'title';
requestAnimationFrame(frame);
