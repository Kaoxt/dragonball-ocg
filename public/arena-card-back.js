// The reverse is a viewer preference, independent of the concealed card or deck.
const standard = '/assets/dragon-ball-online-card-back.webp?v=burnt-red-1';
const original = '/assets/score-dbz-shenron-r01.webp';

export function arenaCardBack(view = globalThis.document?.documentElement?.dataset?.cardView) {
  return view === 'classic' ? original : standard;
}

function syncBacks() {
  const view = document.documentElement.dataset.cardView;
  // Account navigation resolves the initial view (including guest and timeout).
  // Leave the fan without src until then to avoid a flash or a second download.
  if (!view) return;
  const source = arenaCardBack(view);
  document.body.style.setProperty('--arena-card-back', `url("${source}")`);
  // Include backs already in a preview or moving between piles when switching.
  const previous = source === original ? standard : original;
  for (const image of document.querySelectorAll(`img[data-arena-back], img[src="${previous}"]`)) {
    if (image.hasAttribute('data-arena-back')) image.hidden = false;
    image.src = source;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('dragon:card-view-change', syncBacks);
  syncBacks();
}
