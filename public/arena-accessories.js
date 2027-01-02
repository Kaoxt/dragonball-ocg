// Only public cosmetic IDs are stored. No art URLs are taken from deck or match data.
const root = '/arena/accessories/';
export const CARD_BACKS = [
  ['ocg', 'OCG Classic', '/assets/dragon-ball-online-card-back.webp?v=burnt-red-1'],
  ['shenron-z', 'Shenron Z', '/assets/score-dbz-shenron-r02.webp'],
  ['score-gt', 'Score GT'],
  ['capsule', 'Capsule Corp'],
  ['turtle', 'Turtle School'],
  ['majin', 'Majin'],
  ['crimson', 'Crimson Dragon'],
  ['prince', 'Saiyan Prince'],
  ['ape', 'Great Ape'],
].map(([id, name, src]) => ({id, name, src: src || root + 'back-' + id + '.webp'}));

export const COINS = [
  ['one-star', 'One-Star'],
  ['four-star', 'Four-Star'],
  ['turtle', 'Turtle School'],
  ['shenron', 'Shenron'],
  ['capsule', 'Capsule Corp'],
  ['majin', 'Majin'],
  ['saiyan', 'Saiyan Crest'],
  ['ribbon', 'Red Ribbon'],
  ['ape', 'Great Ape'],
].map(([id, name]) => ({id, name, src: root + 'coin-' + id + '.webp'}));

export const normalizeCardBack = value => CARD_BACKS.some(back => back.id === value) ? value : 'default';
export const normalizeCoin = value => COINS.some(coin => coin.id === value) ? value : 'default';

// An unset preference keeps the original card-view and opening-coin behavior.
export const cardBackSrc = value => CARD_BACKS.find(back => back.id === value)?.src || '';
export function coinSrc(value, side = 'heads') {
  const coin = COINS.find(item => item.id === value);
  if (!coin) return '';
  return side === 'tails' ? root + 'coin-tails.webp' : coin.src;
}
