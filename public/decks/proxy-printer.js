import {perSheet, proxyPDF, sheetLayout} from './proxy-pdf.js';

const normalize = text => text.trim().toLowerCase().replace(/[’‘]/g, "'");
const printing = card => [card.set, card.number != null && '#' + card.number].filter(Boolean).join(' ');
const limit = 99;

// A pasted list is applied atomically. Never guess which printing to use
// when several cards share a name.
export function addProxyList(rows, catalog, text) {
  const next = rows.map(row => ({...row}));
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [, count = 1, query] = line.trim().match(/^(?:(\d+)\s*[x×]?\s+)?(.+)$/i);
    const key = normalize(query);
    const byId = catalog.find(row => normalize(row.id) === key);
    const matches = byId ? [byId] : catalog.filter(row => normalize(row.name) === key);
    if (!matches.length) throw Error(`No card found for “${query}”. Try searching above.`);
    if (matches.length > 1) throw Error(`Several cards match “${query}”. Use the card ID or choose a printing above.`);
    const card = matches[0];
    const existing = next.find(row => normalize(row.id) === normalize(card.id));
    const qty = (existing?.qty || 0) + Number(count);
    if (!Number(count) || qty > limit) throw Error(`Choose 1–${limit} copies of ${card.name}.`);
    if (existing) existing.qty = qty;
    else next.push({...card, qty});
  }
  return next;
}

// Work at 300 dpi in one reusable canvas. A landscape face is turned on
// its side so all nine cards keep their original aspect ratio on the sheet.
async function encodeCard(canvas, row, ink, signal) {
  if (!row.image) throw Error('No artwork available');
  const response = await fetch(row.image, {signal, mode:'same-origin'});
  if (!response.ok) throw Error('Image unavailable');
  // GT composite cards are SVGs with an embedded WebP. Decode via an image
  // element so SVG support does not depend on createImageBitmap.
  const image = new Image();
  const source = URL.createObjectURL(await response.blob());
  const ctx = canvas.getContext('2d', {willReadFrequently:ink});
  ctx.save();
  try {
    image.src = source;
    await image.decode();
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    if (image.width > image.height) {
      ctx.translate(canvas.width, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(image, 0, 0, canvas.height, canvas.width);
    } else ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(source);
    ctx.restore();
  }
  if (ink) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      const light = .2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2];
      data[i] = data[i + 1] = data[i + 2] = (light - 128) * 1.25 + 144;
    }
    ctx.putImageData(pixels, 0, 0);
  }
  const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .94));
  if (jpeg?.type !== 'image/jpeg') throw Error('Encoding failed');
  return jpeg;
}

function preview(sheet, cards, layout, ink) {
  const {pageWidth, pageHeight, width, height, top, left, gap} = layout;
  sheet.style.aspectRatio = pageWidth + '/' + pageHeight;
  sheet.classList.toggle('proxy-ink', ink);
  sheet.replaceChildren();
  for (const [i, row] of cards.entries()) {
    const tile = document.createElement('span');
    tile.style.width = width / pageWidth * 100 + '%';
    tile.style.height = height / pageHeight * 100 + '%';
    tile.style.left = (left + i % 3 * (width + gap)) / pageWidth * 100 + '%';
    tile.style.top = (top + Math.floor(i / 3) * (height + gap)) / pageHeight * 100 + '%';
    const img = new Image();
    img.alt = row.name;
    img.dataset.fixedCardView = '';
    img.onload = () => img.classList.toggle('proxy-wide', img.naturalWidth > img.naturalHeight);
    if (row.image) img.src = row.image;
    tile.append(img);
    sheet.append(tile);
  }
}

