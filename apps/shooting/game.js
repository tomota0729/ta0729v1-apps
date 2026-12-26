// ============================================================
//  漢字シューティング  ‑ Canvas 2D ゲーム本体
//  KANJI_DATA / GRADE_INFO は ../kanji/data.js から読み込み
// ============================================================

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

// ---- 画面切り替え ----
function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// ============================================================
//  サウンド（WebAudio で簡易生成）
// ============================================================
const Sound = {
  ctx: null,
  on: true,
  init() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch (e) { this.ctx = null; }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },
  blip(freq, dur, type = 'square', vol = 0.12) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain); gain.connect(this.ctx.destination);
    osc.start(t); osc.stop(t + dur);
  },
  fire()  { this.blip(880, 0.08, 'square', 0.05); },
  hit()   { this.blip(220, 0.12, 'sawtooth', 0.10); },
  damage(){ this.blip(110, 0.3, 'sawtooth', 0.15); },
  power() { this.blip(660, 0.12, 'sine', 0.14); setTimeout(()=>this.blip(990,0.14,'sine',0.14),90); },
  boss()  {
    if (!this.on || !this.ctx) return;
    [523,659,784,1046].forEach((f,i)=> setTimeout(()=>this.blip(f,0.22,'triangle',0.13), i*110));
  },
  levelup() {
    if (!this.on || !this.ctx) return;
    [523,659,784,1046,1318].forEach((f,i)=> setTimeout(()=>this.blip(f,0.16,'square',0.07), i*60));
  },
  shield() { this.blip(440, 0.2, 'sine', 0.14); setTimeout(()=>this.blip(880,0.25,'sine',0.12),100); },
  hyper() {
    if (!this.on || !this.ctx) return;
    [392,523,659,784,1046,1318,1568].forEach((f,i)=> setTimeout(()=>this.blip(f,0.12,'sawtooth',0.06), i*45));
  },
  guard() { this.blip(1200, 0.25, 'triangle', 0.15); }
};

// ============================================================
//  パワーアップの段階
// ============================================================
const POWER = [
  null,
  { name: 'ノーマル',      color: '#4FC3F7', interval: 0.30 },
  { name: 'ダブル',        color: '#69F0AE', interval: 0.27 },
  { name: '3WAY',          color: '#FFD54F', interval: 0.25 },
  { name: 'ドローン',      color: '#FF8A65', interval: 0.23 },
  { name: 'MAX 5WAY',      color: '#E040FB', interval: 0.20 },
];
const MAX_LV = 5;
// 敵のかたさ（ふつうの漢字HP = base + 難易度×perDiff + (パワーLv-1)×perLv + 0〜2）
const TUNE = { base: 3, perDiff: 1.5, perLv: 2, mini: 50, boss: 260 };
const HYPER_TIME = 7;

// ============================================================
//  ゲーム状態
// ============================================================
let G = null;

function newGame(grade) {
  const W = canvas.clientWidth, H = canvas.clientHeight;
  return {
    grade,
    pool: KANJI_DATA[grade],
    W, H,
    running: true,
    mode: 'play',           // 'play' | 'reveal'
    last: 0,
    score: 0,
    lives: 3,
    combo: 0,
    bestCombo: 0,
    kills: 0,
    learned: new Set(),
    // プレイヤー
    ship: { x: W/2, y: H - 90, tx: W/2, ty: H - 90, r: 26, lv: 1, shield: 0, hyper: 0, inv: 0, fx: 0 },
    dragging: false,
    fireTimer: 0,
    fireInterval: 0.28,
    // 出現
    spawnTimer: 0,
    spawnInterval: 1.1,
    difficulty: 1,
    // オブジェクト
    bullets: [],
    enemies: [],
    particles: [],
    stars: [],
    items: [],
    popups: [],
    // 演出
    shake: 0,
    bossPending: false,
    nextMiniAt: 10,
    nextBossAt: 30,
    miniCount: 0,
    bossCount: 0,
    time: 0,
  };
}

// ============================================================
//  キャンバスのサイズ調整
// ============================================================
function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (G) { G.W = w; G.H = h; }
}

// ============================================================
//  星空（背景）
// ============================================================
function initStars() {
  G.stars = [];
  const n = 80;
  for (let i = 0; i < n; i++) {
    G.stars.push({
      x: Math.random() * G.W,
      y: Math.random() * G.H,
      z: Math.random() * 0.8 + 0.2,   // 奥行き（速度・大きさ）
    });
  }
}

