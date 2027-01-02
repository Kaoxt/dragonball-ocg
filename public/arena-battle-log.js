import {isLandscapeCard} from './cards/card-view.js';

// Fixed paths keep the log symbols consistent across platforms and emoji fonts.
const symbols = {
  attack:'M4 20 20 4M8 4h12v12M3 13l4-4m4 12 4-4',
  defense:'M12 2 4 5v6q0 6 8 11 8-5 8-11V5zM8 12l3 3 5-6',
  damage:'M13 2 4 14h7l-1 8 10-13h-8z',
  draw:'M8 6h12v15H8zM4 17V2h12',
  power:'M5 12l7-7 7 7m-14 7 7-7 7 7',
  recovery:'M4 11a8 8 0 1 1 2 7M4 4v7h7',
  chat:'M3 4h18v13H9l-6 4zM7 10h.1m4.9 0h.1m4.9 0h.1',
  turn:'M3 12h18m-7-7 7 7-7 7',
  setup:'M4 6h5m4 0h7M4 17h10m4 0h2M9 4v4m5 7v4',
  action:'M5 6h14M5 12h14M5 18h9',
  result:'M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 6 5 6m11-6h4q0 6-5 6m-5 4v6m-4 0h8'
};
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
      const type = document.createElement('span'); type.className = 'battle-entry-kind'; type.textContent = kind;
      const time = document.createElement('time'); time.dateTime = new Date(entry.at).toISOString();
      time.textContent = new Date(entry.at).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
      header.append(actor, type, time);
      const message = document.createElement('p'); message.textContent = detail.replace(/^:\s*/, '');
      body.append(header, message);
      const lower = detail.toLowerCase();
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
      } else {
        const icon = document.createElement('span'); icon.className = 'battle-entry-icon'; icon.setAttribute('aria-hidden','true');
        const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
        const path = document.createElementNS(svg.namespaceURI,'path');
        svg.setAttribute('viewBox','0 0 24 24');
        path.setAttribute('d',symbols[kind]);
        svg.append(path);
        icon.append(svg);
        item.append(icon);
      }
      item.append(body); return item;
    });
    log.replaceChildren(...rows);
    log.scrollTop = follow ? log.scrollHeight : scrollTop;
  }

  function setOpen(open, restoreFocus = false) {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', `${open ? 'Close' : 'Open'} Arena Menu`);
    content.hidden = !open;
    if (open) log.scrollTop = log.scrollHeight;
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
  if (/damage.*applied|(?:life cards?|stages).*applied|took .*damage|life cards? .*damage/i.test(text)) return 'damage';
  if (/blocked|stopped|defen[cs]e|endurance prevented/i.test(text)) return 'defense';
  if (/may respond|used .*attack/i.test(text)) return 'attack';
  if (/\bdrew\b|draw step/i.test(text)) return 'draw';
  if (/rejuvenat|recover/i.test(text)) return 'recovery';
  if (/\b(?:anger|power|stages?|levels?)\b/i.test(text)) return 'power';
  if (/turn|passed|combat step/i.test(text)) return 'turn';
  return 'action';
}
