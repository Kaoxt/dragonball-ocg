// This reader only opens the site's published CRD. No third-party viewer or remote file URLs.
const $ = id => document.getElementById(id);
const source = document.querySelector('.crd-download').href;
const pages = $('pdf-pages');
const tools = $('pdf-tools');
const field = $('pdf-page');
const section = $('pdf-section');
const previous = $('pdf-prev');
const next = $('pdf-next');
const message = $('pdf-message');
const fallback = [...message.childNodes];

async function openDocument() {
  message.textContent = 'Opening the Expanded CRD…';
  const pdfjs = await import('./pdfjs-5.4.624/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('./pdfjs-5.4.624/pdf.worker.min.mjs', import.meta.url).href;
  const pdf = await pdfjs.getDocument({url:source, isEvalSupported:false, enableXfa:false}).promise;
  const count = pdf.numPages;
  field.max = count;
  $('pdf-total').textContent = count;
  const first = await pdf.getPage(1);
  const size = first.getViewport({scale:1});
  const slots = Array.from({length:count}, (_, i) => {
    const slot = document.createElement('div');
    slot.className = 'pdf-sheet';
    slot.dataset.page = i + 1;
    slot.style.aspectRatio = size.width + ' / ' + size.height;
    slot.setAttribute('role', 'group');
    slot.setAttribute('aria-label', 'Page ' + (i + 1));
    pages.append(slot);
    return slot;
  });
  let current = 1, zoom = 1, frame;
  const rendered = new Map();
  const pageNumber = n => Math.max(1, Math.min(count, Math.round(Number(n)) || 1));
  function showNumber(n) {
    current = n;
    if (document.activeElement !== field) field.value = n;
    previous.disabled = n === 1;
    next.disabled = n === count;
  }
  function go(n, fraction = 0) {
    const slot = slots[pageNumber(n) - 1];
    pages.scrollTo({top:slot.offsetTop + fraction * slot.clientHeight, left:0, behavior:'instant'});
    showNumber(pageNumber(n));
    schedule();
  }

  // Restore the PDF's internal jump links, including the cover contents and A–Z index.
  async function addLinks(page, slot, token) {
    const annotations = await page.getAnnotations();
    for (const item of annotations) {
      if (item.subtype !== 'Link' || !Array.isArray(item.dest)) continue;
      const [ref, kind, , y] = item.dest;
      const target = await pdf.getPageIndex(ref) + 1;
      if (rendered.get(slot) !== token) return;
      const anchor = document.createElement('a');
      const [x1, y1, x2, y2] = size.convertToViewportRectangle(item.rect);
      anchor.style.left = Math.min(x1,x2) / size.width * 100 + '%';
      anchor.style.top = Math.min(y1,y2) / size.height * 100 + '%';
      anchor.style.width = Math.abs(x2-x1) / size.width * 100 + '%';
      anchor.style.height = Math.abs(y2-y1) / size.height * 100 + '%';
      anchor.href = '#page=' + target;
      anchor.setAttribute('aria-label', 'Go to page ' + target);
      anchor.addEventListener('click', e => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        go(target, kind.name === 'XYZ' && y != null ? Math.max(0, 1 - y / size.height) : 0);
      });
      slot.append(anchor);
    }
  }
  function discard(slot) {
    const token = rendered.get(slot);
    rendered.delete(slot);
    token?.task?.cancel();
    slot.replaceChildren();
  }
  async function render(slot, width) {
    const token = {width};
    rendered.set(slot, token);
    try {
      const page = await pdf.getPage(Number(slot.dataset.page));
      if (rendered.get(slot) !== token) return;
      const canvas = document.createElement('canvas');
      const viewport = page.getViewport({scale:width / size.width});
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      token.task = page.render({canvas, viewport});
      await token.task.promise;
      if (rendered.get(slot) !== token) return;
      token.task = null;
      slot.replaceChildren(canvas);
      await addLinks(page, slot, token);
    } catch (error) {
      if (rendered.get(slot) !== token || error.name === 'RenderingCancelledException') return;
      if (slot.querySelector('canvas')) return;
      const link = document.createElement('a');
      link.href = source + '#page=' + slot.dataset.page;
      link.textContent = 'Open page ' + slot.dataset.page + ' directly in the PDF';
      slot.replaceChildren(link);
    }
  }
  // All pages have the same letter size. Only allocate canvases for the viewport
  // and one page on either side, even on low-memory phones.
  function refresh() {
    frame = null;
    const height = slots[1].offsetTop - slots[0].offsetTop;
    const top = pages.scrollTop - slots[0].offsetTop;
    const start = Math.max(0, Math.floor(top / height) - 1);
    const end = Math.min(count, Math.ceil((top + pages.clientHeight) / height) + 1);
    const width = Math.min(2200, Math.ceil(slots[0].clientWidth * Math.max(1.5, devicePixelRatio)));
    const visible = new Set(slots.slice(start, end));
    for (const [slot, token] of rendered) {
      if (!visible.has(slot) || token.width !== width) discard(slot);
    }
    for (const slot of visible) if (!rendered.has(slot)) render(slot, width);
    showNumber(pageNumber(1 + Math.floor((top + Math.min(height * 0.45, pages.clientHeight * 0.42)) / height)));
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(refresh);
  }
  function resize(factor) {
    const slot = slots[current-1];
    const fraction = Math.max(0, (pages.scrollTop - slot.offsetTop) / slot.clientHeight);
    zoom = Math.min(3, Math.max(0.75, factor));
    pages.style.setProperty('--page-width', Math.floor(Math.min(pages.clientWidth - 16, 930) * zoom) + 'px');
    // Leave enough space for the last page to align at the top even in portrait mode.
    pages.style.setProperty('--pdf-tail', Math.max(0, pages.clientHeight - slot.clientHeight) + 'px');
    $('zoom-out').disabled = zoom <= 0.75;
    $('zoom-in').disabled = zoom >= 3;
    go(current, fraction);
  }
  function fromHash() {
    go(new URLSearchParams(location.hash.slice(1)).get('page') || 1);
  }
  previous.onclick = () => go(current-1);
  next.onclick = () => go(current+1);
  section.onchange = () => {
    if (section.value) go(section.value);
    section.value = '';
  };
  field.onfocus = () => field.select();
  field.onchange = () => {
    field.value = pageNumber(field.value || current);
    go(field.value);
  };
  field.onkeydown = e => {
    if (e.key === 'Enter') field.blur();
    if (e.key === 'Escape') { field.value = current; field.blur(); }
  };
  $('zoom-out').onclick = () => resize(zoom - 0.25);
  $('zoom-in').onclick = () => resize(zoom + 0.25);
  $('zoom-fit').onclick = () => resize(1);
  pages.addEventListener('scroll', schedule, {passive:true});
  pages.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      go(current + (e.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  window.addEventListener('hashchange', fromHash);
  message.hidden = true;
  pages.hidden = tools.hidden = false;
  resize(1);
  fromHash();
  new ResizeObserver(() => resize(zoom)).observe(pages);
}
openDocument().catch(() => {
  pages.hidden = tools.hidden = true;
  message.hidden = false;
  message.replaceChildren('The built-in viewer could not open the document. ', ...fallback);
});