// ============================================================
//  漢字エネミー生成
// ============================================================
function pickKanji() {
  return G.pool[Math.floor(Math.random() * G.pool.length)];
}

function spawnEnemy() {
  const k = pickKanji();
  const size = 42;
  const x = size + Math.random() * (G.W - size * 2);
  // ふつうの漢字も かたい（時間・ボス撃破で だんだん かたくなる）
  const T = TUNE;
  const hp = T.base + Math.floor(G.difficulty * T.perDiff) + Math.floor((G.ship.lv - 1) * T.perLv)
           + Math.floor(Math.random() * 3);
  G.enemies.push({
    type: 'normal',
    data: k,
    x, y: -size,
    vy: (G.H / 11) * (0.85 + G.difficulty * 0.12),
    vx: (Math.random() - 0.5) * 30,
    size, hp, maxHp: hp,
    hitFlash: 0,
  });
}

function spawnMiniBoss() {
  const k = pickKanji();
  const size = 84;
  G.enemies.push({
    type: 'mini',
    data: k,
    x: G.W / 2, y: -size,
    vy: G.H / 22,
    vx: 40,
    size, hp: TUNE.mini + G.miniCount * 15, maxHp: TUNE.mini + G.miniCount * 15,
    hitFlash: 0,
  });
  showWarning('⚠ ちゅうボス しゅつげん！', '#FFD54F');
}

function spawnBoss() {
  const k = pickKanji();
  const size = 130;
  G.enemies.push({
    type: 'boss',
    data: k,
    x: G.W / 2, y: -size,
    vy: G.H / 30,
    vx: 70,
    size, hp: TUNE.boss + G.bossCount * 60, maxHp: TUNE.boss + G.bossCount * 60,
    hitFlash: 0,
    arrived: false,
    limit: 30,          // この秒数で たおせないと にげられる
  });
  showWarning('⚠ WARNING ⚠\nボス しゅつげん！', '#FF5252');
  Sound.boss();
}

// ============================================================
//  弾の発射
// ============================================================
function fire() {
  const s = G.ship;
  const lv = s.lv;
  const dmg = s.hyper > 0 ? 2 : 1;
  const col = s.hyper > 0 ? 'hyper' : POWER[lv].color;
  const top = s.y - s.r;
  const B = (x, y, vx) => G.bullets.push(makeBullet(x, y, vx, dmg, col));
  if (lv === 1) {
    B(s.x, top, 0);
  } else if (lv === 2) {
    B(s.x - 9, top + 4, 0); B(s.x + 9, top + 4, 0);
  } else if (lv === 3) {
    B(s.x, top, 0); B(s.x - 14, top + 6, -140); B(s.x + 14, top + 6, 140);
  } else if (lv === 4) {
    B(s.x - 8, top + 2, 0); B(s.x + 8, top + 2, 0);
    B(s.x - 16, top + 6, -150); B(s.x + 16, top + 6, 150);
  } else {
    B(s.x - 8, top + 2, 0); B(s.x + 8, top + 2, 0);
    B(s.x - 14, top + 6, -130); B(s.x + 14, top + 6, 130);
    B(s.x - 20, top + 10, -280); B(s.x + 20, top + 10, 280);
  }
  // ドローン（Lv4〜）
  if (lv >= 4) {
    for (const d of dronePos(s)) B(d.x, d.y - 8, 0);
  }
  Sound.fire();
}
function dronePos(s) {
  const a = performance.now() / 300;
  return [
    { x: s.x - 40, y: s.y + 4 + Math.sin(a) * 5 },
    { x: s.x + 40, y: s.y + 4 - Math.sin(a) * 5 },
  ];
}
function makeBullet(x, y, vx, dmg = 1, color = '#4FC3F7') {
  return { x, y, vx, vy: -700, r: dmg > 1 ? 7 : 5, dmg, color };
}

// ============================================================
//  パーティクル（爆発）
// ============================================================
function explode(x, y, color, count = 18, spread = 220) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = Math.random() * spread + 40;
    G.particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 0.6 + Math.random() * 0.4,
      max: 1,
      color,
      r: 2 + Math.random() * 3,
    });
  }
}

