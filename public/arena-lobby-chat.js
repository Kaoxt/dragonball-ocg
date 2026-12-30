import {setArenaAvatar} from './arena-identity.js?v=20261229-avatar-colors';
import {element} from './decks/presentation.js?v=20261228-avatars';
import {setupLobbyMentions} from './arena-lobby-mentions.js?v=20261229-lobby-members';
import {setupLobbyMedia} from './arena-lobby-media.js?v=20261229-lobby-members';

const $ = id => document.getElementById(id);
const clock = new Intl.DateTimeFormat(undefined, {hour:'numeric',minute:'2-digit'});

function profileImage(name, avatarUrl) {
  const avatar = element('img','avatar');
  avatar.alt = '';
  avatar.referrerPolicy = 'no-referrer';
  setArenaAvatar(avatar,avatarUrl,name);
  return avatar;
}

function messageAction(label,path,action) {
  const button = element('button');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label',label);
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const icon = document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  icon.setAttribute('d',path);
  svg.append(icon);
  button.append(svg);
  button.onclick = action;
  return button;
}

// Touch browsers can leave :hover active after a tap. Track real mouse
// hover separately and keep a held post open after the finger lifts.
function setupMessageActions(messages) {
  let press, opened;
  function cancelPress() {
    if (!press) return;
    clearTimeout(press.timer);
    press = null;
  }
  function close() {
    cancelPress();
    opened?.classList.remove('actions-held');
    opened = null;
  }
  document.addEventListener('pointerdown',event => {
    if (opened?.contains(event.target) && event.target.closest('.message-controls')) return;
    close();
    if (!messages.contains(event.target) || event.pointerType === 'mouse' || !event.isPrimary || event.button !== 0) return;
    const row = event.target.closest('.message.editable');
    if (!row || event.target.closest('button')) return;
    const {pointerId,clientX,clientY} = event;
    press = {pointerId,clientX,clientY,timer:setTimeout(() => {
      if (!row.isConnected) return;
      opened = row;
      row.classList.add('actions-held');
      // Leave room above a partially visible post without scrolling the page.
      const offset = row.getBoundingClientRect().top - messages.getBoundingClientRect().top;
      if (offset < 24 && row.offsetHeight + 24 <= messages.clientHeight) messages.scrollTop += Math.floor(offset - 24);
    },475)};
  },true);
  messages.addEventListener('pointermove',event => {
    if (press && press.pointerId === event.pointerId && Math.hypot(event.clientX-press.clientX,event.clientY-press.clientY) > 10) cancelPress();
  });
  for (const type of ['pointerup','pointercancel']) messages.addEventListener(type,cancelPress);
  messages.addEventListener('contextmenu',event => {
    if ((press || opened) && event.target.closest('.message.editable')) event.preventDefault();
  });
  messages.addEventListener('click',event => {
    // A hold on an attachment should not also follow the image link.
    if (event.detail && opened?.contains(event.target) && event.target.closest('a')) event.preventDefault();
    if (event.target.closest('button')) close();
  },true);
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape') {
      close();
      if (messages.querySelector('.message-controls :focus')) messages.focus({preventScroll:true});
    }
  });
  messages.addEventListener('scroll',cancelPress);
  messages.addEventListener('wheel',close,{passive:true});
  window.addEventListener('blur',close);
  return close;
}

function messageRow(message, editMessage, deleteMessage) {
  const {name,avatarUrl,at,text,mentions = [],editedAt,canEdit,imageUrl} = message;
  const row = element('li','message');
  const detail = element('div'), sender = element('div','sender');
  const time = element('time','',clock.format(at));
  time.dateTime = new Date(at).toISOString();
  sender.append(element('b','',name),time);
  if (editedAt) sender.append(element('span','edited','edited'));
  const body = element('p');
  let offset = 0;
  for (const {start,end} of mentions) {
    body.append(text.slice(offset,start),element('strong','lobby-mention',text.slice(start,end)));
    offset = end;
  }
  body.append(text.slice(offset));
  body.dir = 'auto';
  detail.append(sender,body);
  if (imageUrl) {
    const link = element('a','lobby-attachment'), image = element('img');
    link.href = imageUrl;
    link.target = '_blank';
    link.rel = 'noopener';
    image.alt = 'Image shared by ' + name;
    image.loading = 'lazy';
    image.src = imageUrl;
    link.append(image);
    detail.append(link);
  }
  row.append(profileImage(name,avatarUrl),detail);
  if (canEdit) {
    row.classList.add('editable');
    row.onpointerenter = event => row.classList.toggle('actions-hover',event.pointerType === 'mouse');
    row.onpointerleave = () => row.classList.remove('actions-hover');
    const controls = element('div','message-controls');
    controls.setAttribute('role','group');
    controls.setAttribute('aria-label','Message actions');
    controls.append(
      messageAction('Edit','M14 5l5 5M4 15 16 3a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1Z',() => editMessage(message)),
      messageAction('Delete','M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7',() => deleteMessage(message))
    );
    row.append(controls);
  }
  return row;
}

