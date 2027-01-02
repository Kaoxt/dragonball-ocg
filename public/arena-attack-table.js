import {setupAttackReference} from './attack-reference.js';
import {allyPowerRating} from './attack-damage.js?v=20270102-attack-table';

export function setupArenaAttackTable() {
  const dialog = document.getElementById('attack-table-drawer');
  const button = document.getElementById('open-attack-table');
  const reference = setupAttackReference(dialog.querySelector('section'),{arena:true});
  let match;

  function rating(player,allyId) {
    if (!allyId) return player?.power ?? null;
    const ally = player.zones.allies.find(card => card.uid === allyId);
    if (!ally || ally.faceDown) return null;
    return allyPowerRating(ally);
  }

  let closing;
  function hide() {
    if (!dialog.open || closing) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return dialog.close();
    closing = dialog.animate(
      [{transform:'translateX(-100%)',clipPath:'inset(0 0 0 100%)'}],
      {duration:180,easing:'ease-in',fill:'forwards'}
    );
    closing.onfinish = () => dialog.close();
  }
  button.addEventListener('click', () => {
    reference.follow(match);
    dialog.showModal();
    button.setAttribute('aria-expanded', 'true');
    dialog.scrollTop = 0;
  });
  const collapse = dialog.querySelector('.site-close');
  collapse.setAttribute('aria-label', 'Hide Physical Attack Table');
  collapse.addEventListener('click', hide);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    hide();
  });
  dialog.addEventListener('close', () => {
    closing?.cancel();
    closing = null;
    if (!dialog.open) button.setAttribute('aria-expanded', 'false');
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom) hide();
  });

  return function sync(game) {
    if (game.status !== 'playing') {
      if (dialog.open) dialog.close();
      button.hidden = true;
      match = null;
      return;
    }
    button.hidden = false;
    const pending = game.pendingAttack;
    const owner = pending?.owner ?? (game.phase === 'Combat' ? game.combatActor : null) ?? game.turn;
    const attacker = game.players[owner], defender = game.players[1-owner];
    const attackPower = rating(attacker,pending?.from === 'allies' ? pending.uid : attacker.controlledAlly);
    const defensePower = rating(defender,defender.controlledAlly);
    const table = game.physicalAttackTable ?? 'A';
    const format = game.format ?? 'z';
    if (match?.format === format && match.table === table && match.attackPower === attackPower && match.defensePower === defensePower && match.owner === owner) return;
    match = {format,table,owner,attackPower,defensePower};
    button.querySelector('b').textContent = table;
    button.setAttribute('aria-label', 'Physical Attack Table ' + table);
    if (dialog.open) reference.follow(match);
  };
}
