import {catalog} from './cards/catalog.js';

// Keep the private hand marker independent of the card art and the action highlight.
// Cached game records can contain an ID without the card's printed type.
const printedTypes = new Map(catalog.map(card => [card.id, card.type]));
const tagFrame = `
  <g fill="#ff8e0b">
  <path d="M16 1H72Q87 1 87 17V93Q87 97 84 100L68 117Q66 119 63 119H25Q22 119 20 117L4 100Q1 97 1 93V17Q1 1 16 1Z"/></g>
  <g fill="#1a0a05">
  <path d="M17 11H71Q78 11 78 19V91Q78 94 76 96L68 104 44 82 20 104 12 96Q10 94 10 91V19Q10 11 17 11Z"/>
  <path d="M26 106 44 89 62 106 55 106V112H33V106Z"/></g>`;

function badge(category, symbol, round = false) {
  const width = round ? 120 : 88;
  return {
    category,
    markup: `<svg class="hand-type" data-category="${category}" viewBox="0 0 ${width} 120" aria-hidden="true" focusable="false">${round ? '' : tagFrame}${symbol}</svg>`
  };
}

const physical = badge('physical', `
  <circle fill="#ff8e0b" cx="62" cy="57" r="54"/>
  <path fill="#ff8e0b" d="M10 78 29 58 56 8Q79-1 86 4L108 24Q120 42 110 64L63 100 34 118 3 86Z"/>
  <path fill="#1a0a05" d="M12 47Q17 21 48 10 26 21 12 47ZM14 63Q13 47 29 32 20 46 14 63ZM59 104Q86 94 104 76 93 99 59 104Z"/>
  <g fill="#1a0a05" transform="translate(9 8) scale(1.02 1.03)">
  <path d="M0 71 18 57 45 83 29 100ZM22 55 27 52 33 57 28 49 24 34Q24 32 25 30L39 11Q40 9 43 9.5L56 11Q58 11 59 13L70 27Q71 29 66 33C62 37 53 32 47 22L48 28 42 30Q50 35 51 40 53 48 50 58 57 50 56 39 66 45 74 56Q77 62 89 53L81 55Q79 56 77 53L75 49 95 38Q97 36.5 98 40L100 46Q100 48 98 49L74 70Q72 72 60 75Q56 76 49 72L53 76 47 81ZM53 7 64 0Q66-1 69 2L73 6 65 15 61 10Q60 8 53 7ZM68 18 76 9Q77 7 80 10L86 17Q87 18 85 20L73 30Q75 27 68 18ZM67 39 65 36.5 87 19.8Q89 18 91 21L94 27Q95 29 93 30L72 42Q70 43 67 39Z"/></g>`, true);
const energy = badge('energy', `
  <circle cx="63" cy="56" r="54" fill="#ff8e0b"/>
  <path fill="#ff8e0b" d="M16 50 58 20 96 41 85 77 58 101 41 96 2 118 27 85 0 96 15 70Z"/>
  <path fill="#1a0a05" d="M15 41Q22 17 54 10 30 18 15 41ZM59 103Q91 94 108 72 98 100 59 103Z"/>
  <path fill="#1a0a05" d="M66 10C95 3 116 29 109 59Q108 49 104 45 105 67 85 81 89 74 89 66L43 100 65 69 13 108 50 62 8 89 44 48Q35 47 19 56 32 42 54 30 59 26 43 29 58 16 84 22 79 14 66 10Z"/>`, true);
const event = badge('event', `
  <circle cx="60" cy="60" r="53" fill="#ff8e0b"/>
  <path fill="#ff8e0b" d="M33 17Q42 12 44.56 0Q47 12 60 16L94 100Q84 107 80.4 120Q77 106 66 102Z"/>
  <path fill="#1a0a05" d="M15 38Q19 26 34 18 24 28 15 38ZM14 50Q18 83 46 103 13 90 14 50ZM25 59Q31 74 42 85 27 78 25 59ZM78 17Q108 30 105 75 100 39 78 17ZM79 31Q97 44 95 65 91 46 79 31Z"/>
  <g fill="#1a0a05" transform="translate(2 5) scale(1.12 1.1)">
  <path d="M38 0C35 20 26 29 11 35 27 42 34 52 38 73 42 52 50 42 65 35 50 30 42 19 38 0Z M70 47C67 61 61 68 51 73 62 77 68 86 70 100 73 86 79 77 90 73 79 68 73 61 70 47Z"/></g>`, true);
