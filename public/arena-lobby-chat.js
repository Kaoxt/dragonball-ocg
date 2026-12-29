import {arenaAvatar, DEFAULT_AVATAR} from './arena-identity.js?v=20261229-default-avatar';
import {element} from './decks/presentation.js?v=20261228-avatars';

const $ = id => document.getElementById(id);
const clock = new Intl.DateTimeFormat(undefined, {hour:'numeric',minute:'2-digit'});

function messageRow({name,avatarUrl,at,text}) {
  const row = element('li','message');
  const avatar = element('img','avatar');
  avatar.alt = '';
  avatar.referrerPolicy = 'no-referrer';
  avatar.onerror = () => { avatar.onerror = null; avatar.src = DEFAULT_AVATAR; };
  avatar.src = arenaAvatar(avatarUrl);
  const detail = element('div'), sender = element('div','sender');
  const time = element('time','',clock.format(at));
  time.dateTime = new Date(at).toISOString();
  sender.append(element('b','',name),time);
  const body = element('p','',text);
  body.dir = 'auto';
  detail.append(sender,body);
  row.append(avatar,detail);
  return row;
}

export function setupLobbyChat() {
  const lobby = $('lobby'), online = $('lobby-online'), messages = $('lobby-messages');
  const form = $('lobby-chat-form'), input = $('lobby-input'), send = $('lobby-send');
  const login = $('lobby-chat-login'), status = $('lobby-chat-status');
  const visible = () => !lobby.hidden && !document.hidden;
  let rows = new Map(), timer, active, sending = false;

  function render(data, sent) {
    const {canPost,signedIn,online:count} = data;
    lobby.classList.add('connected');
    online.textContent = count + (count === 1 ? ' player online' : ' players online');
    form.hidden = !canPost;
    login.hidden = signedIn;
    status.textContent = signedIn && !canPost ? 'Posting is unavailable for this account.' : '';
    if (!canPost) input.value = '';

    // Keep existing rows in the live log. Removing expired entries above the
    // reader must not jump to the newest message or announce the entire log.
    const follow = sent || messages.scrollHeight - messages.scrollTop - messages.clientHeight < 24;
    const next = new Map(data.messages.map(message => {
      const key = JSON.stringify(message);
      return [key, rows.get(key) || messageRow(message)];
    }));
    const anchor = !follow && [...rows].find(([key]) => next.has(key))?.[1];
    const top = anchor && anchor.getBoundingClientRect().top;
    for (const [key,row] of rows) if (!next.has(key)) row.remove();
    let index = 0;
    for (const row of next.values()) {
      const current = messages.children[index++];
      if (current !== row) messages.insertBefore(row,current || null);
    }
    rows = next;
    if (follow) messages.scrollTop = messages.scrollHeight;
    else if (anchor) messages.scrollTop += anchor.getBoundingClientRect().top - top;
  }

  async function update(text = '') {
    if (!visible() || sending || (active && !text)) return;
    clearTimeout(timer);
    // A send may supersede a poll, never the other way around. Do not retry
    // a POST when its response is lost, as it may already have been saved.
    active?.abort();
    const request = active = new AbortController();
    const timeout = setTimeout(() => request.abort(),15000);
    sending = send.disabled = !!text;
    const draft = input.value;
    try {
      const response = await fetch('/api/arena-lobby',{
        credentials:'same-origin',cache:'no-store',signal:request.signal,
        ...(text ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})} : {})
      });
      const data = await response.json();
      if (active !== request) return;
      if (!response.ok) {
        if (!text) lobby.classList.remove('connected');
        if (response.status === 401 || response.status === 403) {
          form.hidden = true;
          login.hidden = response.status !== 401;
        }
        status.textContent = data.error || 'Lobby chat is unavailable. Please try again.';
        return;
      }
      if (text && input.value === draft) input.value = '';
      if (visible()) render(data,!!text);
    } catch {
      if (request === active && visible()) {
        if (!text) lobby.classList.remove('connected');
        if (!text) online.textContent = 'Reconnecting…';
        status.textContent = text ? 'Could not confirm your message. Check the chat before sending again.' : 'Reconnecting to lobby chat…';
      }
    } finally {
      clearTimeout(timeout);
      if (active === request) {
        active = null;
        sending = send.disabled = false;
        if (visible()) timer = setTimeout(update,10000);
      }
    }
  }

  form.hidden = true;
  form.onsubmit = event => {
    event.preventDefault();
    if (form.hidden || sending) return;
    input.focus({preventScroll:true});
    const text = input.value.trim();
    if (text) update(text);
  };
  function refresh() {
    clearTimeout(timer);
    if (!visible() && !sending) {
      active?.abort();
      active = null;
    }
    if (visible()) update();
  }
  function accountChanged() {
    active?.abort();
    active = null;
    sending = false;
    form.hidden = true;
    input.value = '';
    refresh();
  }
  new MutationObserver(refresh).observe(lobby,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('dragon:auth-signed-in',accountChanged);
  window.addEventListener('dragon:auth-signed-out',accountChanged);
  refresh();
}
