/* ============================================================
   TANK DEFENSE — Protect the Eagle
   A Battle City style game: defend your base (the Eagle) from
   waves of enemy tanks inside a walled arena.
   ============================================================ */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const TILE = 48;
const COLS = 13;
const ROWS = 13;
const W = COLS * TILE;
const H = ROWS * TILE;
canvas.width = W;
canvas.height = H;

// Tile types
const T_EMPTY = 0, T_BRICK = 1, T_STEEL = 2, T_WATER = 3;

// Directions: 0=up 1=right 2=down 3=left
const DIRX = [0, 1, 0, -1];
const DIRY = [-1, 0, 1, 0];

// Balance
const PLAYER_SPEED = 150;   // px/s
const BULLET_SPEED = 380;   // px/s
const MAX_ON_FIELD = 4;     // enemies alive at once
const MAX_WAVES = 4;        // clear this many to win

// Map legend: . empty  # brick  % steel  ~ water
const MAP = [
  ".#....%....#.",
  ".#.#.....#.#.",
  "....#...#....",
  ".%...%...%...",
  "~##~....~##~.",
  "....#...#....",
  "#..~..%..~..#",
  "....#...#....",
  "~##~....~##~.",
  ".%...%...%...",
  "....#...#....",
  ".#.#.....#.#.",
  "............."
];

// ---- Game state ---------------------------------------------------
let grid = [];
let time = 0;
let player = null;
let enemies = [];
let bullets = [];
let particles = [];
let eagle = null;

let score = 0;
let wave = 0;
let spawnQueue = 0;
let spawnTimer = 0;
let pendingNextWave = 0;
let waveBanner = 0;

let state = 'menu'; // menu | playing | paused | gameover | victory

// ---- DOM refs ------------------------------------------------------
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlaySub = document.getElementById('overlaySub');
const elScore = document.getElementById('score');
const elWave = document.getElementById('wave');
const elLives = document.getElementById('lives');
const startBtn = document.getElementById('startBtn');

function showOverlay(t, s) {
  overlayTitle.textContent = t;
  overlaySub.textContent = s || '';
  overlay.classList.remove('hidden');
}
function hideOverlay() { overlay.classList.add('hidden'); }

// ---- Map -----------------------------------------------------------
function charToTile(ch) {
  if (ch === '#') return T_BRICK;
  if (ch === '%') return T_STEEL;
  if (ch === '~') return T_WATER;
  return T_EMPTY;
}

function buildMap() {
  grid = [];
  for (let r = 0; r < ROWS; r++) {
    const row = [];
    const src = (MAP[r] || '').slice(0, COLS).padEnd(COLS, '.');
    for (let c = 0; c < COLS; c++) row.push(charToTile(src[c]));
    grid.push(row);
  }
  // Eagle sits at bottom-center, guarded by bricks on three sides
  eagle = { x: 6 * TILE, y: 12 * TILE, alive: true };
  grid[11][6] = T_BRICK; // above
  grid[12][5] = T_BRICK; // left
  grid[12][7] = T_BRICK; // right
}

function isBlocking(t) { return t === T_BRICK || t === T_STEEL || t === T_WATER; }

// ---- Tanks ---------------------------------------------------------
function makeTank(team, col, row, type) {
  const t = {
    team, type, x: col * TILE, y: row * TILE, dir: team === 'player' ? 0 : 2,
    speed: PLAYER_SPEED, body: '#4caf50', turret: '#2e7d32', track: '#1b5e20',
    cd: 0, alive: true, invuln: 0, respawnTimer: 0, hp: 1, points: 0, ai: 0
  };
  if (team === 'enemy') {
    if (type === 'basic') { t.speed = 90;  t.body = '#b23c3c'; t.turret = '#7f2a2a'; t.track = '#4a1515'; t.hp = 1; t.points = 100; }
    else if (type === 'fast') { t.speed = 170; t.body = '#5c6bc0'; t.turret = '#3949ab'; t.track = '#1a237e'; t.hp = 1; t.points = 200; }
    else { t.speed = 70; t.body = '#455a64'; t.turret = '#263238'; t.track = '#102027'; t.hp = 2; t.points = 300; }
    t.ai = 0.2 + Math.random() * 0.6;
  }
  return t;
}

