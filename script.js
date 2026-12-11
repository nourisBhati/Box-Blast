(() => {
'use strict';
/* ---------- Config & data ---------- */
const N = 8;
const COLORS = ['#ff5470', '#ff9f45', '#ffd23f', '#3ddc97', '#38bdf8', '#8b7bff', '#f472b6'];
const SHAPES = [
  [[0,0]], [[0,0],[0,1]], [[0,0],[1,0]],
  [[0,0],[0,1],[0,2]], [[0,0],[1,0],[2,0]],
  [[0,0],[0,1],[0,2],[0,3]], [[0,0],[1,0],[2,0],[3,0]],
  [[0,0],[0,1],[0,2],[0,3],[0,4]], [[0,0],[1,0],[2,0],[3,0],[4,0]],
  [[0,0],[0,1],[1,0],[1,1]],
  [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]],
  [[0,0],[1,0],[2,0],[2,1]], [[0,0],[0,1],[0,2],[1,0]], [[0,0],[0,1],[1,1],[2,1]], [[0,2],[1,0],[1,1],[1,2]],
  [[0,1],[1,1],[2,1],[2,0]], [[0,0],[1,0],[1,1],[1,2]], [[0,0],[0,1],[1,0],[2,0]], [[0,0],[0,1],[0,2],[1,2]],
  [[0,0],[0,1],[0,2],[1,1]], [[1,0],[1,1],[1,2],[0,1]], [[0,0],[1,0],[2,0],[1,1]], [[0,1],[1,1],[2,1],[1,0]],
  [[0,0],[0,1],[1,1],[1,2]], [[0,1],[1,0],[1,1],[2,0]], [[0,1],[0,2],[1,0],[1,1]], [[0,0],[1,0],[1,1],[2,1]]
];
const hOf = s => Math.max(...s.map(p => p[0])) + 1;
const wOf = s => Math.max(...s.map(p => p[1])) + 1;
// hardness 0..1: irregular and long shapes are harder to place
const HARD = SHAPES.map(s => Math.min(1, (s.length === wOf(s) * hOf(s) ? 0 : .5) + Math.min(.5, (s.length - 1) / 10)));
const msVal = s => s < 5000 ? Math.floor(s / 500) * 500 : 5000 + Math.floor((s - 5000) / 1000) * 1000;
const nextMs = s => msVal(s) + (s < 5000 ? 500 : 1000);
const $ = id => document.getElementById(id);
const lab = (hi, en) => `${hi}<small>${en}</small>`;

/* ---------- Storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) && v >= 0 && v < 1e9 ? Math.floor(v) : d);

/* ---------- Audio ---------- */
let ac = null, soundOn = store.get('bb_sound', true) !== false;
function initAudio() {
  if (!ac) { try { const A = window.AudioContext || window.webkitAudioContext; if (A) ac = new A(); } catch (_) { ac = null; } }
  if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
}
function tone(f, d = .12, type = 'sine', at = 0, v = .15) {
  if (!soundOn || !ac) return;
  const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + d + .02);
}
// Raag Bhoopali scale (Sa Re Ga Pa Dha) with a tabla-style thump
const R = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 784, 880, 1046.5];
function thump() {
  if (!soundOn || !ac) return;
  const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(75, t + .12);
  g.gain.setValueAtTime(.3, t); g.gain.exponentialRampToValueAtTime(.001, t + .16);
  o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + .2);
}
const sfx = {
  select: () => tone(R[4], .1, 'triangle'),
  place: () => { thump(); tone(R[2], .12, 'triangle', .03, .08); },
  row: () => [2, 3, 4, 5, 7].forEach((n, i) => tone(R[n], .25, 'triangle', i * .06)),
  col: () => [7, 5, 4, 3, 2].forEach((n, i) => tone(R[n], .25, 'triangle', i * .06)),
  combo: () => [2, 3, 5, 7, 8, 10].forEach((n, i) => tone(R[n], .28, 'sine', i * .07, .2)),
  over: () => [4, 3, 2, 1, 0].forEach((n, i) => tone(R[n], .4, 'sine', i * .18, .15))
};
Object.keys(sfx).forEach(k => { const f = sfx[k]; sfx[k] = () => { try { f(); } catch (_) {} }; });