// ============================================================
//  読み方ポップアップ（撃破時に浮かぶ）
// ============================================================
function readingText(d) {
  const parts = [];
  if (d.kun && d.kun !== '―') parts.push('訓 ' + d.kun);
  if (d.on && d.on !== '―')  parts.push('音 ' + d.on);
  return parts.join('　');
}
function addPopup(x, y, kanji, reading) {
  G.popups.push({ x, y, kanji, reading, life: 1.8, max: 1.8 });
}

// ============================================================
//  中央演出（WARNING・読み方リール）
// ============================================================
const overlay = document.getElementById('stageOverlay');

function showWarning(text, color) {
  const el = document.createElement('div');
  el.style.cssText = `color:${color};font-weight:700;font-size:1.8rem;line-height:1.5;white-space:pre-line;text-shadow:0 0 18px ${color};animation:warnFlash 1.4s ease;`;
  el.textContent = text;
  overlay.appendChild(el);
  setTimeout(() => el.remove(), 1400);
}

function showReadingReveal(d, big) {
  G.mode = 'reveal';
  const wrap = document.createElement('div');
  wrap.className = 'reveal-wrap';
  wrap.innerHTML = `
    <div class="reveal-kanji">${d.kanji}</div>
    <div class="reveal-readings">
      ${d.kun && d.kun !== '―' ? `<div><span class="rv-badge kun">訓</span>${d.kun}</div>` : ''}
      ${d.on && d.on !== '―' ? `<div><span class="rv-badge on">音</span>${d.on}</div>` : ''}
    </div>
    ${big ? '<div class="reveal-clear">★ ボスげきは！ ★</div>' : ''}
  `;
  overlay.appendChild(wrap);
  const dur = big ? 2700 : 2000;
  setTimeout(() => {
    wrap.remove();
    if (G) G.mode = 'play';
  }, dur);
}

