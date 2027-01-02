import {setArenaBackImage} from './arena-card-back.js?v=20270102-accessories';
import {isLandscapeCard} from './cards/card-view.js';
import {cardData, cardRules} from './card-rules.js?v=20261231-expanded-rules';
import { animateMasteryEffect, syncMasteryEffect, resetMasteryEffects } from './arena-mastery-effects.js?v=20270102-accessories';

// Present only confirmed actions. A fresh connection or a practice seat change
// starts at the current version and never replays a previous private draw.
const byId = id => document.getElementById(id);
const ownHandCard = (owner, uid) => document.querySelector(`#hand [data-card="${CSS.escape(owner + ':hand:' + uid)}"]`);
const arrivalDuration = 255, flipDuration = 240, landingDuration = 280;
const normalHold = 800, artworkWait = 4000;
const draws = new Set();
const afterDraws = [];
export function afterTableDraws(run) {
  if (draws.size) afterDraws.push(run);
  else run();
}
let lastVersion = -1, viewingSeat = -1, matchId, hadEffects, centerJob;
let noticeTimer, slide, activity, queuedAttack, noticeFrame, noticeVersion = -1;
let viewportFrame = 0;

function visibleViewport() {
  const view = globalThis.visualViewport;
  return {left:view?.offsetLeft || 0, top:view?.offsetTop || 0, width:view?.width || innerWidth, height:view?.height || innerHeight};
}

function resizeDraw() {
  if (!centerJob?.recenter || viewportFrame) return;
  viewportFrame = requestAnimationFrame(() => {
    viewportFrame = 0;
    centerJob?.recenter?.();
  });
}
globalThis.addEventListener?.('resize', resizeDraw);
globalThis.visualViewport?.addEventListener('resize', resizeDraw);

function alignNotice() {
  noticeFrame = null;
  const notice = byId('arena-effect-notice');
  if (notice.hidden) return;
  const mat = document.querySelector('.shared-playmat').getBoundingClientRect();
  const view = visibleViewport();
  const top = Math.max(mat.top, view.top);
  const bottom = Math.min(mat.bottom, view.top + view.height);
  const sensei = document.querySelector('#board .player-field:not(.opponent) .sensei-pile .pile-open')?.getBoundingClientRect();
  const visibility = bottom <= top || !mat.width ? 'hidden' : '';
  notice.style.visibility = visibility;
  notice.style.setProperty('--notice-x', Math.max(mat.left, view.left) + 'px');
  notice.style.setProperty('--notice-y', top + 'px');
  notice.style.setProperty('--mat-width', mat.width + 'px');

  // The local Sensei moves as either player adds or removes cards. Follow
  // that slot, keeping the handle reachable when only part of the mat fits.
  const tab = byId('open-attack-table');
  if (!tab) return;
  const drawer = byId('attack-table-drawer');
  const right = document.documentElement.clientWidth - Math.min(mat.right, view.left + view.width);
  tab.style.visibility = visibility;
  tab.style.setProperty('--mat-width', mat.width + 'px');
  tab.style.setProperty('--pat-right', right + 'px');
  tab.style.setProperty('--pat-top', top + 'px');
  tab.style.setProperty('--pat-end', bottom + 'px');
  tab.style.setProperty('--pat-y', (sensei ? sensei.top + sensei.height / 2 : bottom) + 'px');
  drawer.style.setProperty('--pat-right', right + 'px');
  drawer.style.setProperty('--pat-bottom', (document.documentElement.clientHeight - bottom) + 'px');
}
function repositionNotice() {
  if (!noticeFrame && !byId('arena-effect-notice').hidden) noticeFrame = requestAnimationFrame(alignNotice);
}
for (const target of [globalThis, globalThis.visualViewport]) {
  target?.addEventListener?.('resize', repositionNotice);
  target?.addEventListener?.('scroll', repositionNotice, {passive:true});
}
const matObserver = globalThis.ResizeObserver && new ResizeObserver(repositionNotice);
function mountNotice() {
  const notice = byId('arena-effect-notice');
  if (!notice.hidden) return;
  // Start orange for each viewer, then retain the most recent actor's color.
  notice.dataset.side = 'self';
  notice.hidden = false;
  alignNotice();
  matObserver?.observe(document.querySelector('.shared-playmat'));
  // A late-loading account menu can shift the whole mat without resizing it.
  const header = document.querySelector('.site-header');
  if (header) matObserver?.observe(header, {box:'border-box'});
  notice.showPopover?.();
}
// A delayed reveal also enters the top layer. Keep the activity strip over
// its dimmer without restarting the slide or repeating the announcement.
document.addEventListener('beforetoggle', event => {
  if (event.target.id !== 'arena-play-reveal' || event.newState !== 'open') return;
  queueMicrotask(() => {
    const notice = byId('arena-effect-notice');
    if (!activity || notice.hidden) return;
    notice.hidePopover?.();
    notice.showPopover?.();
  });
}, true);