const setup = badge('setup', `
  <g fill="#ff8e0b" transform="translate(15.92 17.92) scale(0.5616 0.5616)">
  <g transform="rotate(13 51 43)">
  <path fill-rule="evenodd" d="M29 4H73Q80 4 80 11V75Q80 82 73 82H29Q22 82 22 75V11Q22 4 29 4Z M60 10 30 50 46 48 42 76 72 36 56 38Z"/></g>
  <path d="M8 87Q8 83 12 83Q16 83 16 87V92H84V87Q84 83 88 83Q92 83 92 87V96Q92 100 88 100H12Q8 100 8 96Z"/></g>`);
const drill = badge('drill', `
  <g fill="#ff8e0b" transform="translate(12.8 12.85) scale(0.624 0.663)">
  <path d="M23 8C29 8 33 12 33 18Q33 23 29 26L29 29Q36 28 42 30L56 30C61 27 66 28 66 33Q66 40 58 39L36 41 38 52 60 50 88 47C93 45 98 40 100 47Q100 52 94 56L86 56 62 61 39 67 37 76 45 71Q50 66 53 71Q55 75 50 78L34 90Q26 96 24 87L20 66 15 42 10 43 13 48C15 53 10 56 6 52L1 43Q-1 39 3 36Q10 31 18 29L18 27C8 21 12 8 23 8Z"/></g>`);
const ally = badge('ally', `
  <g fill="#ff8e0b" transform="translate(14.36 13.24) scale(0.5928 0.6552)">
  <path d="M3 90Q5 77 10 74 14 71 30 68L31 65Q34 68 43 60 36 64 32 62L26 55 23 50 22 54Q18 51 13 51L17 48Q12 45 1 46 7 40 15 38 10 32 0 29 12 22 25 25 24 18 18 10 34 12 42 21 44 16 42 10 54 18 55 31 62 29 68 31 62 34 60 38 65 39 68 41 60 44 57 48L61 49 53 53 47 57 48 65 63 71Q72 74 74 90Z"/>
  <path d="M67 38Q68 35 73 31L72 36 Q78 29 89 26L86 33Q93 31 98 32L93 39Q97 40 100 44L94 46Q96 49 96 54L91 53Q89 61 83 65 80 68 74 64L78 69 92 74Q98 76 99 88H78Q76 75 68 71L61 68 67 66 69 60 62 52 66 51 65 47 73 42Z"/></g>`);
const dragonball = badge('dragonball', `
  <g fill="#ff8e0b" transform="translate(13 16) scale(0.62 0.62)">
  <circle cx="34" cy="22" r="11.5"/>
  <circle cx="66" cy="22" r="11.5"/>
  <circle cx="18" cy="50" r="11.5"/>
  <circle cx="50" cy="50" r="11.5"/>
  <circle cx="82" cy="50" r="11.5"/>
  <circle cx="34" cy="78" r="11.5"/>
  <circle cx="66" cy="78" r="11.5"/></g>`);
const field = badge('field', `
  <g fill="#ff8e0b" transform="translate(14.36 11.68) scale(0.5928 0.6864)">
  <path d="M0 84 25 37 30 42 43 19 68 60 77 47 100 84 76 65 70 78 64 71 44 87 60 66 44 43 32 66 24 54Z"/>
  <circle cx="78" cy="24" r="14"/></g>`);

const badges = new Map([
  ['Physical Combat', physical], ['Energy Combat', energy], ['Event', event], ['Combat', event],
  ['Setup', setup], ['Drill', drill], ['Dragon Ball', dragonball],
  ['Main Personality', ally], ['Personality', ally], ['Ally', ally],
  ['Battleground', field], ['Location', field]
]);

export function handCardType(card) {
  const type = printedTypes.get(card.id) ?? card.type;
  const icon = badges.get(type);
  if (!icon) return null;
  return {...icon, label: icon === ally ? 'Ally' : type};
}