function rectsOverlap(a, b) {
  return a.x < b.x + TILE && a.x + TILE > b.x && a.y < b.y + TILE && a.y + TILE > b.y;
}

function canMove(x, y) {
  const m = 2;
  const l = x + m, t = y + m, r = x + TILE - m, b = y + TILE - m;
  if (l < 0 || t < 0 || r > W || b > H) return false;
  const c0 = Math.floor(l / TILE), c1 = Math.floor((r - 1) / TILE);
  const r0 = Math.floor(t / TILE), r1 = Math.floor((b - 1) / TILE);
  for (let rr = r0; rr <= r1; rr++)
    for (let cc = c0; cc <= c1; cc++)
      if (isBlocking(grid[rr][cc])) return false;
  return true;
}

function othersFor(t) {
  const list = [];
  if (player && player.alive && player !== t) list.push(player);
  for (const e of enemies) if (e.alive && e !== t) list.push(e);
  return list;
}

function tryMove(t, dx, dy) {
  const ox = t.x, oy = t.y;
  t.x += dx; t.y += dy;
  if (!canMove(t.x, t.y) || anyOverlap(t, othersFor(t))) {
    t.x = ox; t.y = oy;
    return false;
  }
  return true;
}

function anyOverlap(t, list) {
  for (const o of list) if (rectsOverlap(t, o)) return true;
  return false;
}

// ---- Bullets -------------------------------------------------------
function countBullets(owner) {
  return bullets.filter(b => b.alive && b.owner === owner).length;
}

function fire(owner, tank) {
  if (countBullets(owner) > 0) return;
  const cx = tank.x + TILE / 2 + DIRX[tank.dir] * (TILE / 2 - 4);
  const cy = tank.y + TILE / 2 + DIRY[tank.dir] * (TILE / 2 - 4);
  bullets.push({ x: cx, y: cy, dir: tank.dir, speed: BULLET_SPEED, owner, alive: true });
  sound('shoot');
}

function pointInTank(b, t) {
  return b.x > t.x + 4 && b.x < t.x + TILE - 4 && b.y > t.y + 4 && b.y < t.y + TILE - 4;
}

function hitTankAt(b) {
  if (b.owner === 'player') {
    for (const e of enemies)
      if (e.alive && e.invuln <= 0 && pointInTank(b, e)) return e;
  } else if (player && player.alive && player.invuln <= 0 && pointInTank(b, player)) {
    return player;
  }
  return null;
}

function updateBullets(dt) {
  for (const b of bullets) {
    if (!b.alive) continue;
    b.x += DIRX[b.dir] * b.speed * dt;
    b.y += DIRY[b.dir] * b.speed * dt;
    if (b.x < 0 || b.x > W || b.y < 0 || b.y > H) { b.alive = false; continue; }

    const col = Math.floor(b.x / TILE), row = Math.floor(b.y / TILE);

    if (eagle && eagle.alive && b.x >= eagle.x && b.x < eagle.x + TILE &&
        b.y >= eagle.y && b.y < eagle.y + TILE) {
      b.alive = false;
      destroyEagle();
      continue;
    }

    const t = grid[row][col];
    if (t === T_BRICK) { grid[row][col] = T_EMPTY; b.alive = false; brickPuff(col, row); sound('break'); continue; }
    if (t === T_STEEL) { b.alive = false; spark(col, row); sound('hit'); continue; }
    if (t === T_WATER) { b.alive = false; continue; }

    const hit = hitTankAt(b);
    if (hit) { b.alive = false; damageTank(hit, b.owner); }
  }
  bullets = bullets.filter(b => b.alive);
}

// ---- Damage / scoring ----------------------------------------------
function damageTank(tank, from) {
  explode(tank.x + TILE / 2, tank.y + TILE / 2, true);
  if (tank === player) {
    sound('boom');
    player.alive = false;
    player.lives--;
    updateHUD();
    if (player.lives <= 0) gameover('Out of lives.');
    else player.respawnTimer = 1.5;
  } else {
    tank.hp--;
    if (tank.hp <= 0) {
      sound('boom');
      tank.alive = false;
      score += tank.points;
      updateHUD();
      enemies = enemies.filter(e => e.alive);
      checkWave();
    } else {
      sound('hit');
    }
  }
}

function destroyEagle() {
  eagle.alive = false;
  explode(eagle.x + TILE / 2, eagle.y + TILE / 2, true);
  sound('over');
  gameover('The Eagle has fallen.');
}

