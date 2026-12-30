// Work in card-sized units and scale once for the download. The two columns
// can have different row counts because the title shares the left column.
const stepX = 114, stepY = 166, inset = 18, labelHeight = 40;
const ui = '"JetBrains Sans", sans-serif';
const heading = '900 23px "M PLUS 1 Heading", sans-serif';
const quantity = rows => rows.reduce((n, row) => n + row.qty, 0);

function layout(rows) {
  const groups = [
    {title:'Starting cards', cards:rows.filter(row => row.zone === 'starting')},
    {title:'Sensei Deck', cards:rows.filter(row => row.zone === 'sensei')},
    {title:'Life Deck', cards:rows.filter(row => row.zone === 'life')}
  ].filter(group => group.cards.length);
  // In an incomplete deck the Life Deck may be empty or much smaller
  // than the other sections. Give the largest group the full-height grid.
  const longest = Math.max(...groups.map(group => group.cards.length));
  const main = groups.findLast(group => group.cards.length === longest);
  const side = groups.filter(group => group !== main);
  const maxLeft = Math.max(2, Math.ceil(Math.sqrt((rows.length - longest) * 3)));
  const maxRight = Math.min(longest, Math.ceil(Math.sqrt(longest * 3)));
  let best;
  for (let left = 2; left <= maxLeft; left++) {
    const sideHeight = side.reduce((h, group) => h + labelHeight + Math.ceil(group.cards.length / left) * stepY, 0);
    for (let right = 1; right <= maxRight; right++) {
      const mainHeight = labelHeight + Math.ceil(longest / right) * stepY;
      const width = (left + right) * stepX + 2 * inset;
      const height = Math.max(mainHeight, sideHeight + 165) + inset;
      // Minimize unused cells while keeping a landscape composition.
      const score = width * height * (1 + 3 * Math.log(width / height / 1.65) ** 2);
      if (!best || score < best.score) best = {score, left, right, width, height, sideHeight, mainHeight};
    }
  }
  return {...best, main, side};
}

function text(ctx, value, x, y, font, width, color = '#fff', align = 'center') {
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(value, x, y, width);
}

function title(ctx, model, logo, width, height) {
  const scale = Math.min(1.8, width / 246, height / 155);
  const available = (width - 2 * inset) / scale;
  const name = model.name.trim() || 'Untitled deck';
  const summary = [model.style, model.format].filter(Boolean).join('  ·  ');
  ctx.save();
  ctx.font = heading;
  const wrap = Math.max(available, ctx.measureText(name).width / 2.6);
  const lines = [''];
  for (const word of name.split(/\s+/)) {
    const joined = [lines.at(-1), word].filter(Boolean).join(' ');
    if (lines.at(-1) && lines.length < 3 && ctx.measureText(joined).width > wrap) lines.push(word);
    else lines[lines.length - 1] = joined;
  }
  const logoWidth = Math.min(144, available * .6);
  const logoHeight = logoWidth / 2.68;
  const contentHeight = logoHeight + lines.length * 28 + (model.author ? 20 : 0) + (summary ? 20 : 0) + 30;
  const fit = Math.min(scale, height / contentHeight);
  ctx.translate(width / 2, height / 2);
  ctx.scale(fit, fit);
  let y = 10 - contentHeight / 2;
  if (logo) ctx.drawImage(logo, -logoWidth / 2, y, logoWidth, logoHeight);
  else text(ctx, 'DRAGON BALL ONLINE', 0, y + logoHeight / 2, '700 15px ' + ui, available);
  y += logoHeight + 22;
  for (const line of lines) {
    ctx.save();
    ctx.translate(0, y);
    ctx.transform(1, 0, -.24, 1, 0, 0);
    ctx.shadowColor = '#10040a';
    ctx.shadowOffsetY = 4;
    text(ctx, line, 0, 0, heading, available);
    ctx.restore();
    y += 28;
  }
  if (model.author) {
    text(ctx, 'by ' + model.author, 0, y, '600 14px ' + ui, available);
    y += 20;
  }
  text(ctx, summary, 0, y, '600 12px ' + ui, available, '#ffdbe2');
  ctx.restore();
}