/* ---------- Game logic (no DOM) ---------- */
const Game = {
  grid: [], pieces: [], score: 0, best: num(store.get('bb_best', 0)), combo: 0, comboPts: 0,
  reset() {
    this.grid = Array.from({ length: N }, () => Array(N).fill(null));
    this.score = 0; this.combo = 0; this.comboPts = 0; this.snap = null; this.revived = false; this.undos = 2; this.bombs = 1; this.newPieces();
  },
  canPlace(s, r, c, g = this.grid) {
    return s.every(([dr, dc]) => { const y = r + dr, x = c + dc; return y >= 0 && y < N && x >= 0 && x < N && g[y][x] === null; });
  },
  fits(s) {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (this.canPlace(s, r, c)) return true;
    return false;
  },
  randPiece(d = 0) {
    const w = SHAPES.map((_, i) => (1 - .65 * HARD[i]) * (1 - d) + (.6 + HARD[i]) * d);
    let x = Math.random() * w.reduce((a, b) => a + b, 0), i = 0;
    while (i < w.length - 1 && (x -= w[i]) > 0) i++;
    return { s: SHAPES[i], c: Math.floor(Math.random() * COLORS.length) };
  },
  // 0 until ~1800 points, then ramps up smoothly to 1 at 5000 points
  difficulty() { return Math.max(0, Math.min(1, (this.score - 1800) / 3200)); },
  filled() { return this.grid.reduce((a, r) => a + r.filter(v => v !== null).length, 0); },
  canClear(s) {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (this.canPlace(s, r, c) && this.previewLines(s, r, c).size) return true;
    return false;
  },
  // true if all given shapes can be placed one after another (with line clears in between)
  solvable(shapes) {
    let budget = 4000;
    const step = (g, s, r, c) => {
      const n = g.map(x => x.slice()), rows = [], cols = [];
      s.forEach(([dr, dc]) => { n[r + dr][c + dc] = 0; });
      for (let k = 0; k < N; k++) { if (n[k].every(v => v !== null)) rows.push(k); if (n.every(row => row[k] !== null)) cols.push(k); }
      rows.forEach(y => n[y].fill(null)); cols.forEach(x => n.forEach(row => { row[x] = null; }));
      return n;
    };
    const dfs = (g, rem) => {
      if (!rem.length) return true;
      if (--budget < 0) return false;
      const seen = new Set();
      for (let k = 0; k < rem.length; k++) {
        const key = JSON.stringify(rem[k]); if (seen.has(key)) continue; seen.add(key);
        const rest = rem.filter((_, j) => j !== k);
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++)
          if (this.canPlace(rem[k], r, c, g) && dfs(step(g, rem[k], r, c), rest)) return true;
      }
      return false;
    };
    return dfs(this.grid, shapes);
  },
  newPieces() {
    const d = this.difficulty(), crowded = this.filled() > 38 && d < .8;
    const needSolve = crowded || Math.random() < 1 - d * .75;
    const needClear = crowded || Math.random() < (1 - d) * .7;
    let fallback = null, set;
    for (let t = 0; t < 14; t++) {
      set = [0, 1, 2].map(() => this.randPiece(d));
      if (!set.some(p => this.fits(p.s))) continue;
      fallback = fallback || set;
      if (needSolve && !this.solvable(set.map(p => p.s))) continue;
      if (needClear && !set.some(p => this.canClear(p.s))) continue;
      this.pieces = set; return;
    }
    this.pieces = fallback || set;
  },
  place(i, r, c) {
    this.snapshot(); const lv0 = this.level(), ms0 = msVal(this.score);
    const p = this.pieces[i];
    p.s.forEach(([dr, dc]) => { this.grid[r + dr][c + dc] = p.c; });
    this.pieces[i] = null;
    const rows = [], cols = [];
    for (let k = 0; k < N; k++) {
      if (this.grid[k].every(v => v !== null)) rows.push(k);
      if (this.grid.every(row => row[k] !== null)) cols.push(k);
    }
    const lines = rows.length + cols.length;
    let gain = p.s.length, bonus = 0;
    if (lines) {
      this.combo++;
      bonus = lines * 10 + (lines > 1 ? lines * (lines - 1) * 5 : 0) + (this.combo > 1 ? (this.combo - 1) * 10 : 0);
      this.comboPts += bonus - lines * 10;
    } else this.combo = 0;
    gain += bonus; this.addScore(gain);
    if (this.level() > lv0) this.undos++;
    if (msVal(this.score) > ms0 && msVal(this.score) >= 1000) this.bombs++;
    if (lines >= 3 || (lines && this.combo === 3)) this.bombs++;
    return { milestone: msVal(this.score) > ms0 ? msVal(this.score) : 0, levelUp: this.level() > lv0, rows, cols, lines, gain, cells: p.s.map(([dr, dc]) => [r + dr, c + dc]) };
  },
  clearLines(rows, cols) {
    rows.forEach(r => { for (let c = 0; c < N; c++) this.grid[r][c] = null; });
    cols.forEach(c => { for (let r = 0; r < N; r++) this.grid[r][c] = null; });
  },
  level() { return 1 + Math.floor(this.score / 250); },
  revive() {
    this.revived = true;
    this.grid.map((row, i) => [row.filter(v => v !== null).length, i]).sort((a, b) => b[0] - a[0]).slice(0, 3).forEach(([, i]) => this.grid[i].fill(null));
    this.bombs++; this.snap = null; this.newPieces();
  },
  addScore(n) { this.score += n; if (this.score > this.best) { this.best = this.score; store.set('bb_best', this.best); } },
  snapshot() { this.snap = { grid: this.grid.map(r => r.slice()), pieces: this.pieces.slice(), score: this.score, combo: this.combo, comboPts: this.comboPts, bombs: this.bombs, undos: this.undos }; },
  undo() {
    if (!this.snap || this.undos < 1) return false;
    const s = this.snap; this.grid = s.grid; this.pieces = s.pieces; this.score = s.score; this.combo = s.combo; this.comboPts = s.comboPts;
    this.snap = null; this.bombs = s.bombs; this.undos = s.undos - 1; return true;
  },
  bombCells(r, c) {
    const out = [];
    for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) if (y >= 0 && y < N && x >= 0 && x < N) out.push([y, x]);
    return out;
  },
  isEmpty() { return this.grid.every(row => row.every(v => v === null)); },
  previewLines(s, r, c) {
    const occ = (y, x) => this.grid[y][x] !== null || s.some(([dr, dc]) => r + dr === y && c + dc === x);
    const hit = new Set();
    for (let k = 0; k < N; k++) {
      let rowFull = true, colFull = true;
      for (let j = 0; j < N; j++) { if (!occ(k, j)) rowFull = false; if (!occ(j, k)) colFull = false; }
      if (rowFull) for (let j = 0; j < N; j++) hit.add(k * N + j);
      if (colFull) for (let j = 0; j < N; j++) hit.add(j * N + k);
    }
    return hit;
  },
  isOver() { return this.pieces.every(p => p === null ? true : !this.fits(p.s)) && this.pieces.some(p => p !== null); }
};