function checkWave() {
  if (spawnQueue === 0 && enemies.length === 0 && state === 'playing') {
    if (wave >= MAX_WAVES) {
      state = 'victory';
      showOverlay('VICTORY!', 'The Eagle survived ' + MAX_WAVES + ' waves. Click to play again.');
      sound('over');
    } else {
      pendingNextWave = 2.2;
    }
  }
}

function gameover(msg) {
  state = 'gameover';
  showOverlay('GAME OVER', msg + ' Click to try again.');
}

// ---- Enemy AI -------------------------------------------------------
function nextFreeSpawn() {
  const pts = [{ c: 0, r: 0 }, { c: 6, r: 0 }, { c: 12, r: 0 }];
  for (const p of pts) {
    if (grid[p.r][p.c] !== T_EMPTY) continue;
    if (!anyTankAt(p.c, p.r)) return { col: p.c, row: p.r };
  }
  return null;
}
function anyTankAt(col, row) {
  const rect = { x: col * TILE, y: row * TILE };
  if (player && player.alive && rectsOverlap(rect, player)) return true;
  for (const e of enemies) if (e.alive && rectsOverlap(rect, e)) return true;
  return false;
}

function spawnEnemy() {
  const pt = nextFreeSpawn();
  if (!pt) return false;
  const pool = ['basic', 'basic'];
  if (wave >= 2) pool.push('fast');
  if (wave >= 3) pool.push('armor');
  const type = pool[Math.floor(Math.random() * pool.length)];
  enemies.push(makeTank('enemy', pt.col, pt.row, type));
  return true;
}

function pickDir(e) {
  let tgt = null;
  if (eagle && eagle.alive && Math.random() < 0.7)
    tgt = { x: eagle.x + TILE / 2, y: eagle.y + TILE / 2 };
  else if (player && player.alive)
    tgt = { x: player.x + TILE / 2, y: player.y + TILE / 2 };
  if (!tgt) return e.dir;

  const cx = e.x + TILE / 2, cy = e.y + TILE / 2;
  const cur = Math.abs(cx - tgt.x) + Math.abs(cy - tgt.y);
  let best = e.dir, bestScore = -Infinity;

  for (let d = 0; d < 4; d++) {
    const nx = cx + DIRX[d] * TILE, ny = cy + DIRY[d] * TILE;
    const nc = Math.floor(nx / TILE), nr = Math.floor(ny / TILE);
    if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
    if (isBlocking(grid[nr][nc])) continue;
    const nxt = Math.abs(nx - tgt.x) + Math.abs(ny - tgt.y);
    let s = cur - nxt + Math.random() * 0.4;
    if (d === e.dir) s += 0.2;
    if (s > bestScore) { bestScore = s; best = d; }
  }
  return best;
}

function frontShootable(e) {
  const cc = Math.floor((e.x + TILE / 2) / TILE), rr = Math.floor((e.y + TILE / 2) / TILE);
  const dx = DIRX[e.dir], dy = DIRY[e.dir];
  for (let i = 1; i <= 5; i++) {
    const c = cc + dx * i, r = rr + dy * i;
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return false;
    const t = grid[r][c];
    if (t === T_BRICK || t === T_STEEL) return true;
    if (t === T_WATER) return false;
    if (player && player.alive &&
        Math.floor((player.x + TILE / 2) / TILE) === c && Math.floor((player.y + TILE / 2) / TILE) === r) return true;
    if (eagle && eagle.alive && Math.floor(eagle.x / TILE) === c && Math.floor(eagle.y / TILE) === r) return true;
  }
  return false;
}

function updateEnemy(e, dt) {
  if (!e.alive) return;
  e.ai -= dt;
  if (e.ai <= 0) { e.dir = pickDir(e); e.ai = 0.35 + Math.random() * 0.65; }
  e.cd -= dt;
  if (e.cd <= 0) {
    if (frontShootable(e)) { fire(e, e); e.cd = 1.1 + Math.random() * 1.3; }
    else e.cd = 0.3;
  }
  const d = DIRX[e.dir], v = DIRY[e.dir];
  if (!tryMove(e, d * e.speed * dt, v * e.speed * dt)) e.ai = 0;
}

