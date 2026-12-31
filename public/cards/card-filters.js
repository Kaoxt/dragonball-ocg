import {cardTypeLabel} from './card-types.js';

const starred = ['Common', 'Promo', 'Uncommon', 'Starter', 'Rare', 'Ultra Rare', 'Uber Rare'];
const extra = ['Hi-Tech', 'Fixed'];
const styles = {Black:'黒', Blue:'青', Namekian:'瑪', Orange:'橙', Red:'赤', Saiyan:'緑', Freestyle:'白'};
const types = ['Main Personality', 'Physical Combat', 'Energy Combat', 'Event', 'Setup', 'Drill', 'Mastery', 'Sensei', 'Dragon Ball', 'Battleground', 'Location'];
const series = {'Dragon Ball Z':'dragon-ball-z.svg', 'Dragon Ball GT':'dragon-ball-gt.webp'};

// The first release predates the catalog's rarity field. Use the printed runs
// in saiyan-saga-sources.json and distinguish the seven Hi-Tech starters.
export function cardRarity(card) {
  if (card.rarity || card.set !== 'Saiyan Saga') return card.rarity;
  if (/^P[1-7]$/.test(card.number)) return 'Promo';
  const n = Number(card.number);
  if (n >= 1 && n <= 60) return 'Common';
  if (n >= 61 && n <= 157) return 'Uncommon';
  if (n >= 158 && n <= 178) return 'Starter';
  if (n >= 179 && n <= 185) return 'Hi-Tech';
  if (n >= 186 && n <= 246) return 'Rare';
  if (n >= 247 && n <= 250) return 'Ultra Rare';
}

export function createCardFilters(document, window, catalog) {
  const $ = id => document.getElementById(id);
  const make = (tag, className, text = '') => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const label = (key, value) => key === 'type' ? cardTypeLabel(value) : value;
  const choices = new Map();
  const withCatalogValues = (key, values) => [...new Set([...values, ...catalog.map(card => card[key])])];
  const sets = {
    rarity: [...starred, ...extra],
    style: withCatalogValues('style', Object.keys(styles)),
    type: ['', ...withCatalogValues('type', types)],
    series: ['', ...Object.keys(series)]
  };

  function ball(value) {
    const count = starred.indexOf(value) + 1;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'rarity-ball');
    use.setAttribute('href', '/cards/rarity.svg#stars-' + count);
    svg.append(use);
    return svg;
  }

  for (const [key, values] of Object.entries(sets)) {
    const buttons = new Map();
    choices.set(key, buttons);
    for (const value of values) {
      const name = label(key, value) || (key === 'type' ? 'All types' : 'All');
      if (value) {
        const option = make('option', '', name);
        option.value = value;
        $(key).add(option);
      }
      const button = make('button', 'slope');
      button.type = 'button';
      button.value = value;
      const ink = make('span', 'ink');
      if (key === 'rarity' && starred.includes(value)) ink.append(ball(value));
      if (key === 'style' && styles[value]) {
        const glyph = make('span', 'style-symbol', styles[value]);
        glyph.lang = 'ja';
        glyph.setAttribute('aria-hidden', 'true');
        ink.append(glyph);
      }
      if (key === 'series' && value) {
        const logo = make('img', '');
        logo.src = '/assets/sets/' + series[value];
        logo.alt = name;
        ink.append(logo);
      } else {
        ink.append(make('span', 'choice-name', name));
      }
      button.append(ink);
      button.onclick = () => {
        const field = $(key);
        if (key === 'series' && field.value === value && value) return;
        field.value = field.value === value ? '' : value;
        field.onchange();
      };
      buttons.set(value, button);
      const row = key === 'rarity' && extra.includes(value) ? 'other-rarities' : key + '-choices';
      $(row).append(button);
    }
  }

  const small = window.matchMedia('(max-width: 650px)');
  function arrangeGroups() {
    for (const key of ['style','type','series','set']) $(key+'-group').open = !small.matches;
  }
  arrangeGroups();
  small.addEventListener('change', arrangeGroups);

  function showExtra(open) {
    $('other-rarities').hidden = !open;
    $('more-rarities').setAttribute('aria-expanded', String(open));
    $('more-label').textContent = open ? 'Show less' : '+2 more';
  }
  $('more-rarities').onclick = () => showExtra($('other-rarities').hidden);
  window.addEventListener('keydown', event => {
    if (event.key !== '/' || event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented ||
        document.querySelector('dialog[open]') || event.target.closest('input, textarea, select, [contenteditable]')) return;
    event.preventDefault();
    $('query').focus();
  });

  function chip(key, value) {
    const name = label(key, value);
    const button = make('button', 'chip');
    button.type = 'button';
    button.setAttribute('aria-label', 'Remove ' + name);
    if (key === 'rarity' && starred.includes(value)) button.append(ball(value));
    button.append(make('span', '', name));
    button.onclick = () => {
      $(key).value = '';
      $(key).onchange();
      $('filter-toggle').focus({preventScroll:true});
    };
    return button;
  }

  return function updatePanel(activeSet, total, matched) {
    $('card-count').textContent = matched.toLocaleString('en-US');
    const of = matched < total ? 'of ' + total.toLocaleString('en-US') + ' ' : '';
    $('card-count-label').textContent = of + (total === 1 ? 'card' : 'cards');
    const descending = $('order').value === 'desc';
    $('order').setAttribute('aria-pressed', String(descending));
    $('order').title = descending ? 'Sort ascending' : 'Sort descending';
    $('reset-label').textContent = activeSet ? 'Reset filters' : 'Reset all';
    for (const [key, buttons] of choices) {
      for (const [value, button] of buttons) button.setAttribute('aria-pressed', String($(key).value === value));
    }
    if (extra.includes($('rarity').value)) showExtra(true);
    $('style-label').textContent = $('style').value || 'All styles';
    $('type-label').textContent = cardTypeLabel($('type').value) || 'All types';
    $('series-label').textContent = $('series').value || 'All series';
    $('set-label').textContent = $('subset').value || activeSet || 'All sets';
    const active = [];
    if (activeSet) active.push(chip('set', activeSet));
    else if ($('series').value) active.push(chip('series', $('series').value));
    for (const key of ['subset','rarity','style','type']) {
      if ($(key).value) active.push(chip(key, $(key).value));
    }
    $('filter-count').textContent = String(active.length);
    $('filter-count').hidden = $('applied-filters').hidden = active.length === 0;
    $('filter-chips').replaceChildren(...active);
  };
}
