import {gtRules} from './arena-formats.js?v=20261231-expanded-rules';

// In GT and Expanded, declaring and discarding belong to other steps.
export function stepName({phase, format}) {
  if (gtRules(format)) {
    if (phase === 'Declare') return 'Power Up';
    if (phase === 'Discard') return 'Rejuvenation';
  }
  return phase === 'Non-Combat' ? 'Planning' : phase;
}

const stepArt = {
  Turn:'turn', Draw:'draw', Planning:'planning', 'Power Up':'power',
  Declare:'declare', Combat:'combat', Discard:'discard', Rejuvenation:'rejuvenation'
};
const stampDuration = 900;
const artFile = '/arena/notice-art.svg?v=20270101-turn-ink#';

// Responses change the action below Combat, without rotating the steps.
export function phaseWindow(game, phases) {
  const afterCombat = ['Discard','Rejuvenation'].includes(game.phase);
  const skipped = game.phase !== 'Combat' && (game.combatSkipReason || (afterCombat && !game.combatDeclared));
  const steps = [...new Set(phases.filter(p => p !== 'Combat' || !skipped)
    .map(phase => stepName({phase,format:game.format})))];
  const current = steps.indexOf(stepName(game));
  return [-1,0,1].map(offset => steps[(current + offset + steps.length) % steps.length]);
}

export function setupPhaseStrip(strip, phases) {
  let last;
  return (game, seat) => {
    strip.hidden = game?.status !== 'playing';
    if (strip.hidden) {
      last = null;
      strip.replaceChildren();
      return;
    }
    const [prev, step, next] = phaseWindow(game, phases);
    const combat = step === 'Combat';
    const action = game.pendingPower?.preparing || game.pendingPower?.drawOrder ? 'Prepare' : game.pendingAttack ? 'Defense' : 'Attack';
    strip.dataset.actor = decisionSeat(game) === seat ? 'self' : 'opponent';
    strip.dataset.target = game.lastDamage?.owner === seat ? 'self' : 'opponent';
    const sameTable = last && last.match === game.matchId && last.seat === seat;
    const turn = game.turnNumber;
    if (sameTable && turn === last.turn && step === last.step && prev === last.prev && next === last.next) {
      if (combat && action !== last.action) {
        strip.querySelector('.phase-intent').textContent = action;
        strip.querySelector('.phase-action').dataset.action = action;
        last.action = action;
      }
      return;
    }
    const advance = sameTable && (turn > last.turn ||
      (turn === last.turn && phases.indexOf(step) > phases.indexOf(last.step)));
    strip.classList.toggle('advancing', Boolean(advance));
    // Only game-defined labels and artwork keys are used in this template.
    const tile = (slot, phase) =>
      `<span class="phase-${slot}" data-art="${stepArt[phase]}" ${slot === 'current' ? 'aria-current="step"' : 'aria-hidden="true"'}>
        <svg viewBox="0 0 560 320" preserveAspectRatio="none" aria-hidden="true"><use href="${artFile}${stepArt[phase]}"/></svg>
        <span${slot === 'current' ? ' class="phase-name"' : ''}>${phase}</span></span>`;
    strip.innerHTML = (advance ? tile('out', last.prev) : '') +
      tile('prev', prev) + tile('current', step) + tile('next', next) +
      (combat ? `<div class="phase-action" data-action="${action}">
        <svg viewBox="0 0 400 80" aria-hidden="true">
          <path fill="#ddd" d="M8 19 350 13 389 42 352 65 17 71 56 39Z"/>
          <path fill="currentColor" d="M26 28 246 20 224 27H317L331 43 317 60 148 56l14 5L44 56Z"/>
          <path class="action-arrows" fill="currentColor" d="M323 26h15l14 17-14 17h-15l14-17Zm22 0h15l14 17-14 17h-15l14-17Zm22 0h15l14 17-14 17h-15l14-17Z"/>
          <g transform="translate(-3 0) scale(.2 .25)">
            <use class="action-fist" href="${artFile}combat"/>
            <path class="action-shield" fill="currentColor" stroke="#fafafa" stroke-width="10" d="M108 17H427L411 222 253 303 105 204Z"/>
          </g>
        </svg>
        <span class="phase-intent">${action}</span><span class="phase-damage">Damage</span>
      </div>` : '');
    last = {match:game.matchId, seat, turn, prev, step, action, next};
  };
}

export function decisionSeat(game) {
  if (game?.status !== 'playing') return null;
  if (game.pendingPower) return game.pendingPower.chooser;
  if (game.pendingAttack) return 1 - game.pendingAttack.owner;
  return game.phase === 'Combat' ? game.combatActor ?? game.turn : game.turn;
}

