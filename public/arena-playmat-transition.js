import {PLAYMATS, normalizePlaymat} from './arena-playmats.js';

// Only a change of actual turn owns the table. Combat priority and the
// selected seat in solo practice are deliberately independent of this.
export function playmatState(game) {
  const {matchId, status, turn, turnNumber} = game;
  const id = status === 'playing' || status === 'finished'
    ? normalizePlaymat(game.players[turn]?.playmat) : 'classic';
  return {matchId, status, turn, turnNumber, id};
}

export function shouldSweep(before, next) {
  return !!before && before.matchId === next.matchId && next.status === 'playing' &&
    next.id !== before.id && (before.status === 'setup' ||
      (before.status === 'playing' && before.turn !== next.turn && next.turnNumber === before.turnNumber + 1));
}

// Landscape zoom, horizontal/vertical alignment and portrait focal point.
const framing = {
  'gohan-storm': [1.40, .49, 1, .10],
  'gohan-strike': [1.22, .47, 1, .95],
  'buu-candy': [1.105, .96, .77, .08],
  'eternal-rivals': [1.36, .5, 1, .20],
  'shenrons-dream': [1.26, .42, 1, .76],
  'super-saiyan-2': [1.15, .08, 1, .77],
  'gt-rivals': [1.06, .5, .85, .5],
};

function surfaceSize(layer) {
  const {width, height} = layer.getBoundingClientRect();
  const ratio = Math.min(devicePixelRatio || 1, 2, 2200 / Math.max(width, height));
  return {w:Math.round(width * ratio), h:Math.round(height * ratio)};
}

function printMat(image, id, w, h) {
  if (!image) return null; // Classic is already painted underneath.
  const face = document.createElement('canvas');
  face.width = w;
  face.height = h;
  const ctx = face.getContext('2d');
  const [zoom, x, y, focus] = framing[id] || [1, .5, .5, .5];
  const wide = w / h > 1.42;
  // Keep the attacking Gohan's eyes above the phase strip on phones.
  const closeUp = id === 'gohan-strike' ? 1.18 : 1;
  const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight) * (wide ? zoom : closeUp);
  const width = image.naturalWidth * scale, height = image.naturalHeight * scale;
  ctx.drawImage(image, (w - width) * (wide ? x : focus), (h - height) * y, width, height);
  // Give the hands, counter text and central card rows the contrast of the stock surface.
  const shade = ctx.createLinearGradient(0, 0, w, 0);
  for (const [position, alpha] of [[0,.14],[.14,.08],[.31,.5],[.68,.5],[.86,.08],[1,.15]])
    shade.addColorStop(position, `rgba(6,9,22,${alpha})`);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  const hand = ctx.createLinearGradient(0, 0, 0, h);
  hand.addColorStop(0, '#04091a33');
  hand.addColorStop(.28, 'transparent');
  hand.addColorStop(.68, '#06091818');
  hand.addColorStop(1, '#080c1777');
  ctx.fillStyle = hand;
  ctx.fillRect(0, 0, w, h);
  return face;
}

// Slice a point-up hexagon from corner to corner. The leading edge is a
// pastel flash followed by the new print. Adjacent cells join at the end.
const half = Math.sqrt(3) / 2;
const corners = [[-half,.5],[-half,-.5],[0,-1],[half,-.5],[half,.5],[0,1]];
function tile(path, x, y, r, progress) {
  if (progress <= 0) return;
  const amount = Math.min(3, progress * 3);
  const whole = Math.floor(amount);
  const fraction = amount - whole;
  const point = (index, direction) => {
    const a = corners[(6 + index) % 6], b = corners[(6 + index + direction) % 6];
    path.lineTo(x + r * (a[0] + (b[0] - a[0]) * fraction), y + r * (a[1] + (b[1] - a[1]) * fraction));
  };
  path.moveTo(x + r * corners[0][0], y + r * corners[0][1]);
  for (let i = 1; i <= whole; i++) path.lineTo(x + r * corners[i][0], y + r * corners[i][1]);
  if (fraction) { point(whole, 1); point(-whole, -1); }
  for (let i = whole; i > 0; i--) path.lineTo(x + r * corners[6-i][0], y + r * corners[6-i][1]);
  path.closePath();
}