/* ---------- UI ---------- */
const boardEl = $('board'), trayEl = $('tray'), slots = [...trayEl.children], popEl = $('pop'), overlay = $('overlay');
const cells = [];
let epoch = 0, fresh = true, gCache = null, bombMode = false, sel = null, busy = false, paused = false, over = false, drag = null;

for (let i = 0; i < N * N; i++) {
  const d = document.createElement('div'); d.className = 'cell'; d.dataset.i = i;
  boardEl.appendChild(d); cells.push(d);
}
const cellAt = (r, c) => cells[r * N + c];
const geom = () => {
  if (gCache) return gCache;
  const a = cells[0].getBoundingClientRect(), b = cells[1].getBoundingClientRect();
  return (gCache = { ox: a.left, oy: a.top, pitch: b.left - a.left, cs: a.width });
};

function paint() {
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const v = Game.grid[r][c], el = cellAt(r, c);
    el.className = 'cell' + (v !== null ? ' f' : '');
    el.style.setProperty('--c', v !== null ? COLORS[v] : '');
  }
}
function clearGhost() { cells.forEach(e => e.classList.remove('g', 'bad', 'will', 'bmb')); }
function showGhost(p, r, c) {
  clearGhost();
  const ok = Game.canPlace(p.s, r, c);
  if (ok) Game.previewLines(p.s, r, c).forEach(k => cells[k].classList.add('will'));
  p.s.forEach(([dr, dc]) => {
    const y = r + dr, x = c + dc;
    if (y >= 0 && y < N && x >= 0 && x < N) cellAt(y, x).classList.add(ok ? 'g' : 'bad');
  });
}
function mkPiece(p, size, gap) {
  const d = document.createElement('div'); d.className = 'piece';
  d.style.gridTemplateColumns = `repeat(${wOf(p.s)},${size}px)`;
  d.style.gridTemplateRows = `repeat(${hOf(p.s)},${size}px)`;
  d.style.gap = gap + 'px';
  p.s.forEach(([r, c]) => {
    const b = document.createElement('div'); b.className = 'blk';
    b.style.gridArea = `${r + 1}/${c + 1}`; b.style.setProperty('--c', COLORS[p.c]); d.appendChild(b);
  });
  return d;
}
function renderTray() {
  const g = geom(), size = Math.max(10, Math.floor(g.cs * .55));
  slots.forEach((s, i) => {
    s.classList.toggle('sel', sel === i); s.classList.remove('lift');
    const p = Game.pieces[i];
    if (!p) { s.replaceChildren(); return; }
    const el = mkPiece(p, size, 2);
    if (fresh) el.classList.add('rise');
    if (!Game.fits(p.s)) el.classList.add('dim');
    s.replaceChildren(el);
  });
  fresh = false;
}
function tween(el, to, prefix = '') {
  const from = parseInt(el.dataset.v || '0', 10), id = (el._id = (el._id || 0) + 1), t0 = performance.now();
  el.dataset.v = to;
  (function f(t) {
    if (el._id !== id) return;
    const k = Math.min(1, (t - t0) / 400);
    el.textContent = prefix + Math.round(from + (to - from) * k);
    if (k < 1) requestAnimationFrame(f);
  })(t0);
}
function updateHud() {
  tween($('score'), Game.score); $('best').textContent = Game.best;
  $('combo').textContent = 'x' + Game.combo; $('comboPts').textContent = '+' + Game.comboPts + ' pts';
  $('lvl').textContent = Game.level(); $('goal').textContent = '→ ' + nextMs(Game.score);
  $('undoN').textContent = Game.undos; $('bombN').textContent = Game.bombs;
  $('btnUndo').disabled = !Game.snap || Game.undos < 1 || busy || over;
  $('btnBomb').disabled = (Game.bombs < 1 && !bombMode) || busy || over;
  $('btnBomb').classList.toggle('on', bombMode);
}
function popup(main, gain) {
  popEl.innerHTML = main + (gain ? `<small>+${gain}</small>` : '');
  popEl.classList.remove('go'); void popEl.offsetWidth; popEl.classList.add('go');
}

