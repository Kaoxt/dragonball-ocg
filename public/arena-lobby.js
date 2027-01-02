import {formats} from './arena-formats.js?v=20270101-crd';
import {validRoom} from './arena-session.js?v=20270102-accessories';
import {setArenaAvatar} from './arena-identity.js?v=20261229-avatar-colors';

const $ = id => document.getElementById(id);

function tableRow(table, join, formatLabel) {
  const row = document.createElement('li');
  row.className = 'entry';
  const host = document.createElement('strong'), name = document.createElement('b');
  const avatar = document.createElement('img');
  avatar.className = 'avatar';
  avatar.alt = '';
  avatar.loading = 'lazy';
  avatar.referrerPolicy = 'no-referrer';
  setArenaAvatar(avatar,table.avatarUrl,table.host);
  name.textContent = table.host;
  host.append(avatar, name);
  const format = document.createElement('span'), wait = document.createElement('time');
  format.textContent = formatLabel || formats[table.format].name;
  wait.className = 'time';
  wait.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>—';
  if (Number.isFinite(table.openedAt) && table.openedAt > 0) {
    const opened = new Date(table.openedAt);
    if (Number.isFinite(opened.getTime())) wait.dateTime = opened.toISOString();
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.room = table.id;
  button.className = 'join primary';
  button.innerHTML = 'Join<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg>';
  button.setAttribute('aria-label','Join ' + table.host + ' · ' + format.textContent);
  button.onclick = () => join(false,table,button);
  row.append(host, format, wait, button);
  return row;
}

export function setupPublicTables(join) {
  const visibility = $('table-visibility'), lobby = $('lobby');
  const list = $('open-tables'), status = $('tables-status'), refresh = $('tables-refresh');
  const panel = $('public-tables'), filter = $('tables-filter'), count = $('tables-count'), expand = $('tables-expand');
  const labels = new Map(Array.from(filter.options, option => [option.value, option.label]));
  const syncVisibility = () => {
    const publicTable = visibility.value === 'public';
    $('create-label').textContent = publicTable ? 'Create Public Table' : 'Create Private Table';
    $('visibility-hint').textContent = publicTable
      ? 'Anyone can see your display name and join while you wait.'
      : 'Share your 6-character code from Match Chat to invite an opponent.';
  };
  visibility.addEventListener('change', syncVisibility);
  syncVisibility();

  let request, tables = [], failed = false, last = '';
  function setExpanded(expanded) {
    panel.classList.toggle('expanded',expanded);
    expand.setAttribute('aria-expanded',String(expanded));
    expand.textContent = expanded ? 'Show fewer tables' : 'View all ' + list.childElementCount + ' tables';
  }
  // Keep the clock local. No extra room requests or lost keyboard focus between polls.
  function updateWaits() {
    if (lobby.hidden || document.hidden) return;
    const now = Date.now();
    for (const wait of list.querySelectorAll('time[datetime]')) {
      const seconds = Math.max(0, Math.floor((now - Date.parse(wait.dateTime)) / 1000));
      wait.lastChild.data = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2,'0');
    }
  }
  function render() {
    const visible = tables.filter(t => filter.value === 'all' || t.format === filter.value);
    const key = JSON.stringify(visible);
    if (key !== last) {
      last = key;
      const focused = list.contains(document.activeElement) && document.activeElement.dataset.room;
      list.replaceChildren(...visible.map(table => tableRow(table,join,labels.get(table.format))));
      count.textContent = visible.length;
      expand.hidden = visible.length <= 3;
      setExpanded(!expand.hidden && panel.classList.contains('expanded'));
      if (focused) (list.querySelector('[data-room="'+focused+'"]') || filter).focus({preventScroll:true});
    }
    updateWaits();
    status.hidden = !!visible.length;
    const message = visible.length ? '' : failed ? 'Couldn’t load public tables. Try refreshing the list.'
      : tables.length ? 'No open tables for this format. Try another format.'
      : 'No open tables. Create one to invite a challenger.';
    if (message !== status.textContent) status.textContent = message;
  }
  filter.onchange = () => { setExpanded(false); render(); };
  expand.onclick = () => setExpanded(!panel.classList.contains('expanded'));

  async function update() {
    request?.abort();
    if (lobby.hidden || document.hidden) return;
    const current = request = new AbortController();
    refresh.disabled = true;
    try {
      const res = await fetch('/api/rooms',{cache:'no-store',signal:current.signal});
      if (!res.ok) throw Error();
      const data = await res.json();
      if (current.signal.aborted) return;
      tables = data.tables.filter(t => validRoom(t?.id) && typeof t.format === 'string' && Object.hasOwn(formats,t.format) && typeof t.host === 'string');
      failed = false;
    } catch {
      if (current.signal.aborted) return;
      tables = [];
      failed = true;
    } finally {
      if (current === request) {
        request = null;
        refresh.disabled = false;
      }
    }
    render();
  }
  refresh.onclick = update;
  const watch = new MutationObserver(update);
  watch.observe(lobby,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange', update);
  setInterval(updateWaits, 1000);
  setInterval(update, 20000);
  return {refresh:update, ready:update()};
}

// The same fields serve the three workflows, so switching modes preserves
// format, deck selection and drafts until a player actually enters a game.
export function setupLobbyOptions() {
  const panel = $('lobby-options');
  const actions = {create:'Create Table', join:'Join by Code', practice:'Playtest'};
  let active = null;
  function show(mode) {
    active = mode;
    panel.hidden = !mode;
    for (const key of Object.keys(actions))
      $('open-'+key).setAttribute('aria-expanded',String(key === mode));
    if (!mode) {
      $('join-error').textContent = '';
      return;
    }
    panel.dataset.mode = mode;
    $('options-title').textContent = actions[mode];
    for (const el of panel.querySelectorAll('[data-modes]'))
      el.hidden = !el.dataset.modes.split(' ').includes(mode);
    $('name').setAttribute('form',mode === 'join' ? 'join-form' : 'room-form');
    $('name').required = mode === 'create';
    $('join-error').textContent = '';
  }
  for (const mode of Object.keys(actions)) {
    $('open-'+mode).onclick = () => {
      show(active === mode ? null : mode);
      if (active) {
        const field = active === 'join' ? $('room-code') : active === 'create' && !$('name').value ? $('name') : $('arena-format');
        field.focus({preventScroll:true});
        if (panel.getBoundingClientRect().bottom > innerHeight) panel.scrollIntoView({block:'nearest'});
      }
    };
  }
  function close() {
    const button = $('open-'+active);
    show(null);
    button?.focus();
  }
  $('close-lobby-options').onclick = close;
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
  });
  return show;
}