// ============================================================
//  更新
// ============================================================
function update(dt) {
  // 星は常に流す
  for (const st of G.stars) {
    st.y += (40 + st.z * 120) * dt;
    if (st.y > G.H) { st.y = 0; st.x = Math.random() * G.W; }
  }

  if (G.mode !== 'play') return;   // 演出中は更新を止める

  // 難易度をゆっくり上げる
  G.difficulty += dt * 0.012;
  G.spawnInterval = Math.max(0.55, 1.1 - G.difficulty * 0.05);

  // プレイヤー移動（指へなめらか追従）
  const s = G.ship;
  s.x += (s.tx - s.x) * Math.min(1, dt * 14);
  s.y += (s.ty - s.y) * Math.min(1, dt * 14);
  s.x = Math.max(s.r, Math.min(G.W - s.r, s.x));
  s.y = Math.max(G.H * 0.45, Math.min(G.H - 60, s.y));
  G.time += dt;
  if (s.hyper > 0) s.hyper -= dt;
  if (s.inv > 0) s.inv -= dt;
  if (s.fx > 0) s.fx -= dt;

  // 自動連射（パワーで はやくなる。ハイパー中は さらに はやい）
  G.fireTimer -= dt;
  if (G.fireTimer <= 0) {
    fire();
    G.fireTimer = POWER[s.lv].interval * (s.hyper > 0 ? 0.55 : 1);
  }

  // 弾移動
  for (const b of G.bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  G.bullets = G.bullets.filter(b => b.y > -20);

  // 出現
  const bossOnField = G.enemies.some(e => e.type === 'boss');
  G.spawnTimer -= dt;
  if (G.spawnTimer <= 0) {
    spawnEnemy();
    // ボス中は 少なめに出す（★を ひろうチャンス）
    G.spawnTimer = G.spawnInterval * (bossOnField ? 2.4 : 1);
  }

  // エネミー移動
  for (const e of G.enemies) {
    e.y += e.vy * dt;
    e.x += e.vx * dt;
    if (e.x < e.size/2 || e.x > G.W - e.size/2) e.vx *= -1;
    if (e.hitFlash > 0) e.hitFlash -= dt;
    if (e.type === 'boss' && !e.arrived && !e.fleeing && e.y >= G.H * 0.22) {
      e.arrived = true; e.vy = 0;
    }
    // ボスの せいげん時間
    if (e.type === 'boss' && e.arrived && !e.fleeing) {
      e.limit -= dt;
      if (e.limit <= 0) {
        e.fleeing = true; e.vy = -G.H / 2.5;
        showWarning('ボスに にげられた…\nパワーアップしてから いどもう！', '#FF8A80');
        loseLife();
      }
    }
    if (e.fleeing && e.y < -e.size) e.gone = true;
  }

  // 衝突判定（弾 → エネミー）
  for (const e of G.enemies) {
    if (e.fleeing || e.hp <= 0) continue;
    for (const b of G.bullets) {
      if (b.dead) continue;
      const dx = b.x - e.x, dy = b.y - e.y;
      if (dx*dx + dy*dy < (e.size/2 + b.r) * (e.size/2 + b.r)) {
        b.dead = true;
        e.hp -= b.dmg;
        e.hitFlash = 0.12;
        explode(b.x, b.y, b.color === 'hyper' ? hyperColor(Math.random()) : b.color, 5, 120);
        if (e.hp <= 0) { destroyEnemy(e); break; }
        else { Sound.hit(); }
      }
    }
  }
  G.bullets = G.bullets.filter(b => !b.dead);

  // エネミーが下に到達 → ライフ減
  for (const e of G.enemies) {
    if (e.y - e.size/2 > G.H) {
      e.gone = true;
      if (e.type !== 'boss') loseLife();
    }
  }
  G.enemies = G.enemies.filter(e => !e.gone && e.hp > 0);

  // アイテム（パワーアップ）
  for (const it of G.items) {
    it.t += dt;
    it.y += it.vy * dt;
    it.x += Math.sin(it.t * 3) * 40 * dt;   // ふわふわ ゆれる
    it.spin += dt * 4;
    let dx = s.x - it.x, dy = s.y - it.y;
    const dist = Math.hypot(dx, dy);
    // ちかくに くると すいよせられる
    if (dist < 110 && dist > 1) {
      it.x += dx / dist * 320 * dt; it.y += dy / dist * 320 * dt;
    }
    if (dist < it.r + s.r) { it.got = true; getItem(it.kind); }
  }
  G.items = G.items.filter(it => !it.got && it.y < G.H + 30);

  // パーティクル
  for (const p of G.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vy += 60 * dt; p.life -= dt;
  }
  G.particles = G.particles.filter(p => p.life > 0);

  // ポップアップ
  for (const pu of G.popups) { pu.y -= 26 * dt; pu.life -= dt; }
  G.popups = G.popups.filter(pu => pu.life > 0);

  // 画面シェイク減衰
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 40);
}

function destroyEnemy(e) {
  G.kills++;
  if (e.type === 'normal') { G.killYSum = (G.killYSum || 0) + e.y / G.H; G.killN = (G.killN || 0) + 1; }
  G.combo++;
  G.bestCombo = Math.max(G.bestCombo, G.combo);
  G.learned.add(e.data.kanji);

  const mult = 1 + Math.floor(G.combo / 5) * 0.5;
  let base = e.type === 'boss' ? 1000 : e.type === 'mini' ? 300 : 50;
  G.score += Math.round(base * mult);

  const color = e.type === 'normal' ? '#FFD54F' : '#FF7043';
  explode(e.x, e.y, color, e.type === 'normal' ? 18 : 40, e.type === 'normal' ? 220 : 360);
  G.shake = e.type === 'normal' ? 6 : 18;

  updateHUD();

  if (e.type === 'normal') {
    addPopup(e.x, e.y, e.data.kanji, readingText(e.data));
    Sound.hit();
    // パワーアップアイテム（3体目は かならず P）
    if (G.kills === 3) dropItem(e.x, e.y, 'P');
    else if (Math.random() < (G.ship.lv < 3 ? 0.2 : 0.13)) dropItem(e.x, e.y, randomKind());
  } else if (e.type === 'mini') {
    G.miniCount++;
    Sound.boss();
    dropItem(e.x - 20, e.y, 'P');
    dropItem(e.x + 20, e.y, Math.random() < 0.5 ? 'S' : 'H');
    showReadingReveal(e.data, false);
  } else if (e.type === 'boss') {
    G.bossCount++;
    Sound.boss();
    dropItem(e.x - 26, e.y, 'P');
    dropItem(e.x + 26, e.y, 'H');
    showReadingReveal(e.data, true);
    G.difficulty += 0.6;   // ボス撃破で次が少し難しく
  }

  // 次のボス判定
  if (G.kills >= G.nextBossAt) {
    G.nextBossAt += 30;
    G.nextMiniAt = G.kills + 10;
    setTimeout(() => { if (G && G.running) spawnBoss(); }, 800);
  } else if (G.kills >= G.nextMiniAt) {
    G.nextMiniAt += 10;
    setTimeout(() => { if (G && G.running) spawnMiniBoss(); }, 600);
  }
}