/* ---------- Effects & power-ups ---------- */
// runs fn later, but never after a restart/undo made it outdated
function later(fn, ms) {
  const e = epoch;
  setTimeout(() => { if (e !== epoch) return; try { fn(); } catch (_) { busy = false; } }, ms);
}
function buzz(ms) { try { if (soundOn && navigator.vibrate) navigator.vibrate(ms); } catch (_) {} }
function shake(on) {
  if (!on) return;
  const w = boardEl.parentElement; w.classList.remove('shake'); void w.offsetWidth; w.classList.add('shake');
}
function sparks(idx) {
  const wrap = boardEl.parentElement, wr = wrap.getBoundingClientRect();
  idx.forEach(k => {
    const v = Game.grid[Math.floor(k / N)][k % N]; if (v === null) return;
    const b = cells[k].getBoundingClientRect();
    for (let j = 0; j < 3; j++) {
      const s = document.createElement('i'), a = Math.random() * 6.28, d = 30 + Math.random() * 50;
      s.className = 'spark';
      s.style.cssText = `left:${b.left - wr.left + b.width / 2}px;top:${b.top - wr.top + b.height / 2}px;--c:${COLORS[v]};--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d}px`;
      wrap.appendChild(s); setTimeout(() => s.remove(), 650);
    }
  });
}
function undo() {
  if (busy || over || paused) return;
  if (Game.undo()) { epoch++; sel = null; paint(); updateHud(); renderTray(); sfx.select(); popup('Undo'); }
}
function toggleBomb() {
  if (busy || over || paused || (!bombMode && Game.bombs < 1)) return;
  bombMode = !bombMode; sel = null; clearGhost();
  slots.forEach(s => s.classList.remove('sel')); boardEl.classList.toggle('bomb', bombMode);
  if (bombMode) popup('Tap a spot'); updateHud();
}
function detonate(r, c) {
  const t = Game.bombCells(r, c).filter(([y, x]) => Game.grid[y][x] !== null);
  if (!t.length) return;
  busy = true; bombMode = false; boardEl.classList.remove('bomb');
  Game.bombs--; Game.snap = null; Game.addScore(t.length);
  const idx = t.map(([y, x]) => y * N + x);
  sparks(idx); shake(true); buzz(50); sfx.row(); clearGhost();
  idx.forEach(k => cells[k].classList.add('clr'));
  updateHud();
  later(() => { t.forEach(([y, x]) => { Game.grid[y][x] = null; }); paint(); busy = false; renderTray(); updateHud(); }, 380);
}

