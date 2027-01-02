import {isLandscapeCard} from './cards/card-view.js';

// Exact v3 text-box paths from tools/card-templates/v3/scripts/power_icons.py.
// The blades point down. Use the actor's ink on the dark table and result log.
const sword = 'M-2.1-31.2 C-5.5-32.8-4.9-37.6-1.4-38.2 C2.6-39.1 5.1-34.6 2.1-31.2 L2.1-17.8 Q6.8-17.8 9.2-22.7 L12-21.6 Q10.2-14.1 4.7-12.6 L4.7 25.8 L0 34 L-4.7 25.8 L-4.7-12.6 Q-10.2-14.1-12-21.6 L-9.2-22.7 Q-6.8-17.8-2.1-17.8 Z';
const shield = 'M0 0 C7.1 3.9 14.7 3.8 20.7 0 C26.7 3.8 34.3 3.9 41.4 0 C40.1 16.5 32.3 29.8 20.7 38 C9.1 29.8 1.3 16.5 0 0 Z';

const symbols = {
  attack:  {box:'-31 -33 62 62', d:sword, angles:[-48,48]},
  defense: {box:'-2 -3.7 45.4 45.4', d:shield},
  damage:  {d:'M14 0 16 6 22 3 19 9 24 11 19 14 22 20 15.5 18 12 24 10 18 3 21 5 15 0 13 5 10 2 4 9 6Z M12 6 8 13h3l-1 5 6-8h-3l2-4Z'},
  placement:{label:'Setup', d:'M6 2h15v20H6Z M12 7v3.5H8.5v3H12V17h3v-3.5h3.5v-3H15V7Z M4 5 0 6l4 14Z'},
  mastery: {d:'M1 5 7.5 10 12 2 16.5 10 23 5 20 17H4Z M12 9l-2.3 3 2.3 3 2.3-3Z M4 19h16v2.5H4Z'},
  draw:    {d:'M7 2h14v19H7Z M12.6 6v6H10l4 5 4-5h-2.6V6Z M5 5 1 6l4 15Z'},
  power:   {d:'M12 1 2 12h5v10h10V12h5Z M10.5 9h3v3h-3Z M10.5 14h3v5h-3Z'},
  recovery:{d:'M1 3 4.1 6A10 10 0 1 1 2 15h4A6.2 6.2 0 1 0 7 9l3 3H1Z'},
  chat:    {d:'M2 3h20v15H9l-6 4v-4H2Z M6 9v3h2V9Z M11 9v3h2V9Z M16 9v3h2V9Z'},
  turn:    {d:'M2 9h11V3l10 9-10 9v-6H2Z'},
  setup:   {label:'Match setup', d:'M1 5h5V2h4v9H6V8H1Z M12 5h11v3H12Z M1 16h11v3H1Z M14 13h4v3h5v3h-5v3h-4Z'},
  action:  {d:'M12 1 15.5 8.5 23 12 15.5 15.5 12 23 8.5 15.5 1 12 8.5 8.5Z'},
  result:  {d:'M5 2h14v2h4v3c0 3-2 6-6 6.5-1 1.3-2 2-3.5 2.5v2.5h4V22h-11v-3.5h4V16C9 15.5 8 14.8 7 13.5 3 13 1 10 1 7V4h4Z M5 6H3c0 2 .6 4 3 5Z M19 6h2c0 2-.6 4-3 5Z'}
};

function actionIcon(kind) {
  const {box = '0 0 24 24', d, angles = [0]} = symbols[kind];
  const icon = document.createElement('span');
  icon.className = 'battle-entry-icon';
  icon.setAttribute('aria-hidden','true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox',box);
  svg.setAttribute('fill-rule','evenodd');
  for (const angle of angles) {
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',d);
    if (angle) path.setAttribute('transform',`rotate(${angle})`);
    svg.append(path);
  }
  icon.append(svg);
  return icon;
}