function frame(ctx, model, logo, plan) {
  const {width, height, left, right, main, side, sideHeight, mainHeight} = plan;
  const split = left * stepX + inset;
  ctx.fillStyle = '#101216';
  ctx.fillRect(0, 0, width, height);
  const gradient = ctx.createLinearGradient(0, 0, split, height);
  gradient.addColorStop(0, '#d41136');
  gradient.addColorStop(.55, '#690d21');
  gradient.addColorStop(1, '#1f0d16');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, split, height);
  ctx.strokeStyle = 'rgba(255,255,255,.045)';
  ctx.beginPath();
  for (let x = 0; x < width + height; x += 6) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x - height, height);
  }
  ctx.stroke();
  ctx.fillStyle = '#ca1033';
  ctx.fillRect(split, 0, 2, height);
  const titleHeight = height - sideHeight - inset;
  title(ctx, model, logo, split, titleHeight);
  const cells = [];
  function section(group, x, y, columns, alignLeft) {
    const span = columns * stepX - 14;
    const extras = group.cards.filter(row => row.role === 'Backer');
    const count = quantity(group.cards) - quantity(extras);
    const label = group.title.toUpperCase() + '   ' + count + (extras.length ? ' + BACKER' : '');
    ctx.fillStyle = alignLeft ? '#fa204c' : '#ffb7c5';
    ctx.fillRect(x, y + 8, 4, 16);
    text(ctx, label, x + 11, y + 16, '700 15px ' + ui, span - 11, '#fff', 'left');
    if (alignLeft && columns >= 4) {
      text(ctx, 'DRAGONBALLOCG.COM', x + span, y + 16, '700 11px ' + ui, 150, '#c5c9d0', 'right');
    }
    y += labelHeight;
    group.cards.forEach((row, i) => {
      const col = i % columns;
      const length = Math.min(columns, group.cards.length - i + col);
      const offset = alignLeft ? 0 : (columns - length) * stepX / 2;
      cells.push({row, x:x + offset + col * stepX, y:y + Math.floor(i / columns) * stepY});
    });
    return y + Math.ceil(group.cards.length / columns) * stepY;
  }
  let y = titleHeight;
  for (const group of side) y = section(group, inset - 2, y, left, false);
  section(main, split + inset - 2, (height - mainHeight) / 2, right, true);
  return cells;
}

function paintCard(ctx, {row, x, y}, art) {
  ctx.save();
  ctx.translate(x + 50, y + 70);
  ctx.beginPath();
  ctx.roundRect(-50, -70, 100, 140, 6);
  ctx.fillStyle = '#24272d';
  ctx.fill();
  ctx.clip();
  if (art) {
    if (art.naturalWidth > art.naturalHeight) {
      ctx.rotate(-Math.PI / 2);
      ctx.drawImage(art, -70, -50, 140, 100);
    } else ctx.drawImage(art, -50, -70, 100, 140);
  } else {
    const words = row.name.split(/\s+/);
    const half = Math.ceil(words.length / 2);
    text(ctx, words.slice(0, half).join(' '), 0, -22, '700 11px ' + ui, 92);
    text(ctx, words.slice(half).join(' '), 0, -8, '700 11px ' + ui, 92);
    text(ctx, row.set || '', 0, 12, '600 10px ' + ui, 92);
    text(ctx, row.number ? '#' + row.number : row.id, 0, 25, '600 10px ' + ui, 92);
  }
  ctx.restore();
  const role = row.role === 'Main Personality' && row.level ? 'Lv. ' + row.level : row.role;
  const badge = row.qty > 1 ? role + ' × ' + row.qty : role;
  const start = row.zone === 'starting';
  const width = start ? 64 : 26;
  ctx.beginPath();
  ctx.roundRect(x + 50 - width / 2, y + 128, width, 26, 13);
  ctx.fillStyle = '#07080b';
  ctx.fill();
  ctx.strokeStyle = '#ffffffad';
  ctx.lineWidth = 1;
  ctx.stroke();
  text(ctx, start ? badge : String(row.qty), x + 50, y + 141, '700 ' + (start ? 12 : 17) + 'px ' + ui, width - 8);
}