/* ---------- Turn flow ---------- */
function select(i) { sel = sel === i ? null : i; if (sel !== null) sfx.select(); clearGhost(); slots.forEach((s, k) => s.classList.toggle('sel', sel === k)); }

function place(i, r, c) {
  if (busy || over || paused || !Game.pieces[i] || !Game.canPlace(Game.pieces[i].s, r, c)) return;
  busy = true; clearGhost();
  const res = Game.place(i, r, c);
  sel = null; paint();
  res.cells.forEach(([y, x]) => cellAt(y, x).classList.add('new'));
  sfx.place(); buzz(12); updateHud(); renderTray();
  if (res.lines) bumpStat('lines', res.lines);
  if (res.levelUp) later(() => { popup('LEVEL UP!<small>Level ' + Game.level() + ' · +1 Undo</small>'); sfx.combo(); updateHud(); }, res.lines ? 900 : 0);
  if (res.milestone >= 1000) later(() => { popup('🏆 ' + res.milestone + '!<small>Milestone · +1 Bomb</small>'); sfx.combo(); buzz(60); updateHud(); }, (res.lines ? 900 : 0) + (res.levelUp ? 1100 : 0));
  if (res.lines) {
    const hit = new Set();
    res.rows.forEach(y => { for (let x = 0; x < N; x++) hit.add(y * N + x); });
    res.cols.forEach(x => { for (let y = 0; y < N; y++) hit.add(y * N + x); });
    hit.forEach(k => cells[k].classList.add('clr'));
    sparks([...hit]); shake(res.lines >= 2 || Game.combo >= 2); buzz(40);
    if (res.rows.length) sfx.row(); if (res.cols.length) sfx.col();
    const txt = Game.combo >= 3 ? `COMBO x${Game.combo}!` : Game.combo === 2 ? 'COMBO x2!' : ['GREAT!', 'AMAZING!', 'EXCELLENT!'][Math.min(res.lines, 3) - 1];
    popup(txt, res.gain);
    if (Game.combo >= 2 || res.lines >= 3) setTimeout(sfx.combo, 200);
    later(() => {
      Game.clearLines(res.rows, res.cols); paint();
      if (Game.isEmpty()) { Game.addScore(100); popup('PERFECT!', 100); sfx.combo(); buzz(80); }
      updateHud(); finishTurn();
    }, 380);
  } else finishTurn();
}
function finishTurn() {
  if (Game.pieces.every(p => p === null)) { Game.newPieces(); fresh = true; }
  renderTray(); busy = false; updateHud();
  if (Game.isOver()) endGame();
}
function endGame() {
  over = true; sfx.over();
  { const st = stats(); st.games++; st.total += Game.score; store.set('bb_stats', st); }
  $('revive').hidden = Game.revived;
  $('finalScore').textContent = Game.score;
  $('finalBest').textContent = (Game.score >= Game.best && Game.score > 0 ? 'New best score! ' : '') + 'Best: ' + Game.best;
  later(() => openModal('m-over'), 500);
}
function newGame() {
  epoch++; Game.reset(); fresh = true; bombMode = false; boardEl.classList.remove('bomb'); sel = null; busy = false; over = false; paused = false;
  boardEl.classList.remove('dim'); closeModals();
  $('score').dataset.v = 0; paint(); updateHud(); renderTray();
}