// ---- Player --------------------------------------------------------
const keys = {};
document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['arrowup','arrowdown','arrowleft','arrowright',' ','w','a','s','d','p','r'].includes(k)) e.preventDefault();
  keys[k] = true;
  if (k === 'p') {
    if (state === 'playing') { state = 'paused'; showOverlay('PAUSED', 'Press P to resume'); }
    else if (state === 'paused') { state = 'playing'; hideOverlay(); }
  }
  if (k === 'r' && state !== 'menu') initGame();
});
document.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

function updatePlayer(dt) {
  if (!player.alive) {
    if (player.respawnTimer > 0) {
      player.respawnTimer -= dt;
      if (player.respawnTimer <= 0) {
        player.x = 0; player.y = 12 * TILE; player.dir = 0;
        player.alive = true; player.invuln = 2; player.cd = 0;
      }
    }
    return;
  }
  player.invuln = Math.max(0, player.invuln - dt);

  const up = keys['w'] || keys['arrowup'];
  const down = keys['s'] || keys['arrowdown'];
  const left = keys['a'] || keys['arrowleft'];
  const right = keys['d'] || keys['arrowright'];

  let dx = 0, dy = 0;
  if (up) { dy = -1; player.dir = 0; }
  else if (down) { dy = 1; player.dir = 2; }
  else if (left) { dx = -1; player.dir = 3; }
  else if (right) { dx = 1; player.dir = 1; }
  if (dx || dy) tryMove(player, dx * player.speed * dt, dy * player.speed * dt);

  player.cd -= dt;
  if (keys[' '] && player.cd <= 0) { fire('player', player); player.cd = 0.4; }
}

// ---- Waves ---------------------------------------------------------
function enemiesPerWave() { return 4 + wave; }

function startWave() {
  wave++;
  spawnQueue = enemiesPerWave();
  spawnTimer = 0.8;
  waveBanner = 1.8;
  updateHUD();
}

function updateWave(dt) {
  if (pendingNextWave > 0) {
    pendingNextWave -= dt;
    if (pendingNextWave <= 0) startWave();
  }
  spawnTimer -= dt;
  if (spawnQueue > 0 && enemies.length < MAX_ON_FIELD && spawnTimer <= 0) {
    if (spawnEnemy()) { spawnQueue--; spawnTimer = 0.8; }
  }
}

// ---- Particles -----------------------------------------------------
function explode(x, y, big) {
  const n = big ? 34 : 16;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 220;
    particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.4 + Math.random() * 0.4, max: 0.8, color: '#f8a13c', size: 3 + Math.random() * 3, type: 'spark' });
  }
  particles.push({ x, y, vx: 0, vy: 0, life: 0.5, max: 0.5, color: '#ffe066', size: 22, type: 'boom' });
  particles.push({ x, y, vx: 0, vy: 0, life: 0.6, max: 0.6, color: '#444', size: 14, type: 'smoke' });
}
function brickPuff(col, row) {
  const x = col * TILE + TILE / 2, y = row * TILE + TILE / 2;
  for (let i = 0; i < 8; i++) {
    const a = Math.random() * Math.PI * 2;
    particles.push({ x, y, vx: Math.cos(a) * 70, vy: Math.sin(a) * 70, life: 0.3, max: 0.3, color: '#b5651d', size: 4, type: 'spark' });
  }
}
function spark(col, row) {
  const x = col * TILE + TILE / 2, y = row * TILE + TILE / 2;
  for (let i = 0; i < 6; i++) {
    particles.push({ x, y, vx: (Math.random() - .5) * 120, vy: (Math.random() - .5) * 120, life: 0.25, max: 0.25, color: '#fff', size: 2.5, type: 'spark' });
  }
}
function updateParticles(dt) {
  for (const p of particles) {
    p.life -= dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.type === 'spark') { p.vx *= 0.9; p.vy *= 0.9; }
  }
  particles = particles.filter(p => p.life > 0);
}