// Keep the existing log and chat mounted while the panel is tucked away.
export function setupBattleLog(catalog = [], cardImage = card => card.image) {
  const panel = document.getElementById('battle-log');
  const toggle = document.getElementById('battle-log-toggle');
  const content = document.getElementById('battle-log-content');
  const log = document.getElementById('log');
  const compact = window.matchMedia('(max-width: 1000px)');
  const byWord = new Map();
  const names = new Map();
  for (const card of catalog) {
    const name = card.name?.toLowerCase();
    if (!name || name.length < 4) continue;
    if (!names.has(name)) {
      names.set(name, []);
      const word = name.match(/[a-z0-9]+/)?.[0];
      if (!byWord.has(word)) byWord.set(word, []);
      byWord.get(word).push(name);
    }
    names.get(name).push(card);
  }
  let lastRender = '';

  function render(game, seat) {
    const key = JSON.stringify([game.matchId, seat, game.log]);
    if (key === lastRender) return;
    lastRender = key;
    const follow = content.hidden || log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const scrollTop = log.scrollTop;
    const publicCards = game.players.flatMap(p => [
      ...p.personalities, p.mastery, p.sensei,
      ...Object.entries(p.zones).filter(([zone, cards]) => !['hand','deck','senseiDeck'].includes(zone) && Array.isArray(cards)).flatMap(([,cards]) => cards)
    ]).filter(card => card && !card.faceDown);
    const rows = game.log.map(entry => {
      const item = document.createElement('li');
      const owner = game.players.map((p, seat) => ({name:p.name, seat})).sort((a,b) => b.name.length-a.name.length).find(p => entry.text.startsWith(p.name + ' '))?.seat ?? -1;
      const detail = owner < 0 ? entry.text : entry.text.slice(game.players[owner].name.length + 1);
      const kind = logKind(detail);
      item.className = `battle-entry battle-entry-${kind} ${owner < 0 ? 'battle-system' : owner === seat ? 'battle-self' : 'battle-opponent'}`;
      if (/^Turn \d+ ·/.test(entry.text)) {
        item.className = 'battle-turn'; item.textContent = entry.text; return item;
      }
      const body = document.createElement('div'); body.className = 'battle-entry-body';
      const header = document.createElement('div'); header.className = 'battle-entry-heading';
      const actor = document.createElement('strong'); actor.textContent = owner < 0 ? 'Arena' : game.players[owner].name;
      const type = document.createElement('span'); type.className = 'battle-entry-kind'; type.textContent = symbols[kind].label || kind;
      const time = document.createElement('time'); time.dateTime = new Date(entry.at).toISOString();
      time.textContent = new Date(entry.at).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
      header.append(actor, type, time);
      const message = document.createElement('p'); message.textContent = detail.replace(/^(?::|·)\s*/, '');
      body.append(header, message);
      // The player's action stays on the left even when there is a card preview.
      item.append(actionIcon(kind), body);
      const lower = detail.replace(/^(?:blocked|stopped) .+? with /i,'').toLowerCase();
      const candidates = new Set((lower.match(/[a-z0-9]+/g) || []).flatMap(word => byWord.get(word) || []));
      const name = ['chat', 'setup'].includes(kind) ? null : [...candidates].filter(name => {
        const index = lower.indexOf(name);
        return index >= 0 && !/[a-z0-9]/.test(lower[index - 1] || '') && !/[a-z0-9]/.test(lower[index + name.length] || '');
      }).sort((a,b) => b.length - a.length)[0];
      const known = name && [...new Map(publicCards.filter(card => card.name?.toLowerCase() === name).map(card => [card.id, card])).values()];
      const variants = name && names.get(name);
      const card = known?.length === 1 ? known[0] : variants?.length === 1 ? variants[0] : null;
      if (card && cardImage(card)) {
        const art = document.createElement('img'); art.className = 'battle-entry-art';
        if (isLandscapeCard(card)) art.classList.add('arena-landscape-thumb');
        art.src = cardImage(card); art.alt = ''; art.loading = 'lazy'; art.referrerPolicy = 'no-referrer';
        item.append(art);
      }
      return item;
    });
    log.replaceChildren(...rows);
    log.scrollTop = follow ? log.scrollHeight : scrollTop;
  }

  function setOpen(open, restoreFocus = false) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', `${open ? 'Close' : 'Open'} Arena Menu`);
    content.hidden = !open;
    if (open) {
      log.scrollTop = log.scrollHeight;
      // On a short screen the menu opens above its trigger, sometimes above
      // the viewport. Reveal the panel without moving an already visible one.
      if (compact.matches && content.getBoundingClientRect().top < 0) {
        content.scrollIntoView({block:'nearest', behavior:'instant'});
      }
    }
    if (restoreFocus) toggle.focus({preventScroll: true});
  }

  toggle.addEventListener('click', () => setOpen(content.hidden));
  document.addEventListener('click', event => {
    if (compact.matches && !content.hidden && !panel.contains(event.target)) {
      setOpen(false, panel.contains(document.activeElement));
    }
  });
  // Handle Escape before the global navigation handler can move keyboard focus.
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !content.hidden && !document.querySelector('dialog[open]')) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false, true);
    }
  }, true);

  return {close: () => setOpen(false), render};
}

export function logKind(text) {
  if (/^:/.test(text)) return 'chat';
  if (/^(wins by|conceded the game)/i.test(text)) return 'result';
  if (/^setup:|^loaded \d+ Life Deck|^finished setup|takes the first turn|goes first/i.test(text)) return 'setup';
  // The resolution line for a successful block also says "0 damage applied".
  if (/^(?:blocked|stopped)\b|^used .+['’]s Endurance to prevent\b/i.test(text)) return 'defense';
  if (/^(?:played|moved) .+ from .+ to Setups\.|→ Setups \(\d+\)/i.test(text)) return 'placement';
  if (/^·\s*[^:]*\bMastery\s*:|^(?:used|activated) (?:the |their )?(?:.+ )?Mastery\b/i.test(text)) return 'mastery';
  if (/may respond\.|^declared a Masked |^discarded .+ for a (?:Final )?physical attack\b/i.test(text)) return 'attack';
  if (/damage.*applied|(?:life cards?|stages?).*applied|took .*damage|life cards? .*damage|^resolved damage from/i.test(text)) return 'damage';
  if (/blocked|stopped|defen[cs]e|endurance prevented/i.test(text)) return 'defense';
  if (/used .*attack/i.test(text)) return 'attack';
  if (/\bdrew\b|draw step/i.test(text)) return 'draw';
  if (/rejuvenat|recover/i.test(text)) return 'recovery';
  if (/\b(?:anger|power|stages?|levels?)\b/i.test(text)) return 'power';
  if (/\bturn\b|passed|combat step/i.test(text)) return 'turn';
  return 'action';
}