/* ---------- Drag & click ---------- */
function targetFor(px, py, p, touch) {
  const g = geom(), w = wOf(p.s) * g.pitch - (g.pitch - g.cs), h = hOf(p.s) * g.pitch - (g.pitch - g.cs);
  const fx = px - w / 2, fy = touch ? py - h - 50 : py - h / 2;
  return { fx, fy, w, h, r: Math.round((fy - g.oy) / g.pitch), c: Math.round((fx - g.ox) / g.pitch), g };
}
function cancelDrag() {
  document.querySelectorAll('.float').forEach(el => el.remove());
  slots.forEach(s => s.classList.remove('lift'));
  clearGhost();
  if (drag) { try { drag.slot.releasePointerCapture(drag.pid); } catch (_) {} }
  drag = null;
}
const ends = [];
slots.forEach((slot, i) => {
  slot.addEventListener('pointerdown', e => {
    if (drag) cancelDrag();
    if (!e.isPrimary || busy || paused || over || !Game.pieces[i]) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault(); initAudio(); gCache = null;
    if (bombMode) { bombMode = false; boardEl.classList.remove('bomb'); updateHud(); }
    try { slot.setPointerCapture(e.pointerId); } catch (_) {}
    drag = { i, slot, pid: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, touch: e.pointerType !== 'mouse', el: null };
  });
  slot.addEventListener('pointermove', e => {
    if (!drag || drag.i !== i || e.pointerId !== drag.pid) return;
    const p = Game.pieces[i];
    if (!p || busy || paused || over) return cancelDrag();
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
      drag.moved = true; sel = i; sfx.select();
      slots.forEach((s, k) => s.classList.toggle('sel', k === i));
      const g = geom(); drag.el = mkPiece(p, g.cs, g.pitch - g.cs); drag.el.classList.add('float');
      document.body.appendChild(drag.el); slot.classList.add('lift');
    }
    const t = targetFor(e.clientX, e.clientY, p, drag.touch);
    drag.el.style.transform = `translate(${t.fx}px,${t.fy}px)`; drag.el.style.left = '0';
    showGhost(p, t.r, t.c);
  });
  const end = e => {
    if (!drag || drag.i !== i || e.pointerId !== drag.pid) return;
    const d = drag, p = Game.pieces[i], ok = e.type === 'pointerup';
    cancelDrag();
    if (d.moved) {
      if (ok && p && !busy && !paused && !over) {
        const t = targetFor(e.clientX, e.clientY, p, d.touch);
        if (Game.canPlace(p.s, t.r, t.c)) return place(i, t.r, t.c);
      }
      sel = null; slots.forEach(s => s.classList.remove('sel'));
    } else if (ok) select(i);
  };
  ends[i] = end;
  slot.addEventListener('pointerup', end); slot.addEventListener('pointercancel', end);
  slot.addEventListener('lostpointercapture', e => { if (drag && drag.i === i && e.pointerId === drag.pid) cancelDrag(); });
});
['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, e => { if (drag && e.pointerId === drag.pid) ends[drag.i](e); }));
const boardCell = e => { const el = e.target.closest('.cell'); if (!el) return null; const k = +el.dataset.i; return [Math.floor(k / N), k % N]; };
boardEl.addEventListener('pointermove', e => {
  if (bombMode && !busy && e.pointerType === 'mouse') {
    clearGhost(); const t = boardCell(e);
    if (t) Game.bombCells(t[0], t[1]).forEach(([y, x]) => cellAt(y, x).classList.add('bmb'));
    return;
  }
  if (sel === null || drag || busy || paused || over || e.pointerType !== 'mouse') return;
  const t = boardCell(e), p = Game.pieces[sel]; if (!t || !p) return;
  showGhost(p, t[0] - (hOf(p.s) >> 1), t[1] - (wOf(p.s) >> 1));
});
boardEl.addEventListener('pointerleave', () => { if (!drag) clearGhost(); });
boardEl.addEventListener('click', e => {
  if (bombMode && !busy && !paused && !over) { const b = boardCell(e); if (b) detonate(b[0], b[1]); return; }
  if (sel === null || busy || paused || over) return;
  const t = boardCell(e), p = Game.pieces[sel]; if (!t || !p) return;
  const r = t[0] - (hOf(p.s) >> 1), c = t[1] - (wOf(p.s) >> 1);
  if (Game.canPlace(p.s, r, c)) place(sel, r, c); else { clearGhost(); showGhost(p, r, c); setTimeout(clearGhost, 250); }
});
document.addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { passive: false });