// ---- Sound (WebAudio, procedural) ----------------------------------
let actx = null;
function initAudio() {
  if (actx) return;
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
}
function tone(freq, dur, type, vol, slide) {
  if (!actx) return;
  try {
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, actx.currentTime);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, actx.currentTime + dur);
    g.gain.setValueAtTime(vol, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + dur);
    o.connect(g); g.connect(actx.destination);
    o.start(); o.stop(actx.currentTime + dur);
  } catch (e) {}
}
function sound(name) {
  switch (name) {
    case 'shoot': tone(180, 0.08, 'square', 0.05, 90); break;
    case 'break': tone(220, 0.1, 'sawtooth', 0.06, 120); break;
    case 'hit': tone(400, 0.05, 'triangle', 0.08, 200); break;
    case 'boom': tone(120, 0.4, 'sawtooth', 0.15, 30); break;
    case 'over': tone(220, 0.5, 'sawtooth', 0.12, 55); setTimeout(() => tone(180, 0.6, 'sawtooth', 0.12, 40), 200); break;
  }
}

// ---- Drawing -------------------------------------------------------
function drawTank(t, invuln) {
  if (invuln && Math.floor(time * 10) % 2 === 0) ctx.globalAlpha = 0.35;
  const x = t.x, y = t.y, s = TILE;
  ctx.fillStyle = t.track;
  ctx.fillRect(x + 2, y + 4, 5, s - 8);
  ctx.fillRect(x + s - 7, y + 4, 5, s - 8);
  ctx.fillStyle = t.body;
  ctx.fillRect(x + 7, y + 7, s - 14, s - 14);
  ctx.fillStyle = t.turret;
  ctx.beginPath();
  ctx.arc(x + s / 2, y + s / 2, s / 2 - 9, 0, Math.PI * 2);
  ctx.fill();
  const bx = x + s / 2, by = y + s / 2, bl = 16, bwd = 6;
  if (t.dir === 0) ctx.fillRect(bx - bwd / 2, by - bl, bwd, bl);
  else if (t.dir === 2) ctx.fillRect(bx - bwd / 2, by, bwd, bl);
  else if (t.dir === 3) ctx.fillRect(bx - bl, by - bwd / 2, bl, bwd);
  else ctx.fillRect(bx, by - bwd / 2, bl, bwd);
  ctx.globalAlpha = 1;
}

function drawTile(c, r, t) {
  const x = c * TILE, y = r * TILE;
  if (t === T_BRICK) {
    ctx.fillStyle = '#b5651d';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = '#c77b2a';
    ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 4);
    ctx.fillStyle = '#8a4a15';
    ctx.fillRect(x, y, TILE, 3); ctx.fillRect(x, y, 3, TILE);
    ctx.fillRect(x + TILE / 2, y, 3, TILE);
    ctx.fillRect(x, y + TILE / 2, TILE, 3);
    ctx.fillRect(x + TILE / 4, y + TILE / 2, 3, TILE / 2);
    ctx.fillRect(x + 3 * TILE / 4, y, 3, TILE / 2);
  } else if (t === T_STEEL) {
    const g = ctx.createLinearGradient(x, y, x, y + TILE);
    g.addColorStop(0, '#7f8c9b'); g.addColorStop(1, '#4b5563');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(x + 4, y + 4, TILE - 8, TILE - 8);
  } else if (t === T_WATER) {
    ctx.fillStyle = '#1f5f9f';
    ctx.fillRect(x, y, TILE, TILE);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 2;
    const off = Math.floor(time * 30 + c * 7) % (TILE + 8);
    for (let yy = -4; yy < TILE; yy += 8) {
      ctx.beginPath();
      ctx.moveTo(x + ((yy + off) % (TILE + 8)) - 4, y + yy + 2);
      ctx.lineTo(x + ((yy + off) % (TILE + 8)) + 6, y + yy + 2);
      ctx.stroke();
    }
  }
}