function makeSweep(ctx, from, to, mine) {
  const {width:w, height:h} = ctx.canvas;
  const r = Math.min(w / 15, h / 10), pitch = 2 * half * r;
  const cells = [];
  for (let row = 0; row * 1.5 * r <= h + r; row++) {
    for (let x = (row % 2) * pitch / 2; x <= w + r; x += pitch) {
      const y = row * 1.5 * r;
      const wave = .46 * x/w + .54 * (1 - y/h);
      const stagger = .065 * Math.sin(27 * row + x / r * 14);
      cells.push({x, y, start:Math.max(0, Math.min(.54, (mine ? wave : 1-wave) * .5 + stagger))});
    }
  }
  const glint = ctx.createLinearGradient(0, 0, w, 0);
  for (const [pos, color] of [[0,'#ffd5e9'],[.32,'#c2cbff'],[.58,'#b9efff'],[.8,'#c2ffe2'],[1,'#fff6aa']])
    glint.addColorStop(pos, color);
  return time => {
    ctx.clearRect(0, 0, w, h);
    if (from) ctx.drawImage(from, 0, 0);
    const flare = new Path2D(), print = new Path2D();
    for (const {x, y, start} of cells) {
      const t = time - start;
      const size = r * (.9 + .13 * Math.min(1, Math.max(0, (t - .27) / .17)));
      if (t < .36) tile(flare, x, y, Math.min(.91 * r, size), t / .15);
      tile(print, x, y, size, (t - .145) / .20);
    }
    ctx.fillStyle = glint;
    ctx.fill(flare);
    ctx.save();
    ctx.clip(print);
    if (to) ctx.drawImage(to, 0, 0);
    else ctx.clearRect(0, 0, w, h);
    ctx.restore();
  };
}

export function setupTurnPlaymat(board) {
  const layer = document.createElement('div'), canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!board || !ctx) return {reset() {}, sync() {}};
  layer.className = 'turn-playmat';
  layer.setAttribute('aria-hidden', 'true');
  layer.hidden = true;
  layer.append(canvas);
  board.prepend(layer);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const cache = new Map();
  let previous, target, frame, current = 'classic', activeImage = null;

  function load(id) {
    if (id === 'classic') return Promise.resolve(null);
    if (!cache.has(id)) {
      const image = new Image();
      image.src = PLAYMATS.find(mat => mat.id === id).src;
      const request = image.decode().then(() => image).catch(() => {
        // A transient transfer failure falls back to Classic for this turn.
        // Allow a new request next turn without evicting a newer match's load.
        if (cache.get(id) === request) cache.delete(id);
        return null;
      });
      cache.set(id, request);
    }
    return cache.get(id);
  }

  function show(id, image, sweep = false, mine = false) {
    cancelAnimationFrame(frame);
    delete layer.dataset.sweeping;
    const oldId = current, oldImage = activeImage;
    current = id;
    activeImage = image;
    const finish = () => {
      delete layer.dataset.sweeping;
      if (!image) {
        layer.hidden = true;
        canvas.width = canvas.height = 0;
        delete board.dataset.playmat;
      } else {
        ctx.drawImage(next, 0, 0);
      }
    };
    if (!sweep && !image) return finish();
    board.dataset.playmat = id;
    layer.hidden = false;
    const {w, h} = surfaceSize(layer);
    if (!w || !h) return;
    canvas.width = w;
    canvas.height = h;
    const next = printMat(image, id, w, h);
    if (!sweep || oldId === id || reduce.matches || document.hidden) return finish();
    const split = board.querySelector('.player-field.opponent')?.getBoundingClientRect().bottom;
    if (split) layer.style.setProperty('--split', `${split - layer.getBoundingClientRect().top}px`);
    const draw = makeSweep(ctx, printMat(oldImage, oldId, w, h), next, mine);
    layer.dataset.sweeping = mine ? 'self' : 'opponent';
    const start = performance.now() + 110;
    draw(0);
    function tick(now) {
      const progress = (now - start) / 770;
      if (progress >= 1 || reduce.matches || document.hidden) return finish();
      if (progress > 0) draw(progress);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  new ResizeObserver(() => {
    // Loading/sizing cards or rotating a phone must never replay a turn.
    if (layer.hidden) return;
    const {w, h} = surfaceSize(layer);
    if (w && h && (w !== canvas.width || h !== canvas.height)) show(current, activeImage);
  }).observe(layer);

  function reset() {
    target = previous = null;
    cache.clear();
    show('classic', null);
  }

  function sync(game, seat, matchup) {
    const state = playmatState(game);
    if (previous && state.matchId !== previous.matchId) reset();
    if (!previous || state.status === 'setup') {
      for (const player of game.players) load(normalizePlaymat(player?.playmat));
    }
    const sweep = shouldSweep(previous, state);
    previous = state;
    if (target?.id === state.id && target.turnNumber === state.turnNumber) return;
    target = state;
    const ready = load(state.id);
    // Begin underneath the turn title, after the opening coin flip. A stale
    // decode or delayed matchup callback must never replace a newer print.
    matchup.after(async () => {
      const image = await ready;
      if (target !== state) return;
      const id = image ? state.id : 'classic';
      if (id !== current) show(id, image, sweep, game.turn === seat);
    });
  }
  return {reset, sync};
}
