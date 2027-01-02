import {readDraft} from './editor-draft.js?v=20261231-shared-editor';

// Plain drafts keep native textarea input. A formatting action opens the
// visual surface in place. Only the textarea's escaped source goes to the API.
export function visualDraft(input, render) {
  const surface = document.createElement('div');
  surface.className = 'forum-visual forum-rich';
  surface.contentEditable = 'true';
  surface.hidden = true;
  surface.setAttribute('role','textbox');
  surface.setAttribute('aria-multiline','true');
  const label = input.getAttribute('aria-label') || input.labels?.[0]?.firstChild?.textContent.trim() || 'Message';
  for (const attr of ['aria-describedby','aria-autocomplete','aria-haspopup']) {
    if (input.hasAttribute(attr)) surface.setAttribute(attr,input.getAttribute(attr));
  }
  input.before(surface);
  const blocked = () => input.readOnly || input.disabled || !!input.form.dataset.busy;
  const selection = () => {
    const sel = getSelection();
    return sel?.rangeCount && surface.contains(sel.anchorNode) && surface.contains(sel.focusNode)
      ? sel.getRangeAt(0) : null;
  };
  const source = () => ({text:input.value,start:input.selectionStart,end:input.selectionEnd});
  const focus = () => (surface.hidden ? input : surface).focus({preventScroll:true});
  let updating = false, composing = false;
  // Mark start and end inside the source before rendering so positions land
  // inside a new style, even when the user is starting with an empty line.
  function paint({text,start,end}) {
    const marker = /[\ue000-\uf8fc]/g;
    let index = 0xe000;
    const reserved = new Set(text.match(marker));
    while (index < 0xf8fc && (reserved.has(String.fromCharCode(index)) || reserved.has(String.fromCharCode(index+1)))) index++;
    const left = String.fromCharCode(index), right = String.fromCharCode(index+1);
    const marked = text.slice(0,start) + left + text.slice(start,end) + right + text.slice(end);
    // A bare URL may touch either marker. Strip the URL-encoded copies
    // from the href as well, so they never become part of a saved link.
    surface.innerHTML = render(marked);
    for (const link of surface.querySelectorAll('a[href]')) {
      const href = link.getAttribute('href');
      link.setAttribute('href',href.replaceAll(encodeURIComponent(left),'').replaceAll(encodeURIComponent(right),''));
    }
    for (const control of surface.querySelectorAll('details')) {
      control.open = true;
      control.querySelector('summary').contentEditable = 'false';
    }
    const walker = document.createTreeWalker(surface,NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let found = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const a = node.data.indexOf(left);
      if (a !== -1) { node.deleteData(a,1); range.setStart(node,a); found++; }
      const b = node.data.indexOf(right);
      if (b !== -1) { node.deleteData(b,1); range.setEnd(node,b); found++; }
    }
    if (found !== 2) {
      // A selection inside literal link/image syntax cannot be kept in its
      // rendered form. Preserve the source without leaking markers into URLs.
      plain(); return;
    }
    if (range.collapsed && !range.startContainer.data) {
      range.startContainer.data = '\u200b';
      range.setStart(range.startContainer,1);
      range.collapse(true);
    }
    input.classList.add('forum-source');
    input.tabIndex = -1;
    if (document.activeElement === input) input.blur();
    input.setAttribute('aria-hidden','true');
    surface.setAttribute('aria-label',label);
    surface.hidden = false;
    focus();
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
  function reset() {
    surface.hidden = true;
    surface.removeAttribute('aria-label');
    surface.replaceChildren();
    input.classList.remove('forum-source');
    input.removeAttribute('tabindex');
    input.removeAttribute('aria-hidden');
  }
  function plain() {
    reset();
    input.focus({preventScroll:true});
  }
  function write(draft) {
    updating = true;
    try {
      const changed = input.value !== draft.text;
      if (changed) input.value = draft.text;
      input.setSelectionRange(draft.start,draft.end);
      if (changed) input.dispatchEvent(new Event('input',{bubbles:true}));
    } finally { updating = false; }
  }
  function save() {
    const range = selection();
    if (!range || composing || blocked()) return;
    const draft = readDraft(surface,range);
    if (input.maxLength >= 0 && draft.text.length > input.maxLength) {
      paint(source());
      input.setCustomValidity('Shorten your message before adding more.');
      input.reportValidity();
      input.setCustomValidity('');
      return;
    }
    if (!surface.textContent.replace(/\u200b/g,'') && !surface.querySelector('img,hr,table')) {
      write({text:'',start:0,end:0});
    } else write(draft);
  }
  // Selection changes are local to this form. Capture them before a toolbar
  // button, a dropdown or the mobile keyboard can take focus away.
  surface.addEventListener('input',event => {event.stopPropagation();save();});
  surface.addEventListener('beforeinput',event=>{
    if (blocked() || event.inputType.startsWith('format')) event.preventDefault();
  });
  surface.addEventListener('blur',event=>{
    input.dispatchEvent(new FocusEvent('blur',{relatedTarget:event.relatedTarget}));
  });
  surface.addEventListener('click',event=>{
    if (event.target.closest('a,summary')) event.preventDefault();
    save();
    input.dispatchEvent(new Event('select'));
  });
  surface.addEventListener('keyup',save);
  surface.addEventListener('pointerup',save);
  surface.addEventListener('compositionstart',()=>{composing=true;input.dispatchEvent(new Event('compositionstart'));});
  surface.addEventListener('compositionend',()=>{composing=false;save();input.dispatchEvent(new Event('compositionend'));});
  surface.addEventListener('keydown',event=>{
    if (composing || event.ctrlKey || event.metaKey || event.altKey) return;
    const handled = !input.dispatchEvent(new KeyboardEvent('keydown',{key:event.key,cancelable:true}));
    if (handled) event.preventDefault();
  });
  // Never insert clipboard HTML into a live document or open a dropped URL.
  surface.addEventListener('drop',event=>event.preventDefault());
  surface.addEventListener('paste',event=>{
    event.preventDefault();
    if (blocked()) return;
    const text = event.clipboardData.getData('text/plain');
    const range = selection();
    if (!text || !range) return;
    const node = document.createTextNode(text);
    range.deleteContents();
    range.insertNode(node);
    range.setStart(node,node.length);
    range.collapse(true);
    save();
  });
  input.addEventListener('focus',()=>{ if (!surface.hidden) focus(); });
  input.addEventListener('input',()=>{
    if (!updating && !surface.hidden && !blocked()) paint(source());
  });
  input.form.addEventListener('reset',reset);
  const attributes = ['aria-controls','aria-activedescendant','required','readonly','disabled'];
  new MutationObserver(()=>{
    for (const key of attributes.slice(0,2)) {
      if (input.hasAttribute(key)) surface.setAttribute(key,input.getAttribute(key));
      else surface.removeAttribute(key);
    }
    surface.setAttribute('aria-required',String(input.required));
    surface.contentEditable = String(!input.disabled && !input.readOnly);
  }).observe(input,{attributes:true,attributeFilter:attributes});
  surface.setAttribute('aria-required',String(input.required));
  // Keep surrounding formatting when the caret moves into a toolbar menu.
  // A second press at the end of a run should resume ordinary typing.
  function marks(range) {
    const active = {};
    const tags = {STRONG:'**',B:'**',EM:'*',I:'*',U:'++',CODE:'`',S:'s',SUB:'sub',SUP:'sup'};
    for (let node=range?.commonAncestorContainer; node && node!==surface; node=node.parentElement) {
      if (node.nodeType!==1) continue;
      const style=node.className.match(/^pm-(font|size|color|highlight|align)-([a-z0-9-]+)$/);
      const name=style?.[1] || tags[node.tagName];
      if (name && !active[name]) active[name]=style?.[2] || true;
    }
    return active;
  }
  return {
    surface, focus, plain, blocked,
    marks: () => marks(selection()),
    current(withBlock = false) {
      const range = !surface.hidden && selection();
      if (!range) return source();
      const draft = {...readDraft(surface,range),marks:marks(range)};
      // Capture the whole outer block before a touch on the toolbar moves
      // focus. Its source includes the fences, not just the visible text.
      if (withBlock) {
        let node = range.commonAncestorContainer;
        while (node!==surface && node.parentNode!==surface) node=node.parentNode;
        if (node!==surface && (node.matches?.('blockquote,pre,ul,ol,.pm-box,.pm-spoiler,.pm-table') || node.querySelector?.('img'))) {
          const block = document.createRange();
          block.selectNode(node);
          const {start,end}=readDraft(surface,block);
          draft.block={start,end};
        }
      }
      return draft;
    },
    show(draft, transient = false) {
      if (!transient) write(draft);
      paint(draft);
    }
  };
}