// ============================================================
//  アイテム
//   P … ショットが つよくなる（Lv1〜5）
//   S … バリア（1かい まもってくれる）
//   H … ハイパー（しばらく むてき＆2ばいの ちから）
// ============================================================
const ITEM = {
  P: { label: 'P',  color: '#FFB300' },
  S: { label: '🛡', color: '#29B6F6' },
  H: { label: '⚡', color: '#E040FB' },
};
function randomKind() {
  const r = Math.random();
  return r < 0.68 ? 'P' : r < 0.88 ? 'S' : 'H';
}
function dropItem(x, y, kind) {
  G.items.push({ x, y, vy: G.H / 9, r: 18, spin: 0, t: Math.random() * 6, kind });
}
function hyperColor(t) {
  return `hsl(${Math.floor((t * 360 + performance.now() / 4) % 360)},100%,65%)`;
}
function getItem(kind) {
  const s = G.ship;
  s.fx = 0.6;
  if (kind === 'P') {
    if (s.lv < MAX_LV) {
      s.lv++;
      Sound.levelup();
      showWarning(`パワーアップ！\nLv${s.lv} ${POWER[s.lv].name}`, POWER[s.lv].color);
    } else {
      G.score += 500;
      Sound.power();
      addPopup(s.x, s.y - 50, '★', 'MAX ボーナス +500');
    }
  } else if (kind === 'S') {
    s.shield = Math.min(2, s.shield + 1);
    Sound.shield();
    addPopup(s.x, s.y - 50, '🛡', 'バリア！');
  } else if (kind === 'H') {
    s.hyper = HYPER_TIME;
    Sound.hyper();
    showWarning('⚡ ハイパー モード ⚡', '#E040FB');
  }
  explode(s.x, s.y, ITEM[kind].color, 24, 260);
  updateHUD();
}

function loseLife() {
  const s = G.ship;
  G.combo = 0;
  // ハイパー中・むてき時間は ノーダメージ
  if (s.hyper > 0 || s.inv > 0) { updateHUD(); return; }
  if (s.shield > 0) {
    s.shield--; s.inv = 1;
    Sound.guard();
    G.shake = 10;
    addPopup(s.x, s.y - 50, '🛡', 'バリアで セーフ！');
    updateHUD();
    return;
  }
  s.inv = 1.2;
  if (s.lv > 1) {
    s.lv--;
    addPopup(s.x, s.y - 50, '↓', `パワーダウン Lv${s.lv}`);
  }
  G.lives--;
  G.combo = 0;
  G.shake = 16;
  Sound.damage();
  updateHUD();
  if (G.lives <= 0) gameOver();
}