function collapseNotice() {
  clearTimeout(noticeTimer);
  slide?.cancel();
  slide = activity = null;
  const notice = byId('arena-effect-notice');
  notice.toggleAttribute('data-open', false);
  for (const field of ['player','title','detail']) byId('arena-effect-' + field).textContent = '';
  const art = byId('arena-effect-art');
  art.hidden = true;
  art.removeAttribute('src');
}
function showNotice(event, player, title, detail, image = '', card = null) {
  // Delayed draws can leave the presentation queue after a newer play.
  if (event.version <= noticeVersion) return;
  noticeVersion = event.version;
  const notice = byId('arena-effect-notice'), art = byId('arena-effect-art');
  slide?.cancel();
  activity = card;
  notice.dataset.side = event.owner === viewingSeat ? 'self' : 'opponent';
  notice.toggleAttribute('data-open', true);
  byId('arena-effect-player').textContent = player;
  byId('arena-effect-title').textContent = title;
  byId('arena-effect-detail').textContent = detail || '';
  art.classList.toggle('arena-landscape-thumb', isLandscapeCard(image));
  art.hidden = !image;
  if (image) art.src = image; else art.removeAttribute('src');
  clearTimeout(noticeTimer);
  alignNotice();
  const duration = card ? 3800 : detail ? 3100 : 2100;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const out = {translate:'calc(-1 * var(--panel-width)) 0', clipPath:'inset(0 0 0 var(--panel-width))'};
    const inside = {translate:'0 0', clipPath:'inset(0 0 0 0)'};
    slide = notice.animate?.([
      {...out, easing:'ease-out'}, {...inside, offset:250/duration},
      {...inside, offset:1-200/duration, easing:'ease-in'}, out
    ], {duration, fill:'both'});
  }
  noticeTimer = setTimeout(collapseNotice, duration);
}
function removeDrawCard(state, job) {
  job.done = true;
  clearTimeout(job.revealTimer); clearTimeout(job.landTimer); clearTimeout(job.finishTimer);
  job.ghost?.remove(); job.sound?.cancel();
  if (job.uid) ownHandCard(state.owner, job.uid)?.classList.remove('arena-draw-pending');
  if (centerJob === job) centerJob = null;
}
function clearDraw(state) {
  for (const job of state.jobs) if (!job.done) removeDrawCard(state, job);
  draws.delete(state);
  if (!draws.size) {
    const layer = byId('arena-draw-layer');
    layer.hidePopover?.();
    layer.hidden = true;
    for (const run of afterDraws.splice(0)) queueMicrotask(run);
  }
}
function clearEffects() {
  for (const state of draws) clearDraw(state);
  resetMasteryEffects();
  queuedAttack = null;
  collapseNotice();
}
export function resetTableEffects() {
  clearEffects(); lastVersion = noticeVersion = -1; viewingSeat = -1;
  matObserver?.disconnect();
  const notice = byId('arena-effect-notice');
  notice.hidePopover?.();
  notice.hidden = true;
}
function syncHand() {
  for (const state of draws) {
    if (!state.mine || state.reduced) continue;
    for (const job of state.jobs) {
      if (job.done) continue;
      const card = ownHandCard(state.owner, job.uid);
      if (card) card.classList.add('arena-draw-pending');
      else finishCard(state, job);
    }
  }
}
function finishCard(state, job) {
  if (!draws.has(state) || job.done) return;
  removeDrawCard(state, job);
  if (state.jobs.every(card => card.done)) clearDraw(state);
  startNextDraw();
}