// The existing room reducer owns the draw and rejects stale versions. Clients
// only request the mandatory step once its preceding choices have finished.
export function automaticDrawAction(game, seat, practice = false) {
  if (game?.status !== 'playing' || game.phase !== 'Draw' || game.pendingPower ||
      game.pendingAttack || game.turnResolving || (!practice && game.turn !== seat)) return null;
  return {owner: game.turn, action: {type: 'turnAction', expectedVersion: game.version}};
}

export function automaticPowerUpAction(game, seat, practice = false) {
  if (game?.status !== 'playing' || game.phase !== 'Power Up' || game.pendingPower ||
      game.pendingAttack || game.turnResolving || game.canAdvanceWithDiscard ||
      (!practice && game.turn !== seat)) return null;
  return {owner:game.turn, action:{type:'turnAction',expectedVersion:game.version}};
}

export function setupTurnConfirmation(send, current) {
  const dialog = document.getElementById('arena-turn-confirm');
  let pending;
  const close = () => { pending = null; if (dialog.open) dialog.close(); };
  dialog.querySelector('[data-cancel-turn]').addEventListener('click', close);
  dialog.addEventListener('close', () => { pending = null; });
  dialog.querySelector('[data-confirm-turn]').addEventListener('click', () => {
    const next = pending, {game, seat} = current();
    close();
    if (next && game?.matchId === next.matchId && game.version === next.version && seat === next.seat)
      send(next.action);
  });
  return {
    close,
    sync(game, seat) {
      if (pending && (game?.status !== 'playing' || game.matchId !== pending.matchId ||
          game.version !== pending.version || seat !== pending.seat)) close();
    },
    ask(game, seat, action) {
      pending = {matchId: game.matchId, version: game.version, seat, action};
      const skip = game.phase === 'Declare' && action.combat === false;
      document.getElementById('end-turn-title').textContent = skip && !game.combatSkipReason ? 'Pass without entering Combat?' : 'End your turn?';
      document.getElementById('end-turn-detail').textContent = skip
        ? game.combatSkipReason || 'You can still enter Combat. Passing will finish this turn.'
        : 'Finish this turn and let your opponent take their turn?';
      document.getElementById('end-turn-followup').textContent =
        'Arena will handle required discards and recovery, pausing for any choices, then draw for the next player.';
      dialog.showModal();
      dialog.querySelector('[data-cancel-turn]').focus();
    }
  };
}

const triggerLabels = {
  entry: 'Entry Effect', afterDefenderDraw: 'Defender Draw', onPlay: 'On Play',
  onAttack: 'On Attack', afterHit: 'After Hit', afterDamaged: 'After Damage',
  afterBlock: 'After Block', turnStart: 'Turn Start', endTurn: 'Turn End',
  endCombat: 'Combat End', rejuvenation: 'Rejuvenation Effect'
};
const powerLabels = {
  mastery:'Mastery Used', sensei:'Sensei Used', mp:'Personality Power',
  allies:'Ally Power', drills:'Drill Power', dragonballs:'Dragon Ball Power', noncombat:'Setup Used'
};

