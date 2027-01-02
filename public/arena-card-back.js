import {cardBackSrc} from './arena-accessories.js';

const standard = '/assets/dragon-ball-online-card-back.webp?v=burnt-red-1';
const original = '/assets/score-dbz-shenron-r02.webp';

// Only the public deck accessory can override the viewer's preference.
// Never derive the reverse from a concealed card, set, or printing.
export function arenaCardBack(view = globalThis.document?.documentElement?.dataset?.cardView, cardBack) {
  return cardBackSrc(cardBack) || (view === 'classic' ? original : standard);
}

export function setArenaBackImage(image, cardBack) {
  image.dataset.arenaBack = cardBack || '';
  const view = image.ownerDocument.documentElement.dataset.cardView;
  // Wait for the account preference before requesting a template back.
  if (!view && !cardBackSrc(cardBack)) return image.removeAttribute('src');
  image.src = arenaCardBack(view, cardBack);
}

export function setArenaBackStyle(scope, cardBack) {
  const source = cardBackSrc(cardBack);
  // Empty removes a previous override and inherits the viewer's current template.
  scope.style.setProperty('--arena-card-back', source ? `url("${source}")` : '');
}

function syncBacks() {
  const view = document.documentElement.dataset.cardView;
  // Account navigation resolves the initial view (including guest and timeout).
  // Leave the fan without src until then to avoid a flash or a second download.
  if (!view) return;
  document.body.style.setProperty('--arena-card-back', `url("${arenaCardBack(view)}")`);
  // A selected back may use the same URL as a template. Follow the saved choice,
  // not the previous URL, even for cards already moving between piles.
  for (const image of document.querySelectorAll('img[data-arena-back]')) {
    image.hidden = false;
    image.src = arenaCardBack(view, image.dataset.arenaBack);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('dragon:card-view-change', syncBacks);
  syncBacks();
}
