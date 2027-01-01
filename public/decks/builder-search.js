import {cardRarity} from '../cards/card-filters.js?v=20261231-matte';
import {numberSlug} from '../cards/card-links.js?v=20261231-matte';
import {cardTypeLabel} from '../cards/card-types.js';

const normalize = text => String(text || '').toLowerCase().replace(/[’']/g,'');
const order = new Intl.Collator(undefined,{numeric:true});

export function setupBuilderSearch(document, refresh) {
  const $ = id => document.getElementById(id);
  const filters = ['set','style','type'];
  const options = document.querySelectorAll('.rarity-option');
  let rarity = '', descending = false;

  function showFilters(open) {
    $('search-filters').hidden = !open;
    $('filter-toggle').setAttribute('aria-expanded',String(open));
  }
  function showExtra(open) {
    $('other-rarities').hidden = !open;
    $('more-rarities').setAttribute('aria-expanded',String(open));
    $('more-label').textContent = open ? 'Show less' : '+2 more';
  }
  $('filter-toggle').onclick = () => showFilters($('search-filters').hidden);
  $('more-rarities').onclick = () => showExtra($('other-rarities').hidden);
  for (const option of options) {
    option.onclick = () => {
      rarity = rarity === option.value ? '' : option.value;
      refresh();
    };
  }
  for (const key of filters) $(key).onchange = () => refresh(key);
  $('search-sort').onchange = () => refresh();
  $('search-order').onclick = () => {
    descending = !descending;
    $('search-order').setAttribute('aria-pressed',String(descending));
    $('search-order').title = descending ? 'Sort ascending' : 'Sort descending';
    refresh();
  };
  for (const layout of ['grid','list']) {
    $('search-'+layout).onclick = () => {
      $('card-grid').dataset.layout = layout;
      for (const view of ['grid','list']) $('search-'+view).setAttribute('aria-pressed',String(view === layout));
    };
  }
  $('filters').onsubmit = event => event.preventDefault();
  $('query').oninput = () => refresh();
  $('reset-filters').onclick = $('clear-search-filters').onclick = () => {
    // Destination and sorting aren't filters. Keep both when clearing results.
    for (const key of ['query',...filters]) $(key).value = '';
    rarity = '';
    refresh('type');
    $('query').focus({preventScroll:true});
  };

  function chip(key,value) {
    const label = key === 'type' ? cardTypeLabel(value) : value;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'search-angle search-chip';
    button.setAttribute('aria-label','Remove '+label+' filter');
    button.textContent = label;
    button.onclick = () => {
      if (key === 'rarity') rarity = '';
      else $(key).value = '';
      refresh(key);
      $('filter-toggle').focus({preventScroll:true});
    };
    return button;
  }

  function matchingCards(pool) {
    const style = $('style').value;
    $('style-badge').hidden = !style;
    if (style) $('style-icon').src = '/assets/deck-covers/'+style.toLowerCase()+'.webp';
    for (const option of options) option.setAttribute('aria-pressed', String(option.value === rarity));
    const selected = filters.filter(key => $(key).value).map(key => [key,$(key).value]);
    const chips = selected.map(([key,value]) => chip(key,value));
    if (rarity) chips.push(chip('rarity',rarity));
    $('applied-filters').hidden = !chips.length;
    $('search-chips').replaceChildren(...chips);
    const query = normalize($('query').value.trim());
    const number = numberSlug(query.replace(/^#\s*/,''));
    const exactNumber = query.startsWith('#') || /^\d+$/.test(query);
    const key = $('search-sort').value === 'name' ? 'name' : 'number';
    const direction = descending ? -1 : 1;
    return pool.filter(card =>
      selected.every(([field,value]) => card[field] === value) &&
      (!rarity || cardRarity(card) === rarity) &&
      (!query || numberSlug(card.number) === number ||
        (!exactNumber && normalize(card.name+' '+card.number+' '+(card.rules || '')).includes(query)))
    ).sort((a,b) => direction * order.compare(a[key],b[key]));
  }

  function updatePool(pool) {
    if (rarity && !pool.some(card => cardRarity(card) === rarity)) rarity = '';
  }
  return {showFilters,matchingCards,updatePool};
}