function drawEagle() {
  if (!eagle.alive) return;
  const x = eagle.x, y = eagle.y;
  const cx = x + TILE / 2;

  // Red base like the Albanian flag
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(x + 4, y + 4, TILE - 8, TILE - 8);
  ctx.strokeStyle = '#8a0b20';
  ctx.strokeRect(x + 4.5, y + 4.5, TILE - 9, TILE - 9);

  ctx.fillStyle = '#0a0a0a';

  // Central body + tail (tapering down)
  ctx.beginPath();
  ctx.moveTo(cx, y + 9);
  ctx.lineTo(cx + 7, y + 13);
  ctx.lineTo(cx + 5, y + 26);
  ctx.lineTo(cx, y + 40); // tail tip
  ctx.lineTo(cx - 5, y + 26);
  ctx.lineTo(cx - 7, y + 13);
  ctx.closePath();
  ctx.fill();

  // Left wing sweeping up and out
  ctx.beginPath();
  ctx.moveTo(cx - 6, y + 15);
  ctx.lineTo(cx - 20, y + 8);
  ctx.lineTo(cx - 25, y + 13);
  ctx.lineTo(cx - 14, y + 18);
  ctx.lineTo(cx - 27, y + 23);
  ctx.lineTo(cx - 21, y + 28);
  ctx.lineTo(cx - 8, y + 23);
  ctx.closePath();
  ctx.fill();

  // Right wing (mirror)
  ctx.beginPath();
  ctx.moveTo(cx + 6, y + 15);
  ctx.lineTo(cx + 20, y + 8);
  ctx.lineTo(cx + 25, y + 13);
  ctx.lineTo(cx + 14, y + 18);
  ctx.lineTo(cx + 27, y + 23);
  ctx.lineTo(cx + 21, y + 28);
  ctx.lineTo(cx + 8, y + 23);
  ctx.closePath();
  ctx.fill();

  // Left head + outward beak
  ctx.beginPath();
  ctx.arc(cx - 7, y + 11, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - 10, y + 9);
  ctx.lineTo(cx - 15, y + 6);
  ctx.lineTo(cx - 10, y + 12);
  ctx.closePath();
  ctx.fill();

  // Right head + outward beak
  ctx.beginPath();
  ctx.arc(cx + 7, y + 11, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + 10, y + 9);
  ctx.lineTo(cx + 15, y + 6);
  ctx.lineTo(cx + 10, y + 12);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fff';
  ctx.font = 'bold 8px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('EAGLE', cx, y + TILE - 6);
}

function drawParticles() {
  for (const p of particles) {
    const k = Math.max(0, p.life / p.max);
    ctx.globalAlpha = k;
    if (p.type === 'boom') {
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 - k) + 2, 0, Math.PI * 2); ctx.fill();
    } else if (p.type === 'smoke') {
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * k + 2, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
  }
  ctx.globalAlpha = 1;
}

function drawBanner() {
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, H / 2 - 34, W, 68);
  ctx.fillStyle = '#f0883e';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('WAVE ' + wave, W / 2, H / 2 + 12);
}

function draw() {
  ctx.fillStyle = '#0b0e12';
  ctx.fillRect(0, 0, W, H);
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      if (grid[r][c] !== T_EMPTY) drawTile(c, r, grid[r][c]);

  drawEagle();
  if (player && player.alive) drawTank(player, player.invuln > 0);
  for (const e of enemies) if (e.alive) drawTank(e, false);

  ctx.fillStyle = '#ffe066';
  for (const b of bullets) {
    if (!b.alive) continue;
    ctx.fillRect(b.x - 2, b.y - 2, 4, 4);
  }
  drawParticles();
  if (waveBanner > 0 && state === 'playing') drawBanner();
}

// ---- HUD / init ----------------------------------------------------
function updateHUD() {
  elScore.textContent = score;
  elWave.textContent = wave;
  elLives.textContent = player ? Math.max(0, player.lives) : 0;
}

function initGame() {
  buildMap();
  player = makeTank('player', 0, 12, 'basic');
  player.lives = 3;
  enemies = [];
  bullets = [];
  particles = [];
  score = 0;
  wave = 0;
  spawnQueue = 0;
  pendingNextWave = 0;
  waveBanner = 0;
  startWave();
  updateHUD();
  hideOverlay();
  state = 'playing';
}

// ---- Main loop -----------------------------------------------------
function update(dt) {
  updateWave(dt);
  if (player) updatePlayer(dt);
  for (const e of enemies) updateEnemy(e, dt);
  updateBullets(dt);
  updateParticles(dt);
  if (waveBanner > 0) waveBanner -= dt;
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  if (state === 'playing') update(dt);
  draw();
  requestAnimationFrame(loop);
}

startBtn.addEventListener('click', () => { initAudio(); initGame(); });
overlay.addEventListener('click', () => {
  initAudio();
  if (state === 'gameover' || state === 'victory') initGame();
});

// Initial state — build the arena so it renders behind the overlay
buildMap();
showOverlay('READY', 'Protect the Eagle from the tanks. Press Start.');
requestAnimationFrame(loop);