export function mount(root, model, signal) {
  root.innerHTML = `
    <div class="proxy-printer">
      <fieldset class="proxy-options">
        <div class="proxy-title"></div>
        <div class="proxy-count"></div>
        <label class="proxy-paper">Paper size
          <select id="proxy-paper"><option value="letter">US Letter · 8.5 × 11 in</option><option value="a4">A4 · 210 × 297 mm</option></select>
        </label>
        <label><input type="checkbox" id="proxy-ink">Ink saver (high-contrast grayscale)</label>
        <label><input type="checkbox" id="proxy-space">Add 1.5 mm between cards</label>
        <details class="proxy-editor">
          <summary>Cards &amp; quantities</summary>
          <p>Changes here only affect this PDF.</p>
          <input type="search" placeholder="Search all cards to add…" aria-label="Find cards to add to print" id="proxy-search">
          <div class="proxy-results"></div>
          <details>
            <summary>Paste a card list</summary>
            <p>Enter one name or ID per line, with an optional quantity.</p>
            <textarea rows="3" aria-label="Card list" placeholder="2 Orange Standing Fist Punch"></textarea>
            <button type="button" class="tool-button" id="proxy-add">Add list</button>
          </details>
          <div class="proxy-error" role="alert"></div>
          <div class="proxy-actions">
            <button type="button" class="tool-button" id="proxy-reset">Reset to deck</button>
            <button type="button" class="tool-button" id="proxy-clear">Clear all</button>
          </div>
          <div class="proxy-list"></div>
        </details>
        <button class="tool-button primary" type="button" id="proxy-download">Download PDF</button>
        <p id="proxy-status" role="status"></p>
        <p>Print at <strong>100% (actual size)</strong> on the selected paper. Cut along the trim marks for 2.5 × 3.5 inch cards.</p>
      </fieldset>
      <div class="proxy-view">
        <div class="proxy-preview"></div>
        <div class="proxy-nav">
          <button class="tool-button" type="button" aria-label="Previous sheet">←</button>
          <span aria-live="polite"></span>
          <button class="tool-button" type="button" aria-label="Next sheet">→</button>
        </div>
      </div>
    </div>`;
  const find = selector => root.querySelector(selector);
  const paper = find('#proxy-paper'), ink = find('#proxy-ink'), space = find('#proxy-space');
  const download = find('#proxy-download'), status = find('#proxy-status');
  const editor = find('.proxy-editor'), list = find('.proxy-list'), error = find('.proxy-error');
  const search = find('#proxy-search'), results = find('.proxy-results');
  const [prev, next] = root.querySelectorAll('.proxy-nav button');
  let rows = model.rows.map(row => ({...row})), copies, layout, page = 0, catalog;
  find('.proxy-title').textContent = model.name || 'Untitled deck';
  if (!rows.length) editor.open = true;

  function clearPDF() {
    const link = status.querySelector('a');
    if (link) setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    status.replaceChildren();
  }
  signal.addEventListener('abort', clearPDF, {once:true});

  function update() {
    copies = rows.flatMap(row => Array(row.qty).fill(row));
    const sheets = Math.ceil(copies.length / perSheet);
    page = Math.max(0, Math.min(page, sheets - 1));
    clearPDF();
    find('.proxy-count').textContent = `${copies.length} ${copies.length === 1 ? 'card' : 'cards'} · ${sheets} ${sheets === 1 ? 'sheet' : 'sheets'}`;
    find('.proxy-nav span').textContent = sheets ? `Sheet ${page + 1} of ${sheets}` : 'No cards selected';
    prev.disabled = page === 0;
    next.disabled = page + 1 >= sheets;
    download.disabled = !copies.length;
    layout = sheetLayout(paper.value, space.checked);
    preview(find('.proxy-preview'), copies.slice(page * perSheet, (page + 1) * perSheet), layout, ink.checked);
  }
  prev.onclick = () => { page--; update(); };
  next.onclick = () => { page++; update(); };
  paper.onchange = ink.onchange = space.onchange = update;

  function label(row) {
    const title = document.createElement('span');
    title.textContent = row.name;
    const info = document.createElement('small');
    info.textContent = printing(row);
    title.append(info);
    return title;
  }

  function renderList() {
    list.replaceChildren();
    for (const row of rows) {
      const entry = document.createElement('label');
      const qty = document.createElement('input');
      qty.type = 'number';
      qty.inputMode = 'numeric';
      qty.min = 0;
      qty.max = limit;
      qty.value = row.qty;
      qty.oninput = () => {
        row.qty = Math.min(limit, Math.max(0, Math.floor(Number(qty.value))));
        if (qty.value !== '' && row.qty !== Number(qty.value)) qty.value = row.qty;
        update();
      };
      qty.onblur = () => { qty.value = row.qty; };
      entry.append(label(row), qty);
      list.append(entry);
    }
    update();
  }

  function add(text) {
    if (!text.trim()) return;
    try {
      rows = addProxyList(rows, catalog ??= model.catalog(), text);
      error.textContent = '';
      search.value = '';
      results.replaceChildren();
      renderList();
      return true;
    } catch (e) {
      error.textContent = e.message;
    }
  }
  search.oninput = () => {
    error.textContent = '';
    results.replaceChildren();
    const query = normalize(search.value);
    if (!query) return;
    catalog ??= model.catalog();
    const matches = catalog.filter(row => normalize(row.name + ' ' + printing(row) + ' ' + row.id).includes(query));
    if (!matches.length) results.textContent = 'No matching cards.';
    if (matches.length > 20) results.textContent = 'Showing 20 matches. Refine your search for more.';
    for (const row of matches.slice(0, 20)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tool-button';
      button.title = row.id;
      button.append(label(row), '+');
      button.onclick = () => { if (add(row.id)) search.focus(); };
      results.append(button);
    }
  };
  find('#proxy-add').onclick = () => {
    const area = find('textarea');
    if (add(area.value)) area.value = '';
  };
  find('#proxy-clear').onclick = () => { rows = []; error.textContent = ''; renderList(); };
  find('#proxy-reset').onclick = () => {
    rows = model.rows.map(row => ({...row}));
    error.textContent = '';
    renderList();
  };
  renderList();

  download.onclick = async () => {
    const options = find('.proxy-options');
    clearPDF();
    options.disabled = true;
    prev.disabled = next.disabled = true;
    const images = [], ids = new Map();
    const canvas = document.createElement('canvas');
    canvas.width = 750;
    canvas.height = 1050;
    const urls = new Set(copies.map(card => card.image));
    let current;
    try {
      for (const row of copies) {
        if (ids.has(row.image)) continue;
        if (signal.aborted) return;
        current = row;
        status.textContent = `Preparing card ${images.length + 1} of ${urls.size}…`;
        const jpeg = await encodeCard(canvas, row, ink.checked, signal);
        ids.set(row.image, images.length);
        images.push(jpeg);
      }
      if (signal.aborted) return;
      current = null;
      const pdf = proxyPDF(images, copies.map(row => ids.get(row.image)), layout);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(pdf);
      link.download = (model.name || 'deck').replace(/[^a-z0-9_-]+/gi, '-') + '-proxies.pdf';
      link.textContent = 'Save PDF again';
      status.replaceChildren('PDF ready. ', link);
      link.click();
    } catch {
      if (!signal.aborted) status.textContent = current
        ? `Couldn’t load ${current.name}. Retry or set its quantity to zero.`
        : 'Couldn’t create the PDF. Try printing fewer cards.';
    } finally {
      canvas.width = 0;
      options.disabled = false;
      prev.disabled = page === 0;
      next.disabled = (page + 1) * perSheet >= copies.length;
    }
  };
}
