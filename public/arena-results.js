import {mountResultScene} from './arena-result-scene.js?v=20270102-series12';
import {characterHTML, styleCharacterPortraits} from './arena-character.js?v=20261228-avatars';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// The face is skewed separately so labels, icons and hit areas stay upright.
const icons = {
  rematch: '<path d="M3 11a9 9 0 0 1 16-5l2 2M21 3v5h-5M21 13a9 9 0 0 1-16 5l-2-2M3 21v-5h5"/>',
  log: '<path d="M3 5h.2M3 12h.2M3 19h.2M8 5h13M8 12h13M8 19h9"/>',
  close: '<path d="M6 18 2 5l5-1.5"/><rect x="9" y="3" width="12" height="17" rx="2" transform="rotate(10 15 11)"/>',
  lobby: '<path d="M9 3H4v18h5M9 12h12M16 7l5 5-5 5"/>',
  summary: '<path d="M20 12H4m7-7-7 7 7 7"/>'
};
function resultButton(action, label) {
  return `<button type="button" data-results="${action}"><svg aria-hidden="true" viewBox="0 0 24 24">${icons[action]}</svg><span>${label}</span></button>`;
}

// Both seats receive the same totals. Keep the local player on the left,
// including when replaying results from an older saved practice game.
function seriesScore(game, seat) {
  const value = game.seriesWins?.[seat];
  const wins = Number.isSafeInteger(value) && value >= 0 ? value : Number(game.winner === seat);
  const label = esc(game.players[seat].name) + ', ' + wins + ' series win' + (wins === 1 ? '' : 's');
  return `<span class="series-wins" data-digits="${String(wins).length}" role="img" aria-label="${label}">${wins}</span>`;
}

