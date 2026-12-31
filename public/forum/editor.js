(() => {
  'use strict';

  const { render, renderMessage, messageStyles, plainMentions, memberIdPattern, IMAGE_PATH, MENTION, escapedAt } = window.DragonForumFormat;
  const icons = {
    'Paragraph style': '<path d="M13 4v16m5-16v16M20 4H9a5 5 0 0 0 0 10h4" stroke-width="2.4"/><path d="M13 4H9a5 5 0 0 0 0 10h4Z" fill="currentColor"/>',
    Insert: '<path fill-rule="evenodd" fill="currentColor" stroke="none" d="M12 1a11 11 0 1 1 0 22 11 11 0 1 1 0-22Zm-1 5v5H6v2h5v5h2v-5h5v-2h-5V6Z"/>',
    'Font size': '<path d="M2 7V4h12v3m-6-3v16m-3 0h6m8-16v16m-3-13 3-3 3 3m-6 10 3 3 3-3"/>',
    'Text color': '<path d="M2 17 8 3l6 14M4 13h8M2 21h12"/><path fill="currentColor" d="M19 11q-6 8 0 8t0-8Z"/>',
    Emoji: '<circle cx="12" cy="12" r="9.5"/><path d="M8.5 9v1m7-1v1M8 14q4 5 8 0"/>',
    'Clear formatting': '<path d="M4 7V4h14v3m-7-3-4 16m-3 0h6m5-6 6 6m0-6-6 6"/>',
    'More formatting': '<path stroke-width="4" d="M4 12h.1m7.9 0h.1m7.9 0h.1"/>',
    Box: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 14h7"/>',
    Spoiler: '<path d="m3 3 18 18M9 5Q17 3 22 12l-3 4M6 7l-4 5q6 9 14 6m-7-8q-2 5 5 5"/>',
    'Horizontal rule': '<path d="M3 12h18"/>',
    Table: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 9h20M2 14h20m-13-11v16"/>',
    Bold: '<path d="M6 4h7a4 4 0 0 1 0 8H6zm0 8h8a4 4 0 0 1 0 8H6z"/>',
    Italic: '<path d="M10 4h10M4 20h10M15 4 9 20"/>',
    Underline: '<path d="M6 3v7a6 6 0 0 0 12 0V3M4 21h16"/>',
    Link: '<path d="m10 13 4-4m-7 5-2 2a4 4 0 0 0 6 6l4-4a4 4 0 0 0 0-6M9 12a4 4 0 0 1 0-6l4-4a4 4 0 0 1 6 6l-2 2" transform="translate(0 -1)"/>',
    Image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m21 15-5-5L5 21"/>',
    Attachment: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.2-9.19a4 4 0 0 1 5.65 5.66l-9.2 9.19a2 2 0 0 1-2.82-2.83l8.49-8.48"/>',
    Folder: '<path d="M3 18V5h6l2 2h9v3M3 19l3-9h16l-3 9z"/>',
    Quote: '<rect x="3" y="4" width="7" height="7" rx="1"/><rect x="14" y="4" width="7" height="7" rx="1"/><path d="M10 10v4a5 5 0 0 1-5 5m16-9v4a5 5 0 0 1-5 5"/>',
    'Bulleted list': '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="3" cy="6" r=".7"/><circle cx="3" cy="12" r=".7"/><circle cx="3" cy="18" r=".7"/>',
    'Numbered list': '<path d="M10 6h11M10 12h11M10 18h11M3 3h1v6M2 9h4M2 14a2 2 0 0 1 4 0c0 2-4 3-4 6h4"/>',
    Code: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>',
    Preview: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  };
  const icon = name => '<svg class="forum-editor-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + icons[name] + '</svg>';
  function canMentionAt(value, caret) {
    // Ignore backticks inside an already selected display name.
    const before = value.slice(0, caret).replace(new RegExp(MENTION, 'gi'), token => ' '.repeat(token.length));
    const lines = before.split('\n');
    let fence = '', fenceLength = 0, inlineLength = 0;
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index], last = index === lines.length - 1;
      if (/^\s*>/.test(line)) { if (last) return false; continue; }
      const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (marker) {
        if (!fence) { fence = marker[1][0]; fenceLength = marker[1].length; }
        else if (marker[1][0] === fence && marker[1].length >= fenceLength && !marker[2].trim()) fence = '';
        if (last) return false;
        continue;
      }
      if (fence) { if (last) return false; continue; }
      for (const run of line.matchAll(/`+/g)) {
        if (!inlineLength && !escapedAt(line, run.index)) inlineLength = run[0].length;
        else if (inlineLength === run[0].length) inlineLength = 0;
      }
    }
    return !fence && !inlineLength;
  }

  const insideMention = (value, caret) => [...value.matchAll(new RegExp(MENTION, 'gi'))].some(match =>
    match[1].length <= 160 && caret > match.index && caret < match.index + match[0].length);

  const mentionBoundary = /[\s([{,:;!?]/;
  const mentionContinuation = /^(?:[\p{L}\p{M}\p{N}_@/]|[.-][\p{L}\p{N}_])/u;
  function mentionQuery(input, value) {
    const start = input.selectionStart, end = input.selectionEnd;
    if (start !== end || input.disabled || input.readOnly || input.form?.dataset.busy) return null;
    const at = value.lastIndexOf('@', end - 1);
    if (at < 0 || at >= end || (at && !mentionBoundary.test(value[at - 1]))) return null;
    // Only replace the word being typed. A space or punctuation finishes a
    // plain @handle, and moving the caret into a word must not split it.
    const query = value.slice(at + 1, end);
    if (query.length > 50 || (query && !/^[\p{L}\p{M}\p{N}_]+(?:[.-][\p{L}\p{M}\p{N}_]+)*$/u.test(query))) return null;
    if (mentionContinuation.test(value.slice(end)) || /(?:https?:\/\/|www\.)\S*$/i.test(value.slice(0, at))) return null;
    if (insideMention(value, end) || !canMentionAt(value, end)) return null;
    return { start: at, end, query, value: input.value };
  }

  const fits = (input, start, end, replacement) => input.maxLength < 0 || input.value.length - (end - start) + replacement.length <= input.maxLength;
  const memberToken = member => '@[' + member.author.replace(/[\\[\]]/g, '\\$&') + '](member:' + member.member_id + ')';

  // Keep the textarea readable and retain the exact account selected, even for
  // names with spaces or duplicates. Only the preview and submitted text need IDs.
  function draftTags(input) {
    let tags = [], previous = input.value || '';
    const remember = (start, text, token) => {
      const end = start + text.length;
      tags = tags.filter(tag => tag.end <= start || tag.start >= end);
      tags.push({start, end, token});
    };
    // Reopen saved tags for editing without changing literal examples or quotes.
    let removed = 0;
    previous = previous.replace(new RegExp(MENTION, 'gi'), (token, label, id, index, value) => {
      if (label.length > 160 || escapedAt(value, index) || !canMentionAt(value, index)) return token;
      const text = plainMentions(token);
      remember(index - removed, text, token);
      removed += token.length - text.length;
      return text;
    });
    if (removed) input.value = previous;

    function changed() {
      const value = input.value;
      if (previous === value) return;
      // Shift tags after the edited range. Editing a name releases its old ID.
      let start = 0, end = previous.length;
      const delta = value.length - previous.length;
      while (start < end && start < input.selectionStart && previous[start] === value[start]) start++;
      while (end > start && end + delta > start && previous[end-1] === value[end+delta-1]) end--;
      // Wrapping a selection in bold or italic moves its contents intact.
      const original = previous.slice(start,end);
      const replacement = value.slice(start,end+delta);
      const wrap = original && replacement.length > original.length ? replacement.indexOf(original) : -1;
      tags = tags.filter(tag => {
        if (tag.start >= end) { tag.start += delta; tag.end += delta; }
        else if (wrap >= 0 && tag.start >= start && tag.end <= end) { tag.start += wrap; tag.end += wrap; }
        else if (tag.end > start) return false;
        return (!tag.start || mentionBoundary.test(value[tag.start-1]) || /[*+]/.test(value[tag.start-1])) &&
          !mentionContinuation.test(value.slice(tag.end));
      });
      previous = value;
    }
    // Names can themselves contain spaces, backticks and @ signs. Keep their
    // offsets but exclude their contents from autocomplete and code detection.
    const masked = () => {
      let value = input.value;
      for (const tag of tags) value = value.slice(0,tag.start) + ' '.repeat(tag.end-tag.start) + value.slice(tag.end);
      return value;
    };
    const encoded = () => {
      changed();
      const prose = masked();
      let value = input.value;
      for (const tag of tags.slice().sort((a,b) => b.start - a.start)) {
        if (canMentionAt(prose, tag.start)) value = value.slice(0,tag.start) + tag.token + value.slice(tag.end);
      }
      return value;
    };
    input.addEventListener('input', changed);
    input.form?.addEventListener('reset', () => { tags = []; previous = input.defaultValue; });
    input.form?.addEventListener('formdata', event => event.formData.set(input.name, encoded()));
    return { encoded, masked, add(start, text, token) { changed(); remember(start, text, token); } };
  }

  function attachImages(input, editor, bar, composer) {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = icon('Image');
    button.title = 'Insert image';
    button.setAttribute('aria-label', 'Insert image');
    button.onmousedown = event => event.preventDefault();
    bar.append(button);
    const picker = document.createElement('input');
    picker.type = 'file'; picker.accept = 'image/jpeg,image/png,image/webp'; picker.hidden = true;
    picker.setAttribute('aria-label', 'Choose an image');
    const status = document.createElement('p');
    status.className = 'forum-editor-upload-status';
    status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const reply = input.form?.id === 'reply-form';
    let drop, pending = false, appendFiles = false;
    if (reply || composer) {
      picker.multiple = true;
      picker.setAttribute('aria-label', 'Choose images');
      drop = document.createElement('button');
      drop.type = 'button';
      drop.className = 'forum-reply-attach';
      drop.title = 'Attach JPG, PNG, or WebP images';
      const prompt = composer ? 'Select files to upload…' : 'Drag images here to attach, or <u>choose files…</u>';
      drop.innerHTML = icon('Attachment') + '<span>' + prompt + '</span>' + icon('Folder');
      drop.onclick = () => { appendFiles = true; picker.click(); };
      editor.append(drop);
      editor.addEventListener('dragover', event => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = pending || input.form.dataset.busy ? 'none' : 'copy';
        drop.classList.toggle('is-dragging', event.dataTransfer.dropEffect === 'copy');
      });
      editor.addEventListener('dragleave', event => {
        if (!editor.contains(event.relatedTarget)) drop.classList.remove('is-dragging');
      });
      editor.addEventListener('drop', event => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        drop.classList.remove('is-dragging');
        upload(Array.from(event.dataTransfer.files), true);
      });
    }
    editor.append(picker, status);
    button.onclick = () => { appendFiles = false; picker.click(); };
    input.form?.addEventListener('submit', event => {
      if (pending) { event.preventDefault(); event.stopImmediatePropagation(); status.textContent = 'Please wait for your image to finish uploading.'; }
    }, true);
    picker.addEventListener('change', () => {
      const files = Array.from(picker.files);
      picker.value = '';
      upload(files, appendFiles);
    });
    async function upload(files, append) {
      if (!files.length || pending || input.readOnly || input.disabled || input.form?.dataset.busy) return;
      // Attachments belong after the draft. The toolbar inserts at the selected text.
      let start = append ? input.value.length : input.selectionStart;
      let end = append ? start : input.selectionEnd;
      pending = true;
      editor.setAttribute('aria-busy', 'true');
      input.readOnly = true;
      const buttons = Array.from(bar.querySelectorAll('button'));
      if (drop) buttons.push(drop);
      const enabled = buttons.filter(control => !control.disabled);
      enabled.forEach(control => { control.disabled = true; });
      if (reply) input.dispatchEvent(new Event('input', { bubbles: true }));
      try {
        for (const file of files) {
          if (!input.isConnected) return;
          const label = file.name.replace(/\.[^.]+$/, '').replace(/[\[\]\\\r\n]/g, ' ').trim().slice(0, 80) || 'Image';
          const template = '\n![' + label + '](/api/forum/images/' + '0'.repeat(36) + ')\n';
          if (!fits(input, start, end, template)) throw new Error('There is not enough room for an image. Shorten your message first.');
          status.textContent = 'Uploading image…';
          const encoded = await window.DragonIssueMedia.compress(file);
          const bytes = Uint8Array.from(atob(encoded.split(',')[1]), c => c.charCodeAt(0));
          const response = await fetch('/api/forum/images', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'image/jpeg' }, body: bytes, signal: AbortSignal.timeout(60000) });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || 'Unable to upload this image. Please try again.');
          if (!new RegExp('^' + IMAGE_PATH + '$').test(result.url || '')) throw new Error('The image could not be inserted. Please try again.');
          if (!input.isConnected) return;
          input.setRangeText('\n![' + label + '](' + result.url + ')\n', start, end, 'end');
          start = end = input.selectionEnd;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        status.textContent = files.length === 1 ? 'Image added. Use Preview to see it before posting.' : 'Images added. Use Preview to see them before posting.';
      } catch (error) {
        status.textContent = ['AbortError', 'TimeoutError'].includes(error.name) ? 'The upload timed out. Please try again.' : error.message;
      } finally {
        pending = false;
        editor.removeAttribute('aria-busy');
        input.readOnly = false;
        enabled.forEach(control => { control.disabled = false; });
        if (reply) input.dispatchEvent(new Event('input', { bubbles: true }));
        if (input.isConnected) input.focus();
      }
    }
    input.form?.addEventListener('reset', () => { status.textContent = ''; });
  }

  function attachMentions(input, editor, bar, tags) {
    const picker = document.createElement('div');
    picker.className = 'forum-mention-picker';
    picker.hidden = true;
    const status = document.createElement('p');
    status.className = 'forum-mention-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const list = document.createElement('div');
    list.id = input.id + '-mentions';
    list.className = 'forum-mention-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Members to tag');
    picker.append(status, list);
    input.after(picker);
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-haspopup', 'listbox');

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = '@';
    button.title = 'Tag a member with @name';
    button.setAttribute('aria-label', 'Tag a member');
    button.setAttribute('aria-controls', list.id);
    button.setAttribute('aria-expanded', 'false');
    button.onmousedown = event => event.preventDefault();
    bar.append(button);

    let current = null, generation = 0, timer = null, members = [], active = -1, composing = false;
    const clear = () => {
      clearTimeout(timer);
      timer = null;
      generation++;
      current = null;
      members = [];
      active = -1;
      picker.hidden = true;
      list.replaceChildren();
      status.textContent = '';
      input.removeAttribute('aria-controls');
      input.removeAttribute('aria-activedescendant');
      button.setAttribute('aria-expanded', 'false');
    };
    const showStatus = message => {
      picker.hidden = false;
      status.textContent = message;
      input.setAttribute('aria-controls', list.id);
      button.setAttribute('aria-expanded', 'true');
    };
    const unchanged = (snapshot, version) => generation === version && current === snapshot && input.isConnected !== false &&
      !input.disabled && !input.readOnly && !input.form?.dataset.busy && input.value === snapshot.value &&
      input.selectionStart === snapshot.end && input.selectionEnd === snapshot.end;
    const setActive = index => {
      active = index;
      [...list.children].forEach((option, i) => option.setAttribute('aria-selected', String(i === active)));
      const option = list.children[active];
      if (option) {
        input.setAttribute('aria-activedescendant', option.id);
        const top = option.offsetTop, bottom = top + option.offsetHeight;
        if (top < list.scrollTop) list.scrollTop = top;
        else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
      } else input.removeAttribute('aria-activedescendant');
    };
    const choose = (index, snapshot = current, version = generation) => {
      const member = members[index];
      if (!snapshot || !member || !unchanged(snapshot, version)) {
        if (snapshot === current && version === generation) clear();
        return;
      }
      const following = input.value.slice(snapshot.end);
      const token = memberToken(member);
      const text = '@' + member.author;
      const space = /^[\s.,!?;:)\]}]/.test(following) ? '' : ' ';
      if (input.maxLength >= 0 && tags.encoded().length - (snapshot.end - snapshot.start) + token.length + space.length > input.maxLength) {
        showStatus('This tag does not fit in your post. Shorten your message first.');
        return;
      }
      clear();
      input.setRangeText(text + space, snapshot.start, snapshot.end, 'end');
      tags.add(snapshot.start, text, token);
      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const showMembers = rows => {
      const seen = new Set();
      members = (Array.isArray(rows) ? rows : []).filter(member => {
        const id = String(member?.member_id || '').toLowerCase();
        const name = String(member?.author || '').replace(/[\u0000\r\n\t]/g, ' ').trim();
        if (!memberIdPattern.test(id) || !name || name.length > 80 || seen.has(id)) return false;
        seen.add(id);
        return true;
      }).slice(0, 8).map(member => ({
        ...member,
        member_id: String(member.member_id).toLowerCase(),
        author: String(member.author).replace(/[\u0000\r\n\t]/g, ' ').trim(),
      }));
      list.replaceChildren();
      const snapshot = current, version = generation;
      members.forEach((member, index) => {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'forum-mention-option';
        option.id = list.id + '-' + index;
        option.tabIndex = -1;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        const avatar = document.createElement('span');
        avatar.className = 'forum-mention-avatar';
        avatar.setAttribute('aria-hidden', 'true');
        if (window.DragonIssueMedia?.avatar) avatar.innerHTML = window.DragonIssueMedia.avatar(member.author, member.avatar_url, member.avatar_color);
        else avatar.textContent = member.author[0].toUpperCase();
        const label = document.createElement('span');
        label.textContent = '@' + member.author;
        option.append(avatar, label);
        option.onpointermove = event => {
          if (event.pointerType === 'mouse' && index !== active) setActive(index);
        };
        // Prevent the compatibility mouse event from moving the text caret.
        // Touch scrolling remains native because no touch/pointer start is cancelled.
        option.onmousedown = event => event.preventDefault();
        option.onclick = () => choose(index, snapshot, version);
        list.append(option);
      });
      showStatus(members.length ? 'Tap a name or use ↑ ↓ and Enter to tag a member.' : 'No matching members. Try another name.');
      setActive(members.length ? 0 : -1);
    };
    const update = () => {
      if (composing || input.isConnected === false || document.activeElement !== input) { clear(); return; }
      const next = mentionQuery(input, tags.masked());
      if (!next) { clear(); return; }
      if (current && current.value === next.value && current.start === next.start && current.end === next.end) return;
      clear();
      current = next;
      const version = generation;
      // Coalesce typing and discard in-flight results after caret, query or page changes.
      timer = setTimeout(async () => {
        timer = null;
        if (!unchanged(next, version) || document.activeElement !== input) return;
        showStatus('Searching members…');
        try {
          const result = await window.DragonForum.api({ view: 'mentionMembers', q: next.query });
          if (!unchanged(next, version) || document.activeElement !== input) return;
          showMembers(result.members);
        } catch (error) {
          if (unchanged(next, version) && document.activeElement === input) showStatus(error?.message || 'Could not load members. Try typing again.');
        }
      }, 180);
    };
    button.onclick = () => {
      input.focus();
      const start = input.selectionStart, end = input.selectionEnd;
      if (insideMention(input.value, start) || insideMention(input.value, end)) {
        clear();
        showStatus('Move outside the existing tag to add another member.');
        return;
      }
      if (!canMentionAt(tags.masked(), start)) {
        clear();
        showStatus('Move outside quoted text or code to tag a member.');
        return;
      }
      const prefix = start && !mentionBoundary.test(input.value[start - 1]) ? ' ' : '';
      const separate = mentionContinuation.test(input.value.slice(end));
      const replacement = prefix + '@' + (separate ? ' ' : '');
      if (!fits(input, start, end, replacement)) {
        clear();
        showStatus('Your post is at its character limit. Shorten it before adding a tag.');
        return;
      }
      input.setRangeText(replacement, start, end, 'end');
      if (separate) input.setSelectionRange(start + prefix.length + 1, start + prefix.length + 1);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    input.addEventListener('input', update);
    input.addEventListener('focus', update);
    input.addEventListener('click', update);
    input.addEventListener('select', update);
    input.addEventListener('compositionstart', () => { composing = true; clear(); });
    input.addEventListener('compositionend', () => { composing = false; update(); });
    input.addEventListener('blur', event => {
      if (!picker.contains(event.relatedTarget)) clear();
    });
    picker.addEventListener('focusout', event => {
      if (event.relatedTarget !== input && !picker.contains(event.relatedTarget)) clear();
    });
    input.addEventListener('keydown', event => {
      if (event.isComposing || composing) return;
      if (event.key === 'Escape' && (current || !picker.hidden)) { event.preventDefault(); clear(); return; }
      if (event.key === 'Tab') { clear(); return; }
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !current || !members.length) return;
      if (!unchanged(current, generation)) { clear(); return; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setActive((active + (event.key === 'ArrowDown' ? 1 : -1) + members.length) % members.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        choose(active);
      }
    });
    input.addEventListener('keyup', event => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) update();
    });
    input.form?.addEventListener('reset', clear);
    input.form?.addEventListener('submit', clear);
  }

  // Keep the native textarea as the draft, selection and form value. Only
  // the private preview and received messages interpret the additional syntax.
  function messageTools(input, bar, preview) {
    const panel = document.createElement('div');
    panel.id = input.id + '-tools';
    panel.className = 'pm-format-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'group');
    bar.after(panel);
    const editor = bar.parentElement;
    let active;
    const close = () => {
      active?.setAttribute('aria-expanded', 'false');
      active = null;
      panel.hidden = true;
      panel.replaceChildren();
    };
    const replace = (text, start = input.selectionStart, end = input.selectionEnd, select = 'select') => {
      close();
      if (input.readOnly || input.disabled || input.form.dataset.busy) return;
      if (!fits(input, start, end, text)) {
        input.setCustomValidity('Shorten your message before adding more formatting.');
        input.reportValidity();
        input.setCustomValidity('');
        return;
      }
      input.setRangeText(text, start, end, select);
      input.focus();
      input.dispatchEvent(new Event('input', {bubbles:true}));
      return true;
    };
    const selected = () => input.value.slice(input.selectionStart, input.selectionEnd);
    const wrap = (left, right = left) => {
      const start = input.selectionStart, text = selected();
      const added = replace((text || 'text').split('\n').map(line => line && left + line + right).join('\n'));
      if (added && !text) input.setSelectionRange(start + left.length, start + left.length + 4);
    };
    const lineStart = () => input.value.slice(0,input.selectionStart).lastIndexOf('\n') + 1;
    const lines = change => {
      const start = lineStart();
      const next = input.value.indexOf('\n',input.selectionEnd);
      const end = next < 0 ? input.value.length : next;
      replace(input.value.slice(start,end).split('\n').map(change).join('\n'),start,end,selected() ? 'select' : 'end');
    };
    const block = (text, placeholder) => {
      const start = input.selectionStart, empty = !selected();
      const before = input.selectionStart > lineStart() ? '\n' : '';
      const after = input.value[input.selectionEnd] === '\n' ? '' : '\n';
      if (replace(before + text + after, start, input.selectionEnd, 'end') && empty && placeholder) {
        const first = start + before.length + text.indexOf(placeholder);
        input.setSelectionRange(first, first + placeholder.length);
      }
    };
    function control(parent, label, glyph, action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = label;
      button.setAttribute('aria-label',label);
      if (glyph) button.innerHTML = icon(glyph);
      if (parent === panel) button.append(label);
      button.onclick = action;
      parent.append(button);
      return button;
    }
    const item = (label, action, glyph) => control(panel,label,glyph,action);
    function dropdown(name, populate, style = '') {
      const button = control(bar,name,name,() => {
        const open = active !== button;
        close();
        if (!open) return;
        active = button;
        button.setAttribute('aria-expanded','true');
        panel.hidden = false;
        panel.className = 'pm-format-panel ' + style;
        panel.setAttribute('aria-label',name);
        populate();
        panel.style.top = button.offsetTop + button.offsetHeight + 4 + 'px';
        panel.style.left = Math.max(0,Math.min(button.offsetLeft,editor.clientWidth-panel.offsetWidth)) + 'px';
        panel.querySelector('[aria-pressed=true],input,button')?.focus({preventScroll:true});
        panel.scrollIntoView({block:'nearest'});
      });
      button.setAttribute('aria-expanded','false');
      button.setAttribute('aria-controls',panel.id);
    }
    editor.addEventListener('focusout',event => {
      if (active && !bar.contains(event.relatedTarget) && !panel.contains(event.relatedTarget)) close();
    });
    editor.addEventListener('keydown',event => {
      if (!active) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        active.focus();
        close();
      } else if (/^Arrow(Up|Down)$/.test(event.key) && event.target.tagName==='BUTTON') {
        const choices = [...panel.querySelectorAll('button')];
        event.preventDefault();
        const step = event.key === 'ArrowUp' ? -1 : 1;
        choices[(choices.indexOf(event.target)+step+choices.length)%choices.length]?.focus();
      }
    });
    input.form.addEventListener('reset',() => { close(); preview.hidden = true; preview.replaceChildren(); });
    dropdown('Paragraph style',() => {
      const current = input.value.slice(lineStart()).match(/^(#{2,6}) /)?.[1].length || 0;
      for (const level of [0,2,3,4,5,6]) {
        const prefix = level ? '#'.repeat(level) + ' ' : '';
        const choice = item(level ? 'Heading ' + level : 'Paragraph',
          () => lines(line => prefix + line.replace(/^#{2,6} /,'')));
        choice.className = 'pm-heading-' + level;
        choice.setAttribute('aria-pressed',String(level === current));
      }
    });
    dropdown('Insert',() => {
      item('Numbered list',() => lines((line,i) => (i+1) + '. ' + line),'Numbered list');
      item('Bulleted list',() => lines(line => '- ' + line),'Bulleted list');
      item('Code block',() => block('~~~\n' + (selected() || 'code') + '\n~~~','code'),'Code');
      for (const label of ['Box','Spoiler']) {
        const key = label.toLowerCase();
        item(label,() => block('['+key+']\n' + (selected() || 'text') + '\n[/'+key+']','text'),label);
      }
      item('Quote',() => lines(line => '> ' + line),'Quote');
      item('Horizontal rule',() => block('---'),'Horizontal rule');
      item('Table',() => block('[table]\n' + (selected().replace(/\t/g,' | ') || 'Heading 1 | Heading 2\nCell 1 | Cell 2') + '\n[/table]','Heading 1'),'Table');
    });
    for (const [name,mark] of [['Bold','**'],['Italic','*'],['Underline','++']])
      control(bar,name,name,() => wrap(mark));
    for (const [name,kind] of [['Font size','size'],['Text color','color']]) {
      dropdown(name,() => {
        for (const value of messageStyles[kind]) {
          const label = value[0].toUpperCase()+value.slice(1);
          item(label,() => wrap('['+kind+'='+value+']','[/'+kind+']')).className = 'pm-'+kind+'-'+value;
        }
      });
    }
    dropdown('Link',() => {
      const field = (name,value) => {
        const el = document.createElement('input');
        el.placeholder = name;
        el.setAttribute('aria-label',name);
        el.value = value;
        panel.append(el);
        return el;
      };
      const title = field('Link text',selected());
      const url = field('Web address',/^https?:\/\//i.test(selected()) ? selected() : '');
      url.inputMode = 'url';
      const error = document.createElement('span');
      error.setAttribute('role','alert');
      panel.append(error);
      const insert = item('Insert link',() => {
        try {
          const target = new URL(url.value.trim());
          if (!['https:','http:'].includes(target.protocol) || target.username || target.password) throw Error();
          const label = (title.value.trim() || target.href).replace(/[\]\r\n]/g,' ');
          replace('[' + label + '](' + target.href + ')');
        } catch {
          error.textContent = 'Enter an HTTP or HTTPS web address.';
          url.focus();
        }
      });
      for (const el of [title,url]) el.onkeydown = e => {
        if (e.key === 'Enter') { e.preventDefault(); insert.click(); }
      };
    },'pm-link-panel');
    dropdown('Emoji',() => {
      for (const symbol of ['🙂','😂','😍','😎','😅','😮','🙌','👍','👏','👊','🔥','❤️','💪','🏆','⭐','🎉'])
        item(symbol,() => replace(symbol,input.selectionStart,input.selectionEnd,'end'));
    },'pm-emoji-panel');
    control(bar,'Clear formatting','Clear formatting',() => {
      const plain = text => text.replace(/^(?:#{2,6} |>\s?|[-*] |\d+\. )/gm,'')
        .replace(/^(?:~~~|---|\[\/?(?:table|box|spoiler)\])(?:\n|$)/gm,'')
        .replace(/\[([^\]\n]+)\]\(https?:\/\/[^\s<>]+\)/gi,'$1')
        .replace(/\[\/?(?:size|color)(?:=[a-z]+)?\]/g,'')
        .replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/\*([^*\n]+)\*/g,'$1')
        .replace(/\+\+([^+\n]+)\+\+/g,'$1').replace(/\x60([^\x60\n]+)\x60/g,'$1');
      if (selected()) replace(plain(selected()));
      else lines(plain);
    });
    dropdown('More formatting',() => {
      item('Inline code',() => wrap('\x60'),'Code');
      item(preview.hidden ? 'Preview' : 'Close preview',() => {
        close();
        preview.hidden = !preview.hidden;
        preview.innerHTML = renderMessage(input.value) || '<p>Nothing to preview yet.</p>';
        if (!preview.hidden) preview.scrollIntoView({block:'nearest'});
        else input.focus();
      },'Preview');
    });
    input.addEventListener('input',() => {
      if (!preview.hidden) preview.innerHTML = renderMessage(input.value);
    });
  }

  function attach(scope) {
    scope.querySelectorAll('textarea[name="body"]').forEach(input => {
      if (input.dataset.editor) return;
      const focused = document.activeElement === input;
      const selection = focused && [input.selectionStart, input.selectionEnd, input.selectionDirection];
      const privateMessage = input.closest('[data-private-message]');
      const composer = !privateMessage && !input.closest('[data-news="true"]') &&
        ['new-topic-form', 'reply-form'].includes(input.form?.id);
      const tags = privateMessage ? { encoded: () => input.value } : draftTags(input);
      input.dataset.editor = '1';
      input.id ||= 'message-' + Math.random().toString(36).slice(2);
      // Keep the real textarea for native validation, mobile selection and FormData.
      const label = input.closest('label');
      if (label) {
        const caption = document.createElement('span');
        caption.textContent = label.firstChild.textContent;
        const name = document.createElement('label');
        name.htmlFor = input.id;
        name.append(caption);
        label.before(name);
        label.replaceWith(input);
      }
      const editor = document.createElement('div');
      editor.className = privateMessage ? 'forum-editor pm-editor' : composer ? 'forum-editor forum-composer' : 'forum-editor';
      input.before(editor);
      const quotes=input.form?.querySelector('.forum-quoted-posts');
      if(quotes)editor.append(quotes);
      editor.append(input);
      const bar = document.createElement('div');
      bar.className = 'forum-editor-tools';
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', 'Message formatting');
      editor.prepend(bar);
      const preview = document.createElement('div');
      preview.className = 'forum-rich forum-editor-preview';
      preview.hidden = true;
      editor.append(preview);
      if (privateMessage) {
        messageTools(input,bar,preview);
        if (focused) {
          input.focus({preventScroll:true});
          input.setSelectionRange(...selection);
        }
        return;
      }
      const items = [['Bold', '**', '**'], ['Italic', '*', '*'], ['Underline', '++', '++'], ['Link', '[', '](https://example.com)'], ['Quote', '> ', ''], ['Bulleted list', '- ', ''], ['Numbered list', '1. ', ''], ['Code', '`', '`']];
      items.forEach(([name, before, after]) => {
        if (name === 'Quote' && input.closest('[data-news="true"]')) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.innerHTML = icon(name);
        button.title = name;
        button.setAttribute('aria-label', name);
        bar.append(button);
        button.onmousedown = event => event.preventDefault();
        button.onclick = () => {
          const start = input.selectionStart, end = input.selectionEnd, selected = input.value.slice(start, end) || 'text';
          let replacement = before + selected + after;
          if (['Quote', 'Bulleted list', 'Numbered list'].includes(name)) {
            replacement = (start && input.value[start - 1] !== '\n' ? '\n' : '') + selected.split('\n').map((line, i) => (name === 'Numbered list' ? (i + 1) + '. ' : before) + line).join('\n');
          }
          if (!fits(input, start, end, replacement)) return;
          input.setRangeText(replacement, start, end, 'select');
          input.focus();
          input.dispatchEvent(new Event('input', { bubbles: true }));
        };
        if (name === 'Underline') attachMentions(input, editor, bar, tags);
        if (name === 'Link') attachImages(input, editor, bar, composer);
      });
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.innerHTML = icon('Preview');
      toggle.title = 'Preview';
      toggle.setAttribute('aria-label', 'Preview');
      toggle.setAttribute('aria-pressed', 'false');
      bar.append(toggle);
      toggle.onclick = () => {
        const show = preview.hidden;
        preview.hidden = !show;
        preview.innerHTML = render(tags.encoded()) || '<p>Nothing to preview yet.</p>';
        toggle.innerHTML = icon('Preview');
        toggle.title = show ? 'Close preview' : 'Preview';
        toggle.setAttribute('aria-label', show ? 'Close preview' : 'Preview');
        toggle.setAttribute('aria-pressed', String(show));
      };
      input.addEventListener('input', () => { if (!preview.hidden) preview.innerHTML = render(tags.encoded()); });
      const hint = document.createElement('p');
      hint.id = input.id + '-hint';
      hint.className = composer ? 'forum-sr-only' : 'issue-note forum-editor-hint';
      hint.textContent = 'Type @name to notify a member when you post. Choose a suggestion for names with spaces or symbols. Tag up to 10 members per post. Select text to format it.';
      editor.append(hint);
      if (focused) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(...selection);
      }
      input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), hint.id].filter(Boolean).join(' '));
    });
  }

  window.DragonForumEditor = { attach };
})();

