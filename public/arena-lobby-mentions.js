import {element} from './decks/presentation.js?v=20261228-avatars';

const boundary = /[\s([{,:;!?]/;
const continuation = /^(?:[\p{L}\p{M}\p{N}_@/]|[.-][\p{L}\p{N}_])/u;

// Chat stays plain text. Only a deliberate selection binds a display name
// (including spaces or duplicate names) to a specific public forum member.
export function setupLobbyMentions(input, profileImage) {
  const tag = document.getElementById('lobby-tag');
  const picker = document.getElementById('lobby-mention-picker');
  const list = document.getElementById('lobby-mention-list');
  const status = document.getElementById('lobby-mention-status');
  let tags = [], previous = input.value, timer, request, active = -1, composing = false;

  function syncTags() {
    const value = input.value;
    if (previous === value) return;
    // Move intact tags with the edited text. Release the ID if a tag is edited.
    const delta = value.length - previous.length;
    let start = 0, end = previous.length;
    while (start < end && start < input.selectionStart && previous[start] === value[start]) start++;
    while (end > start && end+delta > start && previous[end-1] === value[end+delta-1]) end--;
    tags = tags.filter(tag => {
      if (tag.start >= end) { tag.start += delta; tag.end += delta; }
      else if (tag.end > start) return false;
      return (!tag.start || boundary.test(value[tag.start-1])) && !continuation.test(value.slice(tag.end));
    });
    previous = value;
  }

  function close() {
    clearTimeout(timer);
    request?.abort();
    active = -1;
    picker.hidden = true;
    status.textContent = '';
    list.replaceChildren();
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded','false');
  }

  function show(message) {
    picker.hidden = false;
    status.textContent = message;
    input.setAttribute('aria-expanded','true');
  }

  function insert(member, start = input.selectionStart, end = input.selectionEnd) {
    close();
    input.focus();
    const prefix = start && !boundary.test(input.value[start-1]) ? ' ' : '';
    const label = member ? '@' + member.name : '@';
    const after = input.value.slice(end);
    const space = member ? !/^[\s.,!?;:)\]}]/.test(after) : continuation.test(after);
    const text = prefix + label + (space ? ' ' : '');
    if (input.value.length - (end-start) + text.length > input.maxLength)
      return show('Shorten your message to add a tag.');
    input.setRangeText(text,start,end,'end');
    start += prefix.length;
    if (!member) input.setSelectionRange(start+1,start+1);
    syncTags();
    if (member) tags.push({start,end:start+label.length,memberId:member.memberId});
    else suggest();
  }

  function highlight(index) {
    active = index;
    Array.from(list.children).forEach((row,i)=>row.setAttribute('aria-selected',String(i === index)));
    const row = list.children[index];
    input.setAttribute('aria-activedescendant',row.id);
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
  }

  function suggest() {
    close();
    syncTags();
    const value = input.value, end = input.selectionEnd;
    if (composing || document.activeElement !== input || input.selectionStart !== end) return;
    const start = value.lastIndexOf('@',end-1);
    const query = value.slice(start+1,end);
    if (start < 0 || start >= end || (start && !boundary.test(value[start-1])) ||
        tags.some(t=>start >= t.start && start < t.end) || continuation.test(value.slice(end)) ||
        /(?:https?:\/\/|www\.)\S*$/i.test(value.slice(0,start)) ||
        !/^[\p{L}\p{M}\p{N}_.-]{0,50}$/u.test(query)) return;
    const {signal} = request = new AbortController();
    const current = () => !signal.aborted && value === input.value &&
      input.selectionStart === end && input.selectionEnd === end;
    timer = setTimeout(async () => {
      if (!current()) return;
      try {
        const response = await fetch('/api/forum?view=mentionMembers&q=' + encodeURIComponent(query),{cache:'no-store',signal});
        if (!response.ok) throw new Error();
        const {members} = await response.json();
        if (!current()) return;
        members.forEach(({author:name,member_id:memberId,avatar_url:avatarUrl},i) => {
          const row = element('button');
          row.id = list.id + '-' + i;
          row.type = 'button';
          row.tabIndex = -1;
          row.setAttribute('role','option');
          row.append(profileImage(name,avatarUrl),element('span','','@'+name));
          row.onmousedown = event => event.preventDefault();
          row.onclick = () => { if (current()) insert({name,memberId},start,end); };
          row.onpointermove = event => { if (event.pointerType === 'mouse') highlight(i); };
          list.append(row);
        });
        show(members.length ? '' : 'No matching members.');
        if (members.length) highlight(0);
      } catch {
        if (current()) show('Could not load members. Try typing again.');
      }
    },180);
  }

  tag.onmousedown = event => event.preventDefault();
  tag.onclick = () => insert();
  input.addEventListener('input',suggest);
  input.addEventListener('click',suggest);
  input.addEventListener('compositionstart',()=>{ composing = true; close(); });
  input.addEventListener('compositionend',()=>{ composing = false; suggest(); });
  input.addEventListener('blur',event=>{ if (!picker.contains(event.relatedTarget)) close(); });
  input.addEventListener('keydown',event=>{
    if (event.isComposing || composing) return;
    if (event.key === 'Escape' || event.key === 'Tab') { close(); return; }
    if (['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) { close(); return; }
    if (active < 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      list.children[active].click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const n = list.children.length;
      highlight((active + (event.key === 'ArrowDown' ? 1 : -1) + n) % n);
    }
  });
  input.form.addEventListener('submit',close);
  return {
    insert, close,
    load({text = '',mentions = []}) {
      close();
      previous = input.value = text;
      tags = mentions.map(tag=>({...tag}));
      input.setSelectionRange(text.length,text.length);
    },
    selected() { syncTags(); return tags.slice().sort((a,b)=>a.start-b.start); },
  };
}
