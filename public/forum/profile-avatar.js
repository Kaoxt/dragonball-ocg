(() => {
  'use strict';

  async function post(path, data) {
    const request = window.DragonNetwork?.fetch || fetch;
    const image = data instanceof Blob;
    const response = await request(path,{
      method:'POST', credentials:'same-origin', signal:AbortSignal.timeout(30000),
      headers:{'Content-Type':image ? data.type : 'application/json'},
      body:image ? data : JSON.stringify(data)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(result.error || 'Could not save your changes. Please try again.');
    return result;
  }

  function showEditor({id,title,avatar = '',fields,saveLabel,memberId,configure,onSaved}) {
    if (document.querySelector('#profile-avatar-dialog,#profile-edit-dialog,#profile-cover-dialog')) return;
    const dialog = document.createElement('dialog');
    dialog.id = id;
    dialog.setAttribute('aria-labelledby',id+'-title');
    dialog.innerHTML = `
      <form>
        <header>
          ${avatar}
          <h2 id="${id}-title">${title}</h2>
          <button type="button" data-close aria-label="Close">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 5l14 14M5 19 19 5"/></svg>
          </button>
        </header>
        <div class="profile-fields">
          ${fields}
          <p class="account-status" role="status" tabindex="-1"></p>
        </div>
        <footer>
          <button type="button" data-close>Cancel</button>
          <button type="submit">${saveLabel}</button>
        </footer>
      </form>`;

    const form = dialog.querySelector('form');
    const status = form.querySelector('.account-status');
    const save = form.querySelector('[type=submit]');
    const editor = configure(form,status,save);
    const lifetime = new AbortController();
    const {signal} = lifetime;
    const close = () => dialog.close();
    const exits = form.querySelectorAll('[data-close]');
    let busy = false;
    function dismiss() {
      if (busy || dialog.hasAttribute('data-closing')) return;
      dialog.setAttribute('data-closing','');
      const animation = dialog.getAnimations?.().find(a => a.animationName === 'profile-dialog-close');
      if (animation) animation.finished.then(close,close);
      else close();
    }
    for (const button of exits) button.onclick = dismiss;
    dialog.oncancel = event => { event.preventDefault(); dismiss(); };
    dialog.onclose = () => {
      lifetime.abort();
      editor.dispose?.();
      dialog.remove();
    };
    window.addEventListener('hashchange',close,{signal});
    window.addEventListener('dragon:auth-signed-out',close,{signal});
    window.addEventListener('dragon:session-member',event => {
      if (memberId && event.detail !== memberId) close();
    },{signal});

    function setBusy(value) {
      busy = save.disabled = value;
      for (const button of exits) button.disabled = value;
      editor.setBusy(value);
    }
    form.onsubmit = async event => {
      event.preventDefault();
      if (save.disabled || busy || dialog.hasAttribute('data-closing')) return;
      setBusy(true);
      let result;
      try {
        result = await editor.submit();
      } catch (error) {
        if (!dialog.open) return;
        setBusy(false);
        status.textContent = error.name === 'TimeoutError' ? 'The request timed out. Check your profile before retrying.' : error.message;
        status.focus();
        return;
      }
      if (!dialog.open) return;
      close();
      onSaved?.(result);
      window.dispatchEvent(new Event('dragon:auth-signed-in'));
    };
    document.body.append(dialog);
    dialog.showModal();
  }

  function editProfile({name,about,memberId}) {
    showEditor({
      id:'profile-edit-dialog',title:'Edit Profile',saveLabel:'Save Changes',memberId,
      fields:`
        <label>Display name
          <input name="displayName" required autofocus minlength="3" maxlength="40" autocomplete="nickname" aria-describedby="profile-name-help">
        </label>
        <small id="profile-name-help">3–40 characters. This won’t change your login username.</small>
        <label>About me
          <textarea name="about" rows="5" maxlength="1000" aria-describedby="profile-about-help"></textarea>
        </label>
        <small id="profile-about-help">Visible on your public profile. Up to 1,000 characters.</small>`,
      configure(form,status) {
        const fields = form.elements;
        fields.displayName.value = name;
        fields.about.value = about || '';
        return {
          setBusy(value) { fields.displayName.readOnly = fields.about.readOnly = value; },
          async submit() {
            status.textContent = 'Saving changes…';
            const result = await post('/api/auth/profile',{
              displayName:fields.displayName.value.trim(),about:fields.about.value.trim(),expectedMemberId:memberId
            });
            if (!result.ok) throw Error('Could not confirm the change. Reload your profile and try again.');
          }
        };
      }
    });
  }

  function open({name,avatarUrl,memberId,onSaved}) {
    showEditor({
      id:'profile-avatar-dialog',title:'Edit Avatar',saveLabel:'Save Avatar',memberId,onSaved,
      avatar:window.DragonIssueMedia.avatar(name,avatarUrl),
      fields:`
        <fieldset>
          <legend>Avatar type</legend>
          <label><input type="radio" name="source" value="upload" checked autofocus> Upload image</label>
          <label><input type="radio" name="source" value="default"> Use default avatar</label>
        </fieldset>
        <div data-default hidden>
          ${window.DragonIssueMedia.avatar(name,'')}
          <p>${avatarUrl?'Saving will remove your custom avatar.':'You’re already using your default avatar.'}</p>
        </div>
        <div data-upload>
          <input id="avatar-file" type="file" aria-label="Avatar image" accept="image/png,image/jpeg,image/webp,image/gif" aria-describedby="avatar-help">
          <small id="avatar-help">PNG, JPG or WebP up to 20 MB. GIF up to 500 KB.</small>
          <div class="avatar-crop-editor" hidden>
            <div class="avatar-crop-frame">
              <canvas width="640" height="640" tabindex="0" role="img" aria-label="Avatar crop preview" aria-describedby="avatar-crop-help"></canvas>
            </div>
            <p id="avatar-crop-help">Drag the image or use the arrow keys to position it.</p>
            <label class="avatar-crop-zoom">Zoom <output for="avatar-crop-zoom">100%</output>
              <input id="avatar-crop-zoom" data-crop-zoom type="range" min="0.25" max="3" step="any" value="1">
            </label>
            <div class="account-form-actions">
              <button data-crop-fit type="button">Fit whole image</button>
              <button data-crop-reset type="button">Center image</button>
              <button data-crop-cancel type="button">Clear</button>
            </div>
            <small data-crop-quality></small>
          </div>
        </div>`,
      configure(form,status,save) {
        const upload = form.querySelector('[data-upload]');
        const fallback = form.querySelector('[data-default]');
        const options = form.querySelector('fieldset');
        const editor = window.DragonAvatarCrop.mount(form);
        options.onchange = () => {
          const reset = form.elements.source.value === 'default';
          upload.hidden = reset;
          fallback.hidden = !reset;
          // Cancel an outstanding decode as well as any crop before switching.
          if (reset) form.querySelector('[data-crop-cancel]').click();
          save.disabled = reset ? !avatarUrl : !editor.ready;
          status.textContent = '';
        };
        return {
          dispose:editor.dispose,
          setBusy(value) {
            options.disabled = value;
            editor.setBusy(value);
            if (upload.hidden) save.disabled = value || !avatarUrl;
          },
          async submit() {
            const reset = upload.hidden;
            status.textContent = reset ? 'Restoring default avatar…' : 'Preparing image…';
            const image = reset ? null : await editor.prepare();
            if (!form.closest('dialog').open) return;
            if (!reset) status.textContent = 'Uploading avatar…';
            const path = reset ? '/api/auth/avatar-remove' : '/api/auth/avatar';
            const result = await post(path + (memberId ? '?member=' + encodeURIComponent(memberId) : ''),image || {});
            if (reset ? result.avatarUrl !== '' : !result.avatarUrl) {
              throw Error('Could not confirm the change. Reload your profile and try again.');
            }
            return result.avatarUrl;
          }
        };
      }
    });
  }

  function editCover(props,coverEditor) {
    showEditor(coverEditor(props,post));
  }
  window.DragonProfileAvatar = {open,editProfile,editCover};
})();
