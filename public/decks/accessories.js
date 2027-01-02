import {CARD_BACKS, COINS, normalizeCardBack, normalizeCoin} from '../arena-accessories.js';
import {PLAYMATS, normalizePlaymat} from '../arena-playmats.js';

// Keep the original nine mats together, with the three character mats below.
const characterMats = new Set(['gohan-storm', 'gohan-strike', 'buu-candy']);
const categories = {
  cardBack: CARD_BACKS,
  coin: COINS,
  playmat: [...PLAYMATS].sort((a,b) => Number(characterMats.has(a.id)) - Number(characterMats.has(b.id))),
};
function selection(deck) {
  return {
    cardBack: normalizeCardBack(deck.cardBack),
    coin: normalizeCoin(deck.coin),
    playmat: normalizePlaymat(deck.playmat),
  };
}
function item(slot, value) {
  if (slot === 'cardBack' && value === 'default') {
    value = document.documentElement.dataset.cardView === 'classic' ? 'shenron-z' : 'ocg';
  }
  return categories[slot].find(entry => entry.id === value) || categories[slot][0];
}

export function setupAccessories({getDeck, userId, save, closeMenus}) {
  const $ = id => document.getElementById(id);
  const picker = $('accessory-picker');
  const options = $('accessory-options');
  const favorites = $('accessory-favorites');
  const strip = $('accessory-strip').querySelectorAll('button');
  const tabs = $('accessory-tabs').querySelectorAll('button');
  const compact = matchMedia('(max-width:1100px)');
  const favoritesKey = 'ocg-accessories:' + userId;
  let stars = new Set();
  try {
    const keys = JSON.parse(localStorage.getItem(favoritesKey));
    if (Array.isArray(keys)) stars = new Set(keys);
  } catch { /* Favorites can still be used in memory. */ }

  let draft, owner, trigger, category;
  function render() {
    if (owner && owner !== getDeck()) close();
    const current = draft || selection(getDeck());
    for (const tile of strip) {
      const slot = tile.dataset.slot;
      const chosen = item(slot, current[slot]);
      const image = tile.querySelector('img');
      if (slot === 'coin') image.parentElement.dataset.coin = chosen.id;
      if (image.getAttribute('src') !== chosen.src) image.src = chosen.src;
      tile.querySelector('span span').textContent = chosen.name;
      tile.setAttribute('aria-expanded', String(!!draft && slot === category));
    }
    $('customize-deck').setAttribute('aria-expanded',String(!!draft));
  }

  function markSelected() {
    const chosen = item(category, draft[category]);
    for (const option of options.querySelectorAll('.accessory-choice')) {
      option.setAttribute('aria-pressed', String(option.value === chosen.id));
    }
    render();
  }
  function drawOptions() {
    const filtered = favorites.getAttribute('aria-pressed') === 'true';
    for (const tab of tabs) {
      const selected = tab.dataset.slot === category;
      tab.setAttribute('aria-pressed', String(selected));
      if (selected) options.setAttribute('aria-label', tab.textContent);
    }
    options.dataset.slot = category;
    options.replaceChildren();
    for (const {id, name, src} of categories[category]) {
      const key = category + '/' + id;
      if (filtered && !stars.has(key)) continue;
      const cell = document.createElement('div');
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'accessory-choice';
      choice.value = id;
      const frame = document.createElement('span');
      if (category === 'coin') frame.dataset.coin = id;
      const image = new Image();
      image.src = src;
      image.alt = '';
      frame.append(image);
      choice.append(frame, name);
      choice.onclick = () => {
        draft[category] = id;
        markSelected();
      };
      const star = document.createElement('button');
      star.type = 'button';
      star.className = 'accessory-star';
      star.setAttribute('aria-label', 'Favorite ' + name);
      star.setAttribute('aria-pressed', String(stars.has(key)));
      star.append(favorites.querySelector('svg').cloneNode(true));
      star.onclick = () => {
        if (stars.has(key)) stars.delete(key);
        else stars.add(key);
        try { localStorage.setItem(favoritesKey, JSON.stringify([...stars])); } catch { /* In-memory only. */ }
        star.setAttribute('aria-pressed', String(stars.has(key)));
        if (filtered) {
          const next = cell.nextElementSibling || cell.previousElementSibling;
          cell.remove();
          if (!next) drawOptions();
          (next?.querySelector('.accessory-star') || favorites).focus({preventScroll:true});
        }
      };
      cell.append(choice, star);
      options.append(cell);
    }
    if (!options.childElementCount) {
      const empty = document.createElement('p');
      empty.setAttribute('role','status');
      empty.textContent = 'No favorites here yet. Turn off Favorites and tap a star to add one.';
      options.append(empty);
    }
    markSelected();
    options.scrollTop = 0;
    const selected = options.querySelector('.accessory-choice[aria-pressed=true]')?.parentElement;
    if (selected && selected.offsetTop + selected.offsetHeight > options.clientHeight) {
      options.scrollTop = selected.offsetTop + selected.offsetHeight - options.clientHeight + 6;
    }
  }
  function showPicker() {
    if (compact.matches) picker.showModal();
    else picker.show();
  }
  function open(button) {
    closeMenus();
    trigger = button;
    if (!picker.open) {
      owner = getDeck();
      draft = selection(owner);
      favorites.setAttribute('aria-pressed', 'false');
      showPicker();
    }
    category = button.dataset.slot || 'cardBack';
    drawOptions();
    options.querySelector('.accessory-choice[aria-pressed=true]')?.focus({preventScroll:true});
  }
  function close() {
    if (!draft) return;
    picker.close();
    draft = owner = null;
    options.replaceChildren();
    render();
    trigger.focus({preventScroll:true});
  }

  for (const tile of [...strip, $('customize-deck')]) tile.onclick = () => open(tile);
  for (const tab of tabs) tab.onclick = () => {
    category = tab.dataset.slot;
    drawOptions();
  };
  favorites.onclick = () => {
    favorites.setAttribute('aria-pressed', String(favorites.getAttribute('aria-pressed') !== 'true'));
    drawOptions();
  };
  $('accessory-reset').onclick = () => {
    draft = selection({});
    favorites.setAttribute('aria-pressed', 'false');
    drawOptions();
  };
  $('accessory-apply').onclick = () => {
    if (owner === getDeck()) {
      const previous = selection(owner);
      const defaults = selection({});
      let changed = false;
      for (const slot of Object.keys(categories)) {
        if (previous[slot] === draft[slot]) continue;
        if (draft[slot] === defaults[slot]) delete owner[slot];
        else owner[slot] = draft[slot];
        changed = true;
      }
      if (changed) save();
    }
    close();
  };
  $('accessory-close').onclick = close;
  picker.oncancel = event => { event.preventDefault(); close(); };
  picker.onclick = event => {
    if (event.target === picker && event.clientY < picker.getBoundingClientRect().top) close();
  };
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && picker.open && !document.querySelector('dialog:modal')) close();
  });
  compact.addEventListener('change', () => {
    if (!picker.open) return;
    picker.close();
    showPicker();
    drawOptions();
  });
  window.addEventListener('dragon:card-view-change', () => draft ? markSelected() : render());
  return {render, close};
}