// Only one card reveals at the center. A slow first face keeps a three-card draw in order.
function startNextDraw() {
  if (centerJob || document.hidden) return;
  for (const state of draws) {
    if (!state.ready) return;
    const job = state.jobs.find(card => !card.started && !card.done);
    if (!job) continue;
    job.started = true; centerJob = job;
    flyCard(state, job);
    return;
  }
}
function leaveCenter(job) {
  if (centerJob !== job) return;
  centerJob = null;
  startNextDraw();
}
function drawArtwork(card) {
  const src = card?.querySelector('img')?.getAttribute('src');
  if (!src) return null;
  const image = new Image();
  image.alt = ''; image.referrerPolicy = 'no-referrer';
  if (card.dataset.orientation === 'landscape' || card.dataset.orientation === 'sideways') image.className = 'landscape';
  return new Promise(resolve => {
    image.onload = async () => {
      try { await image.decode?.(); resolve(image); }
      catch { resolve(null); }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

// Project offscreen deck/hand positions onto the nearest visible edge. The
// board stays where the player scrolled, including when watching the other seat.
function endpoint(rect, w, towardHand, mine, view) {
  const limit = (value, size, margin) => Math.min(size - margin, Math.max(margin, value));
  return {
    x: view.left + limit(rect ? rect.left + rect.width / 2 - view.left : view.width / 2, view.width, w / 2 + 2),
    y: view.top + limit(rect ? rect.top + rect.height / 2 - view.top : towardHand === mine ? view.height : 0,
      view.height, w * .7 + 2),
    width:w
  };
}
function transform(point, width, angle = 0) {
  return `translate3d(${point.x}px,${point.y}px,0) translate(-50%,-50%) rotate(${angle}deg) scale(${point.width / width})`;
}
function flyCard(state, job) {
  if (!draws.has(state) || job.done || document.hidden) return;
  job.sound = state.sound?.('draw');
  if (state.reduced) {
    job.landTimer = setTimeout(() => leaveCenter(job), 125);
    job.finishTimer = setTimeout(() => finishCard(state, job), 300);
    return;
  }
  const deck = document.querySelector(`[data-owner="${state.owner}"][data-zone="deck"] .pile > .card.back`);
  const deckRect = deck?.getBoundingClientRect();
  const handCard = job.uid && ownHandCard(state.owner, job.uid);
  if (state.mine && !handCard) { finishCard(state, job); return; }
  // Show the face wide while reading it. A field card turns back into the portrait fan.
  const sideways = handCard?.dataset.orientation === 'sideways';
  const angle = sideways || handCard?.dataset.orientation === 'landscape' ? 90 : 0;
  const landingAngle = sideways ? 0 : angle;
  const ghost = document.createElement('div'), turn = document.createElement('div');
  ghost.className = 'arena-draw-card'; turn.className = 'arena-draw-turn';
  const reverse = document.createElement('img');
  reverse.className = 'arena-draw-back'; reverse.alt = ''; setArenaBackImage(reverse, state.cardBack);
  turn.append(reverse); ghost.append(turn);
  job.ghost = ghost;
  byId('arena-draw-layer').append(ghost);
  let width, center, centered;
  job.recenter = () => {
    const view = visibleViewport();
    width = Math.min(state.mine ? 300 : 176, view.width * .60, view.height * .46);
    center = {x:view.left + view.width / 2, y:view.top + view.height * (state.mine ? .48 : .40), width};
    centered = transform(center, width, angle);
    ghost.style.width = width + 'px';
    ghost.style.transform = centered;
  };
  job.recenter();
  const started = performance.now(), start = endpoint(deckRect, deckRect?.width || 56, false, state.mine, visibleViewport());
  ghost.animate([
    {transform:transform(start, width, -5)},
    {transform:transform({...center, width:width * 1.025}, width, angle + 2), offset:.82},
    {transform:centered}
  ], {duration:arrivalDuration, easing:'cubic-bezier(.18,.7,.28,1)'});
  // Re-measure the destination when the card leaves the center in case the table scrolled.
  function land() {
    if (centerJob !== job) return;
    const target = state.mine ? ownHandCard(state.owner, job.uid) : byId('arena-hand-count-' + state.owner);
    const rect = target?.getBoundingClientRect();
    const shortEdge = landingAngle ? rect?.height : rect?.width;
    const end = endpoint(rect, state.mine ? shortEdge || 56 : 21, true, state.mine, visibleViewport());
    // A large hand can scroll past this card. Land at the visible edge of its fan.
    if (state.mine && rect) {
      const fan = byId('hand').getBoundingClientRect();
      const half = end.width * (landingAngle ? .7 : .5);
      end.x = Math.max(fan.left + half, Math.min(fan.right - half, end.x));
    }
    const landing = transform(end, width, state.mine ? landingAngle : -4);
    ghost.style.transform = landing;
    ghost.animate([
      {transform:centered, opacity:1},
      {transform:landing, opacity:state.mine ? 1 : .25}
    ], {duration:landingDuration, easing:'cubic-bezier(.4,0,.35,1)', fill:'forwards'});
    job.finishTimer = setTimeout(() => finishCard(state, job), landingDuration);
    leaveCenter(job);
  }
  // A missing face can never hold up the hand. All faces in one draw load concurrently.
  job.landTimer = setTimeout(land, job.art ? Math.max(normalHold, state.artDeadline - started) : normalHold);
  if (!job.art) return;
  job.revealTimer = setTimeout(async () => {
    const image = await job.art;
    if (centerJob !== job || !turn.isConnected) return;
    let displayTime = 0;
    if (image) {
      const face = document.createElement('span');
      face.className = 'arena-draw-face'; face.append(image); turn.append(face);
      turn.style.transform = 'rotateY(180deg)';
      turn.animate([
        {transform:'rotateY(0deg) scale(1)'},
        {transform:'rotateY(155deg) scale(1.065)', offset:.72},
        {transform:'rotateY(180deg) scale(1)'}
      ], {duration:flipDuration, easing:'ease-out'});
      displayTime = flipDuration + 350;
    }
    clearTimeout(job.landTimer);
    job.landTimer = setTimeout(land, Math.max(displayTime, normalHold - (performance.now() - started)));
  }, arrivalDuration);
}

// Resolve identity only from a face-up card in a public area. Neither the
// owner's private hand nor an unredacted Masked attack is a public source.
const publicAreas = ['mp','mastery','sensei','noncombat','drills','allies','dragonballs','location','combat','discard','removed'];
function publicSource(game, owner, uid) {
  const player = game.players[owner];
  if (!uid || !player || (game.pendingAttack?.masked && game.pendingAttack.uid === uid)) return;
  for (const zone of publicAreas) {
    const card = zone === 'mp' ? player.personalities?.[player.level-1]
      : zone === 'mastery' || zone === 'sensei' ? player[zone]
      : player.zones[zone]?.find(c => c.uid === uid);
    if (card?.uid === uid && !card.faceDown && !card.masked) return card;
  }
}

function cardActivity(game, previous, cardImage, revealed) {
  const play = game.lastPlay, effect = game.lastTableEffect, triggers = game.lastTriggers;
  const version = Math.max(play?.version || 0, triggers?.version || 0, effect?.version || 0);
  if (version <= previous || version > game.version || version === game.undonePlayVersion) return;
  const power = effect?.version === version && effect.type === 'mastery' && !effect.triggered &&
    publicAreas.includes(effect.sourceType);
  const announce = (owner, verb, card, name, detail) => {
    if (!game.players[owner] || !card || card.faceDown || card.masked || !name ||
        (card.zone && !publicAreas.includes(card.zone))) return;
    const who = owner === viewingSeat ? 'You' : game.players[owner].name;
    const summary = (detail || cardRules(card) || cardData(card).type || '').replace(/\s+/g, ' ').trim();
    showNotice({owner,version}, who + ' ' + verb, name, summary, cardImage(card), {owner,uid:card.uid});
  };
  // A play can also pay a cost and trigger other cards in one server update.
  // Keep the played card prominent and use its actual result when available.
  if (play?.version === version && publicAreas.includes(play.to)) {
    const card = publicSource(game, play.owner, play.uid);
    if (card) {
      const cue = play.cue;
      const detail = cue ? [cue.label, cue.detail].filter(Boolean).join(' · ')
        : power && effect.sourceUid === play.uid ? effect.detail?.replace(/^Used power\.\s*/, '') : '';
      return announce(play.owner, play.from === 'hand' ? 'played' : 'used', card, card.name, detail);
    }
  }
  // Trigger snapshots are produced by the server only for public sources,
  // even if the source left play or the main event became a draw.
  if (triggers?.version === version) {
    const trigger = triggers.notices.at(-1);
    if (trigger) return announce(trigger.owner, 'triggered', trigger.source, trigger.sourceName, trigger.detail);
  }
  if (power) {
    // Level changes can replace a Personality in the same action. Use its
    // snapshot only when the turn queue already verified the public face.
    const card = publicSource(game, effect.owner, effect.sourceUid) ||
      (revealed?.has(effect.sourceUid) && {name:effect.sourceName, image:effect.sourceImage});
    announce(effect.owner, 'used', card, card?.name, effect.detail?.replace(/^Used power\.\s*/, ''));
  }
}

// The hand is already rendered, but entry effects may hold presentation for
// several seconds. Reserve the exact incoming cards before the first paint.
export function captureTableEffect(game, seat, sound, cardImage, revealed) {
  if (game.status !== 'playing' && game.status !== 'setup') {
    resetTableEffects();
    return;
  }
  const event = game.lastTableEffect;
  const cleared = hadEffects && !event && !game.lastTriggers;
  hadEffects = !!(event || game.lastTriggers);
  if (viewingSeat !== seat || matchId !== game.matchId || lastVersion < 0 || game.version < lastVersion) {
    resetTableEffects(); viewingSeat = seat; matchId = game.matchId;
    lastVersion = noticeVersion = game.version;
    mountNotice();
    return;
  }
  if (matObserver) repositionNotice();
  const previous = lastVersion, fresh = event && event.version > previous;
  lastVersion = Math.max(lastVersion, game.version);
  if (document.hidden || game.status !== 'playing') { clearEffects(); return; }
  if (cleared) clearEffects();
  if (activity && (game.undonePlayVersion === noticeVersion ||
      (activity.uid && !publicSource(game, activity.owner, activity.uid)))) collapseNotice();
  if (queuedAttack && (game.undonePlayVersion === queuedAttack.version ||
      !publicSource(game, queuedAttack.owner, queuedAttack.uid))) queuedAttack = null;
  const play = game.lastPlay;
  const delayed = play?.cue?.kind === 'attack' && play.version > previous;
  if (!delayed) cardActivity(game, previous, cardImage, revealed);
  const effect = captureEvent(game, seat, sound, cardImage, revealed, fresh);
  if (!delayed) return effect;
  // Entry powers can take longer than the full strip duration. Start the
  // attack strip when both players reach the attack in the notice queue.
  queuedAttack = play;
  return {
    cancel() {
      if (queuedAttack === play) queuedAttack = null;
      effect?.cancel?.();
    },
    present() {
      if (queuedAttack === play) {
        queuedAttack = null;
        cardActivity(game, previous, cardImage, revealed);
      }
      effect?.present();
    }
  };
}

function captureEvent(game, seat, sound, cardImage, revealed, fresh) {
  const event = game.lastTableEffect;
  if (!event) return;
  // A discard-down choice needs the actual hand immediately, even mid-deal.
  if (game.pendingPower?.sourceName === 'Discard Step' && game.pendingPower.chooser === seat) {
    for (const draw of draws) clearDraw(draw);
    if (event.type === 'draw') return;
  }
  syncHand();
  syncMasteryEffect(game);
  if (!fresh) return;
  const owner = event.owner, player = game.players[owner], mine = seat === owner;
  if (!player) return;
  const actor = mine ? 'You' : player.name;
  if (event.type !== 'draw') {
    return {present: () => presentEffect(event, owner, game.players, actor, sound, cardImage, revealed)};
  }
  if (![1, 2, 3].includes(event.count)) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || !Element.prototype.animate;
  const jobs = mine ? player.zones.hand.slice(-event.count).map(card => ({
    uid:card.uid, art:reduced ? null : drawArtwork(ownHandCard(owner, card.uid))
  }))
    : Array.from({length:event.count}, () => ({}));
  if (!jobs.length) return;
  const state = {owner, mine, cardBack:player.cardBack, jobs, reduced, sound, ready:false};
  draws.add(state);
  syncHand();
  return {
    cancel() { if (draws.has(state)) clearDraw(state); },
    present() {
      if (!draws.has(state) || state.ready) return;
      state.ready = true;
      state.artDeadline = performance.now() + artworkWait;
      if (!mine || reduced) showNotice(event, '', `${actor} drew ${event.count === 1 ? 'a card' : event.count + ' cards'}.`, '');
      if (!reduced) {
        const layer = byId('arena-draw-layer');
        layer.hidden = false; layer.showPopover?.();
      }
      startNextDraw();
    }
  };
}

function presentEffect(event, owner, players, actor, sound, cardImage, revealed) {
  const player = players[owner];
  if (event.type === 'powerUp') {
    const allies = event.allies || [];
    showNotice(event, player.name, 'Power Up', [`MP +${event.gain} stages`, ...allies.map(ally =>
      `${player.zones.allies.find(c=>c.uid===ally.uid)?.name || 'Ally'} +${ally.gain}`)].join(' · '), '');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const [zone,uid] of [['mp',event.mpUid],...allies.map(ally=>['allies',ally.uid])]) {
        const card = document.querySelector(`[data-card="${CSS.escape(owner+':'+zone+':'+uid)}"]`);
        card?.animate?.([{filter:'brightness(1)'},{filter:'brightness(1.45) drop-shadow(0 0 6px #69bfff)',offset:.45},{filter:'brightness(1)'}],{duration:850});
      }
    }
    return;
  }
  if (event.type === 'attackResponse') {
    const tookHit = event.choice === 'take';
    showNotice(event, actor + (tookHit ? ' took the hit' : ' chose manual defense'), event.name,
      tookHit ? 'Damage resolves automatically. Resolve printed HIT effects.' : 'Resolve the defense on the table.', '');
    return;
  }
  if (event.type === 'mastery') {
    const source=event.sourceType==='sensei'?player.sensei:player.mastery;
    const presented = event.triggered || revealed?.has(event.sourceUid);
    animateMasteryEffect(event, players, cardImage);
    const card = document.querySelector(`[data-card="${CSS.escape(owner + ':' + (event.sourceType||'mastery') + ':' + (event.sourceUid||source?.uid))}"]`);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      card?.animate?.([{filter:'brightness(1)'},{filter:'brightness(1.45)',offset:.4},{filter:'brightness(1)'}],
        {duration:680, easing:'ease-out'});
    }
    if (!presented) sound?.('reveal');
    return;
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) clearEffects(); });


