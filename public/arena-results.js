import {mountResultScene} from './arena-result-scene.js?v=20270101-beams8';
import {characterHTML, styleCharacterPortraits} from './arena-character.js?v=20261228-avatars';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function setupMatchResults(imageFor) {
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

  // Page navigation only changes the controls. Keep the same painting, light
  // passes and running clock until the dialog closes or the match changes.
  function showPage(next, focus = true) {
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
      list.scrollTop = list.scrollHeight;
    }
    if (focus) dialog.querySelector('[data-results-pane="'+page+'"] button')?.focus({preventScroll:true});
  }

  function open(game,seat,celebrate = true) {
    if (game?.status !== 'finished' || !game.players[game.winner]) return close();
    if (!dialog.open) returnFocus = document.activeElement;
    clearScene();
    const winner = game.players[game.winner], won = game.winner === seat;
    const card = winner.personalities[winner.level-1], art = card && imageFor(card);
    const outcome = won ? 'WIN' : 'LOSE';
    const ending = [...game.log].reverse().find(e => /wins by|conceded the game/i.test(e.text));
    dialog.className = 'match-results results-stage ' + (won ? 'is-victory' : 'is-defeat');
    dialog.innerHTML = `<div class="result-scene"></div>
        <div class="result-shade" aria-hidden="true"></div><canvas class="result-energy" aria-hidden="true"></canvas>
        <img class="result-brand" src="/assets/news/navigation-logo-456.webp" alt="" draggable="false">
        <div class="results-heading">
          <h2 id="match-result-title"><span>${outcome}</span><img src="/arena/result-${outcome.toLowerCase()}.svg" alt="" draggable="false"></h2>
          ${characterHTML(game.players[seat],imageFor)}<p>${esc(game.players[seat].name)}</p>
          <img class="result-vs" src="/arena/matchup-vs.svg" alt="VS" draggable="false">
          <span class="results-rival">${esc(game.players[1-seat].name)}</span>${characterHTML(game.players[1-seat],imageFor)}
        </div>
        <button class="results-proceed" data-results-pane="celebration" type="button" data-results="summary"><span>Tap to Continue
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5"><path d="m3 3 8 9-8 9M13 3l8 9-8 9"/></svg></span>
        </button>
        <div class="result-menu" data-results-pane="summary" hidden>
          <div class="results-card">
            ${art ? `<img src="${esc(art)}" alt="${esc(card.name)}" draggable="false">` : ''}
            <div><span>Winning Personality</span><strong>${esc(card?.name || winner.name)}</strong></div>
          </div>
          <div class="results-details">
            <p>${esc(ending?.text || (winner.name+' wins the game.'))}</p>
            <dl><div><dt>Turns played</dt><dd>${esc(game.turnNumber)}</dd></div>
            <div><dt>Your turn order</dt><dd>${game.firstPlayer?.winner === seat ? 'First' : game.firstPlayer?.winner === 1-seat ? 'Second' : '—'}</dd></div></dl>
          </div>
          <div class="results-actions"><button type="button" data-results="log">Battle Log</button><button type="button" data-results="close">Return to Table</button></div>
        </div>
        <div class="result-menu" data-results-pane="log" hidden>
          <div class="results-log-heading"><h3>Battle Log</h3><button type="button" data-results="summary">Back to Results</button></div>
          <ol class="results-log" aria-label="Match battle log"></ol>
        </div>`;
    styleCharacterPortraits(dialog);
    showPage(celebrate ? 'celebration' : 'summary',false);
    if (!dialog.open) dialog.showModal();
    dispose = mountResultScene(dialog,winner,art);
  }
  dialog.addEventListener('click', event => {
    const action = event.target.closest('[data-results]')?.dataset.results;
    if (action === 'close') close();
    else if (action === 'summary' || action === 'log') showPage(action);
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
  return {open, close, render(game,seat) {
    if(game.status !== 'finished') { shown = ''; close(); return; }
    const key = `${game.matchId}:${seat}:${game.winner}`;
    if(shown === key) return;
    shown = key;
    let celebrate = true;
    try { const stored = 'arena-result:' + key; celebrate = !sessionStorage.getItem(stored); sessionStorage.setItem(stored,'1'); } catch { /* Session guard is optional. */ }
    open(game,seat,celebrate);
  }};
}