// Only announce committed transitions, never an existing state on reconnect.
export function setupTurnNotices(playSound, revealPower) {
  const phaseNotice = document.getElementById('arena-phase-notice');
  const phaseTitle = phaseNotice.querySelector('strong');
  const notice = document.getElementById('arena-combat-notice');
  const title = notice.querySelector('.combat-notice-title');
  const detail = notice.querySelector('.combat-notice-detail');
  const waiting = [];
  const queue = [];
  let previous, viewer, timer, sound, pendingPhase, phaseTimer, cancelPower, pendingTurn, opening;
  const showing = () => opening || !!cancelPower || !notice.hidden;

  function hidePhase() {
    clearTimeout(phaseTimer);
    phaseNotice.hidden = true;
  }

  function stamp(phase, owner) {
    const mine = owner === viewer;
    phaseNotice.dataset.phase = phase;
    phaseNotice.dataset.side = mine ? 'self' : 'opponent';
    phaseNotice.querySelector('use').setAttribute('href', artFile + stepArt[phase]);
    phaseTitle.textContent = phase === 'Turn' ? (mine ? 'Your\nTurn' : 'Opponent’s\nTurn') : phase + (phase === 'Planning' ? '\nPhase' : '\nStep');
    phaseNotice.hidden = false;
    // Adjacent stamps can share a paint frame. Restart the entrance in that case.
    for (const animation of phaseNotice.getAnimations({subtree:true})) animation.currentTime = 0;
  }

  function clear(discard = false) {
    if (discard) {
      hidePhase();
      pendingPhase = pendingTurn = null;
      opening = false;
    }
    cancelPower?.();
    cancelPower = null;
    clearTimeout(timer);
    sound?.cancel();
    sound = null;
    notice.hidden = true;
    queue.length = 0;
    const callbacks = waiting.splice(0);
    for (const {run, cancel} of callbacks) {
      if (discard) cancel?.();
      else run();
    }
  }

  function next() {
    if (opening) { hidePhase(); opening = false; }
    cancelPower = null;
    notice.hidden = true;
    if (queue.length) show(...queue.shift());
    else clear();
  }

  function show(kind, label, caption, owner, power) {
    hidePhase();
    if (kind === 'opening') {
      opening = true;
      stamp(label, owner);
      timer = setTimeout(next, stampDuration);
      return;
    }
    if (power?.source) {
      cancelPower = revealPower({kind, label, ...power}, next);
      return;
    }
    notice.dataset.kind = kind;
    notice.dataset.side = owner === viewer ? 'self' : 'opponent';
    title.textContent = label.replace(' ', '\n');
    detail.textContent = caption;
    notice.hidden = false;
    for (const animation of notice.getAnimations({subtree:true})) animation.currentTime = 0;
    sound = playSound('combatEntry');
    timer = setTimeout(next, 1350);
  }

  function announce(...args) {
    if (!showing()) show(...args);
    else queue.push(args);
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(true); });
  return {
    get showing() { return showing(); },
    reset() { previous = null; clear(true); },
    after(run, cancel) {
      // Called after the matchup/coin flip. Let both titles finish before
      // automatic Draw opens the reorder dialog or starts the card flights.
      if (pendingTurn != null) {
        announce('opening', 'Turn', '', pendingTurn);
        announce('opening', 'Draw', '', pendingTurn);
        pendingTurn = null;
      }
      if (showing()) waiting.push({run, cancel});
      else run();
    },
    // All subsequent step titles are non-blocking and follow any public effects.
    presentPhase() {
      if (!pendingPhase || document.hidden) return;
      stamp(pendingPhase, previous.turn);
      pendingPhase = null;
      phaseTimer = setTimeout(hidePhase, stampDuration);
    },
    sync(game, seat) {
      const before = previous;
      const sameTable = before && before.matchId === game.matchId && viewer === seat;
      previous = game;
      viewer = seat;
      if (!sameTable || document.hidden || game.status !== 'playing') {
        clear(true);
        return;
      }
      if (game.version <= before.version) return;
      if (before.turnNumber !== game.turnNumber || (before.phase === 'Combat' && game.phase !== 'Combat') ||
          (before.lastTriggers && !game.lastTriggers) || (before.lastTableEffect && !game.lastTableEffect)) clear(true);
      const phase = stepName(game);
      if (phase === 'Draw' && (before.status === 'setup' || game.turnNumber > before.turnNumber)) {
        pendingTurn = game.turn;
      } else if (phase !== stepName(before) && phase !== 'Draw') {
        if (!opening) hidePhase();
        pendingPhase = phase !== 'Combat' && stepArt[phase] ? phase : null;
      }
      if (phase === 'Combat' && before.phase === 'Declare' && before.turn === game.turn) {
        announce('entry', 'Combat Step', game.players[game.turn].name, game.turn);
      }
      const play = game.lastPlay, effect = game.lastTableEffect;
      const revealed = new Set();
      function power(owner, zone, card) {
        if (!card || card.faceDown) return;
        const player = game.players[owner].name, name = card.name || card.id;
        const detail = effect?.version > before.version && effect.sourceUid === card.uid
          ? effect.detail.replace(/^Used power\.\s*/, '') : '';
        announce(zone, powerLabels[zone], player + ' · ' + name, owner, {player, source:card, name, detail});
        revealed.add(card.uid);
      }
      // Each confirmed use updates the public card once, even for multi-step powers.
      for (const [owner, player] of game.players.entries()) {
        for (const zone of ['mastery', 'sensei']) {
          const card = player[zone];
          if (!(card?.lastPowerVersion > before.version)) continue;
          power(owner, zone, card);
        }
      }
      // An activated table card can move as a cost or change level. Resolve
      // its face from the public table just before the action, never a hand.
      if (play?.version > before.version && !play.cue && powerLabels[play.from]) {
        const player = before.players[play.owner];
        const cards = play.from === 'mp' ? player.personalities : player.zones[play.from];
        power(play.owner, play.from, cards?.find(c => c.uid === play.uid));
      }
      if (game.lastTriggers?.version > before.version) {
        for (const {owner, trigger, sourceName, source, detail} of game.lastTriggers.notices) {
          if (!source) continue;
          const player = game.players[owner].name, caption = player + ' · ' + sourceName;
          announce('trigger', triggerLabels[trigger] || 'Card Effect', detail ? caption + '\n' + detail : caption,
            owner, {player, source, name:sourceName, detail});
        }
      }
      if (before.pendingAttack && !game.pendingAttack && game.undonePlayVersion === before.lastPlay?.version &&
                 game.undonePlayVersion != null) {
        clear(true);
      }
      return revealed;
    }
  };
}
