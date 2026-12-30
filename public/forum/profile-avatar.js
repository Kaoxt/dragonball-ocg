(() => {
  'use strict';

  function open({name, avatarUrl, memberId, onSaved}) {
    if (document.getElementById('profile-avatar-dialog')) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'profile-avatar-dialog';
    dialog.setAttribute('aria-labelledby','profile-avatar-title');
    dialog.innerHTML = `
      <form>
        <header>
          ${window.DragonIssueMedia.avatar(name,avatarUrl)}
          <h2 id="profile-avatar-title">Edit Avatar</h2>
          <button type="button" data-close aria-label="Close">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 5l14 14M5 19 19 5"/></svg>
          </button>
        </header>
        <div class="avatar-options">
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
          </div>
          <p class="account-status" role="status" tabindex="-1"></p>
        </div>
        <footer>
          <button type="button" data-close>Cancel</button>
          <button type="submit" disabled>Save Avatar</button>
        </footer>
      </form>`;

    const form = dialog.querySelector('form');
    const upload = form.querySelector('[data-upload]');
    const fallback = form.querySelector('[data-default]');
    const status = form.querySelector('.account-status');
    const save = form.querySelector('[type=submit]');
    const options = form.querySelector('fieldset');
    const editor = window.DragonAvatarCrop.mount(form);
    const lifetime = new AbortController();
    const {signal} = lifetime;
    const close = () => dialog.close();
    const exits = form.querySelectorAll('[data-close]');
    for (const button of exits) button.onclick = close;
    dialog.oncancel = event => { if (options.disabled) event.preventDefault(); };
    dialog.onclose = () => {
      lifetime.abort();
      editor.dispose();
      dialog.remove();
    };
    window.addEventListener('hashchange',close,{signal});
    window.addEventListener('dragon:auth-signed-out',close,{signal});
    window.addEventListener('dragon:session-member',event => {
      if (memberId && event.detail !== memberId) close();
    },{signal});

    options.onchange = () => {
      const reset = form.elements.source.value === 'default';
      upload.hidden = reset;
      fallback.hidden = !reset;
      // Cancel an outstanding decode as well as any crop before switching.
      if (reset) form.querySelector('[data-crop-cancel]').click();
      save.disabled = reset ? !avatarUrl : !editor.ready;
      status.textContent = '';
    };
    function busy(value) {
      options.disabled = value;
      for (const button of exits) button.disabled = value;
      editor.setBusy(value);
      if (upload.hidden) save.disabled = value || !avatarUrl;
    }
    form.onsubmit = async event => {
      event.preventDefault();
      if (save.disabled || options.disabled) return;
      const reset = upload.hidden;
      const request = window.DragonNetwork?.fetch || fetch;
      busy(true);
      status.textContent = reset ? 'Restoring default avatar…' : 'Preparing image…';
      let result;
      try {
        const image = reset ? null : await editor.prepare();
        if (!dialog.open) return;
        if (!reset) status.textContent = 'Uploading avatar…';
        const path = reset ? '/api/auth/avatar-remove' : '/api/auth/avatar';
        const response = await request(path + (memberId ? '?member=' + encodeURIComponent(memberId) : ''),{
          method:'POST',credentials:'same-origin',headers:{'Content-Type':image?.type || 'application/json'},
          body:image || '{}',signal:AbortSignal.timeout(30000)
        });
        result = await response.json().catch(() => ({}));
        if (!response.ok || (reset ? result.avatarUrl !== '' : !result.avatarUrl)) {
          throw Error(result.error || 'Could not confirm the change. Reload your profile and try again.');
        }
      } catch (error) {
        if (!dialog.open) return;
        busy(false);
        status.textContent = error.name === 'TimeoutError' ? 'The request timed out. Check your profile before retrying.' : error.message;
        status.focus();
        return;
      }
      if (!dialog.open) return;
      close();
      onSaved?.(result.avatarUrl);
      window.dispatchEvent(new Event('dragon:auth-signed-in'));
    };
    document.body.append(dialog);
    dialog.showModal();
  }

  window.DragonProfileAvatar = {open};
})();