export function setupMatchResults(imageFor, actions = {}) {
  const dialog = document.createElement('dialog');
  dialog.id = 'arena-results'; dialog.setAttribute('aria-labelledby','match-result-title');
  document.body.append(dialog);

  let shown = '', page, returnFocus, dispose;
  function clearScene() {
    dispose?.();
    dispose = null;
    dialog.replaceChildren();
  }
  function close() {
    clearScene();
    if (dialog.open) dialog.close();
  }

  function showError(message) {
    const alert = dialog.querySelector('.result-error');
    if (!dialog.open || !alert || page !== 'summary') return false;
    alert.textContent = message;
    alert.hidden = false;
    alert.scrollIntoView({block:'nearest'});
    return true;
  }
  function syncRematch(game, seat) {
    const button = dialog.querySelector('[data-results="rematch"]');
    if (!button) return;
    const peer = 1 - seat, vote = game.rematch;
    const waiting = vote?.ready[seat], invited = vote?.ready[peer];
    // A requester can withdraw even if their opponent has disconnected.
    const unavailable = !actions.canRematch() || (vote && !vote.connected[peer] && !waiting);
    button.disabled = !!unavailable;
    button.querySelector('span').textContent = unavailable ? 'Rematch'
      : waiting ? 'Cancel Request' : invited ? 'Accept Rematch' : 'Rematch';
    const status = dialog.querySelector('.rematch-status');
    status.textContent = unavailable ? (vote ? 'Both players must be connected.' : 'Rematch unavailable for this saved match.')
      : waiting && !vote.connected[peer] ? 'Your opponent disconnected.'
      : waiting ? 'Waiting for ' + game.players[peer].name + '…'
      : invited ? game.players[peer].name + ' wants a rematch.' : '';
    dialog.querySelector('.result-error').hidden = true;
  }

  // Page navigation only changes the controls. Keep the same painting, light
  // passes and running clock until the dialog closes or the match changes.
  function showPage(next, focus = true) {
    const back = page === 'log' && next === 'summary';
    page = next;
    dialog.classList.remove('results-celebration','results-summary','results-log');
    dialog.classList.add('results-'+page);
    for (const pane of dialog.querySelectorAll('[data-results-pane]')) {
      pane.hidden = pane.dataset.resultsPane !== page;
    }
    if (page === 'log') {
      const list = dialog.querySelector('ol.results-log');
      // Only reuse public entries already visible to this seat.
      list.replaceChildren(...Array.from(document.querySelectorAll('#log > li'), row => row.cloneNode(true)));
      if (!list.children.length) {
        const empty = document.createElement('li');
        empty.className = 'result-empty';
        empty.textContent = 'No events recorded.';
        list.append(empty);
      }
      list.scrollTop = list.scrollHeight;
    }
    if (focus) {
      const target = back ? '[data-results="log"]' : '[data-results-pane="'+page+'"] button';
      dialog.querySelector(target)?.focus({preventScroll:true});
    }
  }

  function open(game,seat,celebrate = true) {
    if (game?.status !== 'finished' || !game.players[game.winner]) return close();
    if (!dialog.open) returnFocus = document.activeElement;
    clearScene();
    const winner = game.players[game.winner], won = game.winner === seat;
    const card = winner.personalities[winner.level-1], art = card && imageFor(card);
    const outcome = won ? 'WIN' : 'LOSE';
    const order = game.firstPlayer?.winner === seat ? 'first' : game.firstPlayer?.winner === 1-seat ? 'second' : '';
    const ending = [...game.log].reverse().find(e => /wins by|conceded the game/i.test(e.text));
    dialog.className = 'match-results results-stage ' + (won ? 'is-victory' : 'is-defeat');
    dialog.innerHTML = `<div class="result-scene"></div>
        <div class="result-shade" aria-hidden="true"></div><canvas class="result-energy" aria-hidden="true"></canvas>
        <img class="result-brand" src="/assets/news/navigation-logo-456.webp" alt="" draggable="false">
        <div class="results-heading">
          <h2 id="match-result-title"><span>${outcome}</span><img src="/arena/result-${outcome.toLowerCase()}.svg" alt="" draggable="false"></h2>
          ${characterHTML(game.players[seat],imageFor)}<p data-length="${game.players[seat].name.length > 6 ? 'long' : 'short'}">${esc(game.players[seat].name)}</p>
          ${seriesScore(game,seat)}
          <img class="result-vs" src="/arena/matchup-vs.svg" alt="VS" draggable="false">
          ${seriesScore(game,1-seat)}
          <span class="results-rival" data-length="${game.players[1-seat].name.length > 6 ? 'long' : 'short'}">${esc(game.players[1-seat].name)}</span>${characterHTML(game.players[1-seat],imageFor)}
        </div>
        <div id="result-controls">
          <button class="results-proceed" data-results-pane="celebration" type="button" data-results="summary">Tap to Continue
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m3 3 8 9-8 9M13 3l8 9-8 9"/></svg>
          </button>
          <div class="result-menu" data-results-pane="summary" hidden>
            <div class="results-details">
              <p class="rematch-status" role="status"></p>
              <p class="result-ending">${esc(ending?.text || (winner.name+' wins the game.'))}</p>
              <span>${esc(game.turnNumber)} ${game.turnNumber === 1 ? 'turn' : 'turns'}</span>
              ${order ? `<span>You went ${order}</span>` : ''}
            </div>
            <div class="results-actions">
              ${actions.rematch ? resultButton('rematch','Rematch') : ''}
              ${resultButton('log','Battle Log')}
              ${resultButton('close','View Table')}
              ${actions.lobby ? resultButton('lobby','Return to Lobby') : ''}
            </div>
            <p class="result-error" role="alert" hidden></p>
          </div>
          <div class="result-menu" data-results-pane="log" hidden>
            <div class="results-log-heading">
              <h3>Battle Log</h3>
              ${resultButton('summary','Back to Results')}
            </div>
            <div class="results-card">
              ${art ? `<img src="${esc(art)}" alt="" draggable="false">` : ''}
              <div><span>Winning Personality</span><strong>${esc(card?.name || winner.name)}</strong></div>
            </div>
            <ol class="results-log" aria-label="Match battle log" tabindex="0"></ol>
          </div>
        </div>`;
    styleCharacterPortraits(dialog);
    syncRematch(game,seat);
    showPage(celebrate ? 'celebration' : 'summary',false);
    if (!dialog.open) dialog.showModal();
    dispose = mountResultScene(dialog,winner,art);
  }
  dialog.addEventListener('click', event => {
    const action = event.target.closest('[data-results]')?.dataset.results;
    if (action === 'close') close();
    else if (action === 'summary' || action === 'log') showPage(action);
    else if (action === 'lobby') actions.lobby?.();
    else if (action === 'rematch' && actions.canRematch?.()) {
      try { actions.rematch(); }
      catch (error) {
        if (!showError('Could not start the rematch. ' + error.message)) throw error;
      }
    }
  });
  dialog.addEventListener('cancel', event => {
    if (page === 'summary') return;
    event.preventDefault();
    showPage('summary');
  });
  dialog.addEventListener('close', () => {
    if(dialog.open) return;
    clearScene();
    if(returnFocus?.isConnected && returnFocus.matches(':enabled, a[href], [tabindex]')) returnFocus.focus({preventScroll:true});
    else document.querySelector('[data-show-results]')?.focus({preventScroll:true});
  });
  return {open, close, showError, render(game,seat) {
    if(game.status !== 'finished') { shown = ''; close(); return; }
    const key = `${game.matchId}:${seat}:${game.winner}`;
    if(shown === key) { syncRematch(game,seat); return; }
    shown = key;
    let celebrate = true;
    try { const stored = 'arena-result:' + key; celebrate = !sessionStorage.getItem(stored); sessionStorage.setItem(stored,'1'); } catch { /* Session guard is optional. */ }
    open(game,seat,celebrate);
  }};
}