// ============================================================
//  描画
// ============================================================
function draw() {
  const W = G.W, H = G.H;
  ctx.clearRect(0, 0, W, H);

  // シェイク
  let ox = 0, oy = 0;
  if (G.shake > 0) {
    ox = (Math.random() - 0.5) * G.shake;
    oy = (Math.random() - 0.5) * G.shake;
  }
  ctx.save();
  ctx.translate(ox, oy);

  // 背景の星
  for (const st of G.stars) {
    ctx.globalAlpha = 0.3 + st.z * 0.7;
    ctx.fillStyle = '#cfd8ff';
    const r = st.z * 1.8;
    ctx.fillRect(st.x, st.y, r, r);
  }
  ctx.globalAlpha = 1;

  // アイテム
  for (const it of G.items) {
    const c = ITEM[it.kind].color;
    const pulse = 1 + Math.sin(it.t * 8) * 0.08;
    ctx.save();
    ctx.translate(it.x, it.y);
    ctx.scale(pulse, pulse);
    // まわる ひかりの わ
    ctx.rotate(it.spin);
    ctx.strokeStyle = c; ctx.lineWidth = 3;
    ctx.shadowColor = c; ctx.shadowBlur = 18;
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.arc(0, 0, it.r + 5, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.rotate(-it.spin);
    // カプセル
    const g = ctx.createRadialGradient(-5, -6, 2, 0, 0, it.r);
    g.addColorStop(0, '#fff'); g.addColorStop(0.35, c); g.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, it.r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff';
    ctx.font = "700 20px 'Klee One', sans-serif";
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(ITEM[it.kind].label, 0, 1);
    ctx.restore();
  }
  ctx.shadowBlur = 0;

  // 弾（レーザービーム）
  for (const b of G.bullets) {
    const bc = b.color === 'hyper' ? hyperColor(b.x / 400) : b.color;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = b.r;
    ctx.lineCap = 'round';
    ctx.shadowColor = bc; ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - b.vx * 0.012, b.y + 16);
    ctx.stroke();
    ctx.strokeStyle = bc;
    ctx.lineWidth = b.r * 0.6;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - b.vx * 0.012, b.y + 16);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;

  // エネミー（漢字）
  for (const e of G.enemies) drawEnemy(e);

  // プレイヤー機体
  drawShip(G.ship);

  // パーティクル
  for (const p of G.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 読み方ポップアップ
  for (const pu of G.popups) {
    const a = Math.min(1, pu.life / pu.max * 1.4);
    ctx.globalAlpha = a;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.font = "600 30px 'Klee One', sans-serif";
    ctx.shadowColor = '#7C4DFF'; ctx.shadowBlur = 14;
    ctx.fillText(pu.kanji, pu.x, pu.y - 22);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#FFD54F';
    ctx.font = "600 17px 'Klee One', sans-serif";
    ctx.fillText(pu.reading, pu.x, pu.y + 6);
  }
  ctx.globalAlpha = 1;

  ctx.restore();
}

function drawShip(s) {
  const col = s.hyper > 0 ? hyperColor(0) : POWER[s.lv].color;

  // パワーアップの ひかりの わ
  if (s.fx > 0) {
    const k = 1 - s.fx / 0.6;
    ctx.save();
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = col; ctx.lineWidth = 6;
    ctx.shadowColor = col; ctx.shadowBlur = 24;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r + 10 + k * 90, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  // ドローン（Lv4〜）
  if (s.lv >= 4) {
    for (const d of dronePos(s)) {
      ctx.save();
      ctx.shadowColor = col; ctx.shadowBlur = 16;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(d.x, d.y, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(d.x, d.y, 4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  ctx.save();
  ctx.translate(s.x, s.y);
  // むてき時間は てんめつ
  if (s.inv > 0 && s.hyper <= 0 && Math.floor(s.inv * 12) % 2 === 0) ctx.globalAlpha = 0.35;

  // エンジンの炎
  const flame = 14 + Math.random() * 10;
  const grd = ctx.createLinearGradient(0, s.r, 0, s.r + flame + 16);
  grd.addColorStop(0, '#FFD54F');
  grd.addColorStop(0.5, '#FF7043');
  grd.addColorStop(1, 'rgba(255,87,67,0)');
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.moveTo(-8, s.r - 4);
  ctx.lineTo(0, s.r + flame + 14);
  ctx.lineTo(8, s.r - 4);
  ctx.closePath();
  ctx.fill();

  // バリア
  for (let i = 0; i < s.shield; i++) {
    ctx.strokeStyle = 'rgba(41,182,246,0.8)';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#29B6F6'; ctx.shadowBlur = 16;
    ctx.beginPath(); ctx.arc(0, 0, s.r + 12 + i * 7, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
  }
  // ハイパー中の オーラ
  if (s.hyper > 0) {
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.25 + Math.random() * 0.15;
    ctx.beginPath(); ctx.arc(0, 0, s.r + 18, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // つばさ（Lv3〜で ふえる）
  if (s.lv >= 3) {
    ctx.fillStyle = col;
    ctx.shadowColor = col; ctx.shadowBlur = 12;
    const ww = s.lv >= 5 ? 1.7 : 1.4;
    for (const sgn of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sgn * s.r * 0.5, 0);
      ctx.lineTo(sgn * s.r * ww, s.r * 0.15);
      ctx.lineTo(sgn * s.r * ww, s.r * 0.75);
      ctx.lineTo(sgn * s.r * 0.6, s.r * 0.6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowBlur = 0;
  }

  // 機体（シャープな三角）
  ctx.shadowColor = col; ctx.shadowBlur = 14;
  const body = ctx.createLinearGradient(0, -s.r, 0, s.r);
  body.addColorStop(0, '#FFFFFF');
  body.addColorStop(1, col);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -s.r - 6);
  ctx.lineTo(s.r, s.r);
  ctx.lineTo(s.r * 0.4, s.r * 0.5);
  ctx.lineTo(-s.r * 0.4, s.r * 0.5);
  ctx.lineTo(-s.r, s.r);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;

  // コックピット
  ctx.fillStyle = '#7C4DFF';
  ctx.beginPath();
  ctx.ellipse(0, -s.r * 0.1, 6, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawEnemy(e) {
  ctx.save();
  ctx.translate(e.x, e.y);

  const isBig = e.type !== 'normal';
  const ringColor = e.type === 'boss' ? '#FF5252'
                  : e.type === 'mini' ? '#FFD54F' : '#7C4DFF';

  // シールドリング
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = isBig ? 4 : 2;
  ctx.globalAlpha = 0.8;
  ctx.shadowColor = ringColor; ctx.shadowBlur = isBig ? 22 : 12;
  ctx.beginPath();
  ctx.arc(0, 0, e.size / 2 + 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;

  // 漢字
  ctx.fillStyle = e.hitFlash > 0 ? '#fff' : '#E8EAF6';
  ctx.shadowColor = ringColor; ctx.shadowBlur = isBig ? 18 : 8;
  ctx.font = `600 ${e.size}px 'Klee One', sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(e.data.kanji, 0, 2);
  ctx.shadowBlur = 0;

  // HPバー
  if (isBig) {
    const w = e.size * 1.2, h = 8;
    const y = -e.size / 2 - 20;
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(-w/2, y, w, h);
    ctx.fillStyle = ringColor;
    ctx.fillRect(-w/2, y, w * Math.max(0, e.hp / e.maxHp), h);
    // ボスの のこり時間
    if (e.type === 'boss' && e.arrived && !e.fleeing) {
      const sec = Math.ceil(e.limit);
      ctx.fillStyle = sec <= 10 ? '#FF8A80' : '#fff';
      ctx.font = "600 16px 'Klee One', sans-serif";
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`あと ${sec} びょう`, 0, y - 14);
    }
  } else if (e.maxHp > 6) {
    // かたい漢字は 小さなバー
    const w = e.size + 8, y = e.size / 2 + 8;
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(-w/2, y, w, 5);
    ctx.fillStyle = '#B388FF';
    ctx.fillRect(-w/2, y, w * Math.max(0, e.hp / e.maxHp), 5);
  } else if (e.maxHp > 1) {
    // ふつうの漢字は 小さな まるで のこりHP
    const n = e.maxHp, gap = 9;
    const x0 = -(n - 1) * gap / 2, y = e.size / 2 + 10;
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = i < e.hp ? '#B388FF' : 'rgba(255,255,255,0.2)';
      ctx.beginPath(); ctx.arc(x0 + i * gap, y, 3.2, 0, Math.PI * 2); ctx.fill();
    }
  }

  ctx.restore();
}

// ============================================================
//  HUD
// ============================================================
function updateHUD() {
  document.getElementById('hudScore').textContent = G.score;
  document.getElementById('hudLives').textContent =
    '❤'.repeat(Math.max(0, G.lives)) + '🖤'.repeat(Math.max(0, 3 - G.lives));
  const pw = document.getElementById('hudPower');
  if (pw) {
    const s = G.ship;
    pw.textContent = `パワー Lv${s.lv}` + (s.shield ? ' 🛡'.repeat(s.shield) : '');
    pw.style.color = POWER[s.lv].color;
  }
  const comboEl = document.getElementById('hudCombo');
  if (G.combo >= 2) {
    comboEl.textContent = `COMBO ×${G.combo}！`;
    comboEl.classList.add('show');
  } else {
    comboEl.classList.remove('show');
  }
}

// ============================================================
//  メインループ
// ============================================================
function loop(ts) {
  if (!G || !G.running) return;
  const dt = Math.min(0.05, (ts - G.last) / 1000 || 0);
  G.last = ts;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

// ============================================================
//  開始・終了
// ============================================================
function startGame(grade) {
  Sound.init();
  document.body.classList.add('playing');
  showScreen('screen-game');
  resizeCanvas();
  G = newGame(grade);
  initStars();
  updateHUD();
  overlay.innerHTML = '';
  showWarning('スタート！', '#4FC3F7');
  G.last = performance.now();
  requestAnimationFrame(loop);
}

function gameOver() {
  G.running = false;
  document.body.classList.remove('playing');
  Sound.damage();

  // ランク判定
  const sc = G.score;
  let rank = '☆ PILOT', msg = 'よく がんばった！';
  if (sc >= 8000)      { rank = '★★★ CAPTAIN'; msg = 'でんせつの パイロット！'; }
  else if (sc >= 4000) { rank = '★★ ACE';      msg = 'すごい うでまえ！'; }
  else if (sc >= 1500) { rank = '★ FIGHTER';    msg = 'いいちょうし！'; }

  document.getElementById('resultRank').textContent = rank;
  document.getElementById('resultScore').textContent = sc;
  document.getElementById('resultMessage').textContent = msg;
  document.getElementById('resultStats').innerHTML =
    `たおした かんじ：<b>${G.kills}</b> こ<br>` +
    `おぼえた かんじ：<b>${G.learned.size}</b> しゅるい<br>` +
    `さいだい コンボ：<b>${G.bestCombo}</b>`;
  showScreen('screen-result');
}

function quitGame() {
  if (G) G.running = false;
  document.body.classList.remove('playing');
  overlay.innerHTML = '';
  initGradeScreen();
}

// ============================================================
//  学年選択画面
// ============================================================
function initGradeScreen() {
  const grid = document.getElementById('gradeGrid');
  grid.innerHTML = '';
  Object.entries(GRADE_INFO).forEach(([grade, info]) => {
    const btn = document.createElement('button');
    btn.className = 'grade-btn' + (info.available ? '' : ' disabled');
    btn.style.borderColor = info.color;
    btn.innerHTML = `
      <span class="grade-label">${info.label}</span>
      <span class="grade-count">${info.count}字</span>
    `;
    if (info.available) {
      btn.addEventListener('click', () => {
        // フォント読込を待ってから開始（漢字が別フォントで出るのを防ぐ）
        document.fonts.load("600 48px 'Klee One'").then(() => startGame(Number(grade)));
      });
    }
    grid.appendChild(btn);
  });
  showScreen('screen-grade');
}

// ============================================================
//  入力（ドラッグ移動）
// ============================================================
function pointerPos(ev) {
  const rect = canvas.getBoundingClientRect();
  const p = ev.touches ? ev.touches[0] : ev;
  return { x: p.clientX - rect.left, y: p.clientY - rect.top };
}
function onDown(ev) {
  if (!G || !G.running) return;
  Sound.init();
  G.dragging = true;
  const p = pointerPos(ev);
  G.ship.tx = p.x; G.ship.ty = p.y;
  ev.preventDefault();
}
function onMove(ev) {
  if (!G || !G.running || !G.dragging) return;
  const p = pointerPos(ev);
  G.ship.tx = p.x; G.ship.ty = p.y;
  ev.preventDefault();
}
function onUp() { if (G) G.dragging = false; }

canvas.addEventListener('mousedown', onDown);
canvas.addEventListener('mousemove', onMove);
window.addEventListener('mouseup', onUp);
canvas.addEventListener('touchstart', onDown, { passive: false });
canvas.addEventListener('touchmove', onMove, { passive: false });
window.addEventListener('touchend', onUp);

window.addEventListener('resize', resizeCanvas);

// ---- ボタン ----
document.getElementById('quitBtn').addEventListener('click', () => {
  if (confirm('やめますか？')) quitGame();
});
document.getElementById('soundBtn').addEventListener('click', (e) => {
  Sound.on = !Sound.on;
  e.target.textContent = Sound.on ? '🔊' : '🔇';
});
document.getElementById('btnRetry').addEventListener('click', () => startGame(G ? G.grade : 1));
document.getElementById('btnBackToGrade').addEventListener('click', initGradeScreen);

// ---- 起動 ----
initGradeScreen();
if (/[?&]test=1/.test(location.search)) {
  window.__shoot = { get G() { return G; }, start: startGame, getItem, spawnBoss, spawnMiniBoss };
}