export function setupLobbyChat(targetId) {
  const lobby = $('lobby'), online = $('lobby-online'), messages = $('lobby-messages');
  const form = $('lobby-chat-form'), input = $('lobby-input'), send = $('lobby-send');
  const login = $('lobby-chat-login'), status = $('lobby-chat-status');
  const members = $('lobby-members'), toggle = $('lobby-members-toggle'), guests = $('lobby-guests');
  const tags = setupLobbyMentions(input,profileImage);
  const media = setupLobbyMedia(input);
  const closeActions = setupMessageActions(messages);
  const editing = $('lobby-editing'), cancel = $('lobby-cancel-edit');
  const visible = () => !lobby.hidden && !document.hidden;
  const following = () => messages.scrollHeight - messages.scrollTop - messages.clientHeight < 24;
  let rows = new Map(), timer, active, sending = false;
  let lastMembers, editId = null, draft = null;

  const contents = () => ({text:input.value,mentions:tags.selected(),imageUrl:media.imageUrl});
  function loadComposer(message = {}) {
    tags.load(message);
    media.close();
    media.setImage(message.imageUrl);
    editing.hidden = !editId;
    send.querySelector('span').textContent = editId ? 'Save' : 'Send';
  }
  function finishEdit(restore = true) {
    editId = null;
    loadComposer(restore && draft ? draft : {});
    draft = null;
  }
  function editMessage(message) {
    if (sending || form.hidden || media.pending) return;
    if (editId && editId !== message.id && !confirm('Discard the changes to your other message?')) return;
    if (editId !== message.id) {
      if (!editId) draft = contents();
      editId = message.id;
      loadComposer(message);
    }
    input.focus();
  }
  function deleteMessage({id}) {
    if (!sending && !form.hidden && confirm('Delete this message from Lobby Chat?')) update({action:'delete',id});
  }
  cancel.onclick = () => { finishEdit(); input.focus(); };

  toggle.onclick = () => {
    const follow = following();
    members.hidden = !members.hidden;
    toggle.setAttribute('aria-expanded', String(!members.hidden));
    if (follow) messages.scrollTop = messages.scrollHeight;
  };

  function renderMembers(data) {
    // Older responses may contain only a count. Never infer presence from messages.
    if (!Array.isArray(data.members) || !data.online) {
      toggle.hidden = members.hidden = true;
      return;
    }
    toggle.hidden = false;
    members.hidden = toggle.getAttribute('aria-expanded') !== 'true';
    const key = JSON.stringify([data.members,data.guests,data.canPost]);
    if (lastMembers === key) return;
    lastMembers = key;
    $('lobby-members-count').textContent = data.online + ' online';
    const items = data.members.map(({name,avatarUrl,memberId}) => {
      const item = element('li');
      const label = element('b','',name);
      label.dir = 'auto';
      const avatar = profileImage(name,avatarUrl);
      avatar.loading = 'lazy';
      if (data.canPost && memberId) {
        const button = element('button');
        button.type = 'button';
        button.title = 'Tag ' + name;
        button.setAttribute('aria-label',button.title);
        button.append(avatar,label);
        button.onclick = () => { if (!sending && !form.hidden) tags.insert({name,memberId}); };
        item.append(button);
      } else item.append(avatar,label);
      return item;
    });
    guests.hidden = !data.guests;
    guests.querySelector('span').textContent = data.guests + (data.guests === 1 ? ' guest' : ' guests');
    members.replaceChildren(...items,guests);
  }

  function disconnected() {
    lobby.classList.remove('connected');
    online.textContent = 'Reconnecting…';
    toggle.hidden = members.hidden = true;
  }

  function render(data, sent) {
    const follow = sent || following();
    const {canPost,signedIn,online:count} = data;
    lobby.classList.add('connected');
    online.textContent = count + ' online across the site';
    renderMembers(data);
    form.hidden = !canPost;
    login.hidden = signedIn;
    status.textContent = signedIn && !canPost ? 'Posting is unavailable for this account.' : '';
    if (!canPost) finishEdit(false);
    else if (editId && !data.messages.some(m=>m.canEdit && m.id === editId)) {
      finishEdit();
      status.textContent = 'That message is no longer available.';
    }

    // Keep existing rows in the live log. Removing expired entries above the
    // reader must not jump to the newest message or announce the entire log.
    const next = new Map(data.messages.map(message => {
      const key = JSON.stringify(message);
      return [key, rows.get(key) || messageRow(message,editMessage,deleteMessage)];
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
    if (targetId) {
      const index = data.messages.findIndex(message => message.id === targetId);
      const target = messages.children[index];
      if (target) target.classList.add('lobby-target');
      else status.textContent = 'That message is no longer in Lobby Chat.';
      (target || status).scrollIntoView({block:'center'});
      targetId = null;
      const url = new URL(location.href);
      url.searchParams.delete('lobbyMessage');
      history.replaceState(history.state,'',url);
    }
  }

  function busy(value) {
    sending = send.disabled = cancel.disabled = input.readOnly = value;
    for (const id of ['lobby-tag','lobby-image','lobby-image-remove','lobby-emoji']) $(id).disabled = value;
  }

  async function update(post) {
    if (!visible() || sending || (active && !post)) return;
    clearTimeout(timer);
    // A send may supersede a poll, never the other way around. Do not retry
    // a POST when its response is lost, as it may already have been saved.
    active?.abort();
    const request = active = new AbortController();
    const timeout = setTimeout(() => request.abort(),15000);
    if (post) busy(true);
    try {
      const response = await fetch('/api/arena-lobby',{
        credentials:'same-origin',cache:'no-store',signal:request.signal,
        ...(post ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(post)} : {})
      });
      const data = await response.json();
      if (active !== request) return;
      if (!response.ok) {
        if (!post) disconnected();
        if (response.status === 401 || response.status === 403) {
          form.hidden = true;
          finishEdit(false);
          login.hidden = response.status !== 401;
        }
        status.textContent = data.error || 'Lobby chat is unavailable. Please try again.';
        return;
      }
      if (post && (post.action !== 'delete' || post.id === editId)) finishEdit();
      if (visible()) render(data,!!post && !post.action);
    } catch {
      if (request === active && visible()) {
        if (!post) disconnected();
        status.textContent = post ? 'Could not confirm the update. Check the chat before trying again.' : 'Reconnecting to lobby chat…';
      }
    } finally {
      clearTimeout(timeout);
      if (active === request) {
        active = null;
        busy(false);
        if (visible()) timer = setTimeout(update,8000);
      }
    }
  }

  form.hidden = true;
  form.onsubmit = event => {
    event.preventDefault();
    if (form.hidden || sending || media.pending) return;
    input.focus({preventScroll:true});
    if (input.value.trim() || media.imageUrl) update({...contents(),...(editId ? {action:'edit',id:editId} : {})});
    else status.textContent = 'Write a message or attach an image.';
  };
  function refresh() {
    clearTimeout(timer);
    if (!visible()) { closeActions(); tags.close(); media.close(); disconnected(); }
    if (!visible() && !sending) {
      active?.abort();
      active = null;
    }
    if (visible()) update();
  }
  function accountChanged() {
    closeActions();
    active?.abort();
    active = null;
    busy(false);
    form.hidden = true;
    finishEdit(false);
    refresh();
  }
  new MutationObserver(refresh).observe(lobby,{attributes:true,attributeFilter:['hidden']});
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('dragon:auth-signed-in',accountChanged);
  window.addEventListener('dragon:auth-signed-out',accountChanged);
  // The navigation rechecks the session on focus, including changes in other tabs.
  let owner = window.DragonSession?.profile?.username;
  window.addEventListener('dragon:session-member',()=>{
    const current = window.DragonSession?.profile?.username ?? null;
    if (owner !== undefined && owner !== current) accountChanged();
    owner = current;
  });
  refresh();
}