async function image(src, signal) {
  if (!src || signal.aborted) return null;
  const img = new Image();
  return new Promise(resolve => {
    function finish(result) {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      img.onload = img.onerror = null;
      resolve(result);
    }
    function stop() {
      img.removeAttribute('src');
      finish(null);
    }
    const timer = setTimeout(stop, 20000);
    signal.addEventListener('abort', stop, {once:true});
    img.onload = () => finish(img);
    img.onerror = stop;
    img.decoding = 'async';
    img.src = src;
  });
}

// Keep the initial label inside the final face so loading never changes
// the edges or quantity badges in the exported PNG.
function placeholder(ctx, {row,x,y}) {
  ctx.beginPath();
  ctx.roundRect(x+3,y+3,94,134,6);
  ctx.fillStyle = '#24272d';
  ctx.fill();
  const words = row.name.split(/\s+/);
  const middle = Math.ceil(words.length / 2);
  text(ctx,words.slice(0,middle).join(' '),x+50,y+54,'700 12px '+ui,84);
  text(ctx,words.slice(middle).join(' '),x+50,y+70,'700 12px '+ui,84);
  text(ctx,'× '+row.qty,x+50,y+107,'700 18px '+ui,84,'#ffb7c5');
}

async function render(model, progress, signal, canvas, showPreview) {
  const plan = layout(model.rows);
  const scale = Math.min(5, 3200 / plan.width, 3200 / plan.height);
  canvas.width = Math.ceil(plan.width * scale);
  canvas.height = Math.ceil(plan.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.imageSmoothingQuality = 'high';

  // One draw source per edition/Backer URL, even across multiple zones.
  const groups = new Map(model.rows.map(row => [row.image, []]));
  const loaded = new Map();
  for (const img of document.images) {
    if (img.complete && img.naturalWidth) loaded.set(img.currentSrc, img);
  }
  const existing = src => src ? loaded.get(new URL(src, location.href).href) : undefined;
  const queue = [...groups.keys()].map(src => ({src, img:existing(src)}));
  const logoPath = '/assets/news/navigation-logo-456.webp';

  // Start fetching the first cards while the logo and typefaces load.
  const ready = Promise.all([
    existing(logoPath) || image(logoPath, signal),
    document.fonts.load(heading).catch(() => {}),
    document.fonts.load('600 14px ' + ui).catch(() => {}),
    document.fonts.load('700 15px ' + ui).catch(() => {})
  ]).then(([logo]) => {
    if (signal.aborted) return;
    for (const cell of frame(ctx, model, logo, plan)) {
      placeholder(ctx, cell);
      groups.get(cell.row.image).push(cell);
    }
    showPreview();
  });
  // Start transfers before painting already-visible gallery cards. Keep
  // decoding bounded on phones and never detach the gallery's own images.
  let missing = 0;
  async function paint({src,img}) {
    const art = img || await image(src, signal);
    // Let the browser decode off the main thread before drawing. Some
    // browsers reject decode() for a loaded SVG, which can still be drawn.
    await Promise.all([ready, art?.decode().catch(() => {})]);
    if (signal.aborted) return;
    for (const cell of groups.get(src)) {
      if (!art) missing++;
      paintCard(ctx, cell, art);
      progress.value++;
    }
    if (!img) art?.removeAttribute('src');
  }
  function workers(items, limit) {
    return Array.from({length:Math.min(limit, items.length)}, async () => {
      while (!signal.aborted && items.length) await paint(items.shift());
    });
  }
  await Promise.all([
    ready,
    ...workers(queue.filter(item => !item.img), 8),
    ...workers(queue.filter(item => item.img), 2)
  ]);
  if (signal.aborted) return;
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('Image export failed');
  return {blob, width:canvas.width, height:canvas.height, missing};
}

// One successful export per tab. Never persist private decks, cache failed
// art, or reuse a poster after an edit, a card-view switch or a sign-out.
let lastPoster;
window.addEventListener('dragon:auth-signed-out', () => { lastPoster = null; });

export function mount(root, model, signal) {
  if (!model.rows.length) {
    root.textContent = 'Add a card to your deck to create a deck image.';
    return;
  }
  root.innerHTML = `<section class="deck-poster">
    <div class="deck-poster-toolbar">
      <span class="deck-poster-status" role="status"></span>
      <button class="tool-button deck-poster-retry" type="button" hidden>Try again</button>
      <button class="tool-button deck-poster-zoom" type="button" aria-pressed="false" hidden>Zoom in</button>
      <a class="tool-button primary deck-poster-download" hidden>Download PNG</a>
    </div>
    <progress aria-label="Preparing deck image"></progress>
    <div class="deck-poster-preview" hidden><canvas role="img"></canvas><img hidden alt=""></div>
  </section>`;
  const status = root.querySelector('.deck-poster-status');
  const progress = root.querySelector('progress');
  const preview = root.querySelector('.deck-poster-preview');
  const canvas = preview.querySelector('canvas');
  const img = preview.querySelector('img');
  const download = root.querySelector('.deck-poster-download');
  const zoom = root.querySelector('.deck-poster-zoom');
  const retry = root.querySelector('.deck-poster-retry');
  img.alt = model.name + ' — ' + model.rows.map(row => row.qty + ' × ' + row.name).join(', ');
  canvas.setAttribute('aria-label', img.alt);
  const key = JSON.stringify([model.name, model.author, model.style, model.format, model.rows]);
  download.download = (model.name.replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'deck') + '.png';
  let url;
  function releaseCanvas() {
    canvas.hidden = true;
    canvas.width = canvas.height = 0;
  }
  function clear() {
    releaseCanvas();
    img.hidden = true;
    img.onload = null;
    img.removeAttribute('src');
    download.removeAttribute('href');
    if (url) URL.revokeObjectURL(url);
    url = null;
  }
  signal.addEventListener('abort', clear, {once:true});
  function setZoom(active) {
    preview.classList.toggle('zoomed', active);
    preview.tabIndex = active ? 0 : -1;
    zoom.setAttribute('aria-pressed', String(active));
    zoom.textContent = active ? 'Fit image' : 'Zoom in';
    if (!active) preview.scrollTo(0, 0);
  }
  zoom.onclick = () => setZoom(!preview.classList.contains('zoomed'));
  async function generate() {
    clear();
    setZoom(false);
    preview.hidden = zoom.hidden = retry.hidden = download.hidden = true;
    progress.hidden = false;
    progress.max = model.rows.length;
    progress.value = 0;
    status.textContent = 'Preparing deck image…';
    try {
      const cached = lastPoster?.key === key && performance.now() < lastPoster.expires;
      canvas.hidden = cached;
      if (!cached) lastPoster = null;
      const result = cached ? lastPoster.result : await render(model, progress, signal, canvas, () => {
        preview.hidden = zoom.hidden = false;
        status.textContent = 'Loading card artwork…';
      });
      if (signal.aborted) return;
      const {blob, width, height, missing} = result;
      if (!missing && !cached) lastPoster = {key, result, expires:performance.now() + 300000};
      progress.value = progress.max;
      url = URL.createObjectURL(blob);
      // Keep the progressively painted canvas visible until the long-press
      // and download image has loaded. Only one full-size surface stays open.
      img.onload = () => {
        img.hidden = false;
        releaseCanvas();
      };
      img.src = download.href = url;
      preview.hidden = zoom.hidden = download.hidden = false;
      retry.hidden = !missing;
      status.textContent = missing
        ? `Card details replace ${missing} unavailable image${missing === 1 ? '' : 's'}.`
        : `${width} × ${height} px`;
    } catch {
      if (signal.aborted) return;
      clear();
      preview.hidden = zoom.hidden = true;
      status.textContent = 'Could not create the deck image. Please try again.';
      retry.hidden = false;
    } finally {
      progress.hidden = true;
    }
  }
  retry.onclick = generate;
  return generate();
}
