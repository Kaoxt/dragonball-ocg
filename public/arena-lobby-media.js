import {IMAGE_PATH} from './forum/format.js';

const imagePath = new RegExp('^' + IMAGE_PATH + '$');
const emojis = [
  ['😀','Grinning face'], ['😂','Tears of joy'], ['🤣','Rolling on the floor laughing'], ['😅','Nervous smile'],
  ['😉','Wink'], ['😎','Cool'], ['🤔','Thinking'], ['😮','Surprised'],
  ['😭','Crying'], ['😤','Determined'], ['😈','Smiling devil'], ['🥳','Party face'],
  ['👍','Thumbs up'], ['👎','Thumbs down'], ['👋','Wave'], ['👏','Clap'],
  ['🤝','Handshake'], ['👊','Fist bump'], ['💪','Flex'], ['❤️','Red heart'],
  ['🔥','Fire'], ['⚡','Lightning'], ['💥','Impact'], ['🏆','Trophy']
];

export function setupLobbyMedia(input) {
  const attach = document.getElementById('lobby-image');
  const file = document.getElementById('lobby-image-file');
  const preview = document.getElementById('lobby-image-preview');
  const image = preview.querySelector('img');
  const remove = document.getElementById('lobby-image-remove');
  const status = document.getElementById('lobby-image-status');
  const toggle = document.getElementById('lobby-emoji');
  const picker = document.getElementById('lobby-emojis');
  let imageUrl = null, request = null;

  function setImage(url) {
    request?.abort();
    request = null;
    file.value = '';
    status.textContent = '';
    imageUrl = typeof url === 'string' && imagePath.test(url) ? url : null;
    preview.hidden = !imageUrl;
    if (imageUrl) {
      image.hidden = false;
      image.src = imageUrl;
    } else image.removeAttribute('src');
  }

  async function upload(selected) {
    if (!selected || attach.disabled || input.form.hidden || input.readOnly) return;
    request?.abort();
    const job = request = new AbortController();
    status.textContent = 'Uploading image…';
    const timeout = setTimeout(() => job.abort(), 60000);
    try {
      const encoded = await window.DragonIssueMedia.compress(selected);
      // Compression can still be finishing after a replacement or sign-out.
      if (request !== job) return;
      const bytes = Uint8Array.from(atob(encoded.split(',')[1]), c => c.charCodeAt(0));
      const response = await fetch('/api/forum/images', {
        method:'POST', credentials:'same-origin', headers:{'Content-Type':'image/jpeg'},
        body:bytes, signal:job.signal
      });
      const result = await response.json();
      if (request !== job) return;
      if (!response.ok) throw new Error(result.error || 'Could not upload the image. Try again.');
      if (!imagePath.test(result.url)) throw new Error('The uploaded image could not be attached.');
      setImage(result.url);
      status.textContent = 'Image attached.';
    } catch (error) {
      if (request !== job) return;
      status.textContent = job.signal.aborted ? 'Upload timed out. Try again.' :
        error instanceof TypeError || error instanceof SyntaxError ? 'Could not upload the image. Try again.' : error.message;
    } finally {
      clearTimeout(timeout);
      if (request === job) request = null;
    }
  }

  attach.onclick = () => file.click();
  file.onchange = () => {
    const selected = file.files[0];
    file.value = '';
    upload(selected);
  };
  remove.onclick = () => {
    setImage(null);
    attach.focus({preventScroll:true});
  };
  input.addEventListener('paste', event => {
    const selected = event.clipboardData?.files[0];
    if (attach.disabled || !selected?.type.startsWith('image/')) return;
    event.preventDefault();
    upload(selected);
  });

  function close() {
    picker.hidden = true;
    toggle.setAttribute('aria-expanded','false');
  }
  toggle.onclick = () => {
    if (!picker.hidden) return close();
    picker.hidden = false;
    toggle.setAttribute('aria-expanded','true');
    picker.firstElementChild.focus({preventScroll:true});
  };
  for (const [emoji,name] of emojis) {
    const option = document.createElement('button');
    option.type = 'button';
    option.textContent = emoji;
    option.setAttribute('aria-label',name);
    option.onclick = () => {
      close();
      if (toggle.disabled || input.readOnly) return;
      const start = input.selectionStart, end = input.selectionEnd;
      input.focus({preventScroll:true});
      if (input.value.length - (end-start) + emoji.length > input.maxLength) {
        status.textContent = 'Shorten your message to add this emoji.';
        return;
      }
      input.setRangeText(emoji,start,end,'end');
      input.dispatchEvent(new Event('input',{bubbles:true}));
    };
    picker.append(option);
  }
  function dismiss(event) {
    if (!picker.hidden && !picker.contains(event.target) && !toggle.contains(event.target)) close();
  }
  document.addEventListener('pointerdown',dismiss);
  document.addEventListener('focusin',dismiss);
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape' && !picker.hidden) {
      event.preventDefault();
      close();
      toggle.focus({preventScroll:true});
    }
  });
  input.form.addEventListener('submit',close);
  return {get imageUrl(){return imageUrl;}, get pending(){return !!request;}, setImage, close};
}