/* ---------- Stats, daily streak, rewarded ads ---------- */
const stats = () => { const s = store.get('bb_stats', null) || {}; return { games: num(s.games), lines: num(s.lines), total: num(s.total) }; };
function bumpStat(k, n) { const s = stats(); s[k] += n; store.set('bb_stats', s); }
function dailyCheck() {
  const today = new Date().toDateString(), last = String(store.get('bb_day', ''));
  if (last === today) return 0;
  const yest = new Date(Date.now() - 864e5).toDateString();
  const st = last === yest ? num(store.get('bb_streak', 0)) + 1 : 1;
  store.set('bb_day', today); store.set('bb_streak', st); return st;
}
// To earn real money, set AD_CONFIG.show to your ad SDK's rewarded-ad call.
// It must call done() only after the player has watched the ad.
const AD_CONFIG = { show: null };
let adTimer = null;
function showRewarded(done, fail) {
  let settled = false;
  const finish = () => { if (settled) return; settled = true; clearInterval(adTimer); closeModals(); done(); };
  const abort = () => { if (settled) return; settled = true; clearInterval(adTimer); if (fail) fail(); };
  if (AD_CONFIG.show) { try { AD_CONFIG.show(finish, abort); } catch (_) { abort(); } return; }
  let n = 3; $('adT').textContent = n; openModal('m-ad'); clearInterval(adTimer);
  adTimer = setInterval(() => { n--; $('adT').textContent = n; if (n <= 0) finish(); }, 1000);
}
function revive() {
  if (!over || Game.revived) return;
  showRewarded(() => {
    if (!over) return;
    epoch++; Game.revive(); over = false; busy = false; fresh = true;
    paint(); renderTray(); updateHud(); popup('Revived!');
  }, () => openModal('m-over'));
}

/* ---------- Modals & settings ---------- */
function closeModals() { overlay.hidden = true; document.querySelectorAll('.modal').forEach(m => m.classList.remove('show')); }
function openModal(id) {
  cancelDrag(); document.querySelectorAll('.modal').forEach(m => m.classList.toggle('show', m.id === id)); overlay.hidden = false; }
function setPause(v) {
  if (over) return;
  paused = v; boardEl.classList.toggle('dim', v); $('btnPause').innerHTML = v ? lab('▶', 'Resume') : lab('❚❚', 'Pause');
  if (v) openModal('m-pause'); else closeModals();
}
function setSound(v) {
  soundOn = v; store.set('bb_sound', v); initAudio();
  $('btnSound').innerHTML = v ? lab('🔊', 'Sound') : lab('🔇', 'Muted');
  $('setSound').textContent = 'Sound: ' + (v ? 'ON' : 'OFF');
  if (v) sfx.select();
}
function setTheme(t) {
  document.documentElement.dataset.theme = t; store.set('bb_theme', t);
  $('setTheme').textContent = 'Theme: ' + (t === 'dark' ? 'Dark' : 'Light');
  document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#0e1530' : '#eef2ff';
}
$('btnSettings').onclick = () => {
  if (over) return;
  const s = stats(); $('stats').textContent = `Games ${s.games} · Lines ${s.lines} · Total ${s.total} · Streak ${num(store.get('bb_streak', 0))} day(s)`;
  openModal('m-settings');
};
$('btnRestart').onclick = () => openModal('m-confirm');
$('revive').onclick = revive; $('btnUndo').onclick = undo; $('btnBomb').onclick = toggleBomb;
$('btnPause').onclick = () => setPause(!paused);
$('btnSound').onclick = () => setSound(!soundOn);
$('setSound').onclick = () => setSound(!soundOn);
$('setTheme').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('confirmYes').onclick = newGame; $('again').onclick = newGame; $('resume').onclick = () => setPause(false);
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { if (paused) openModal('m-pause'); else closeModals(); });
document.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openModal(b.dataset.open));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !overlay.hidden && !over) { paused ? openModal('m-pause') : closeModals(); } });
window.addEventListener('resize', () => { gCache = null; if (!drag) renderTray(); });

/* ---------- Safety nets ---------- */
window.addEventListener('blur', cancelDrag);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  cancelDrag();
  if (!over && !paused && !busy && overlay.hidden) setPause(true);
});
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('dragstart', e => e.preventDefault());
window.addEventListener('error', () => { cancelDrag(); busy = false; try { paint(); renderTray(); updateHud(); } catch (_) {} });
window.addEventListener('unhandledrejection', () => { busy = false; });

/* ---------- Init ---------- */
setTheme(store.get('bb_theme', 'dark') === 'light' ? 'light' : 'dark'); setSound(soundOn);
newGame();
const streak = dailyCheck();
if (streak) { Game.bombs++; Game.undos++; updateHud(); $('streakN').textContent = streak; openModal('m-daily'); }
else if (!store.get('bb_seen', false)) openModal('m-help');
store.set('bb_seen', true);
})();
