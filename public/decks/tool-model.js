import {catalog} from '../cards/catalog.js';
import {cardTypeLabel} from '../cards/card-types.js';
import {cardViewImage,isLandscapeCard} from '../cards/card-view.js';
import {gtBackers} from '../cards/gt-backers.js';
import {deckFormatLabel,isDeckFormat} from './format.js?v=20261231-folders';
import {deckFormatLabels} from './format-labels.js';

// Shared decks and old saves may only contain IDs. Resolve artwork from the
// catalog, including the viewer’s edition and the selected GT Backer.
function row(card, zone, role, deck) {
  let printed=gtBackers.current(card);
  if (printed && role==='Main Personality' && gtBackers.isHiTech(card)) {
    try { printed=gtBackers.preview(printed,deck); }
    catch { /* As in the gallery, use the printed face for an incomplete stack. */ }
  }
  const {id,name,set,number,level,type}=printed || card;
  return {id,name:name || id,set,number,level,type:cardTypeLabel(type) || 'Other',
    zone,role,qty:zone==='starting' ? 1 : (card.qty || 1),
    image:printed ? cardViewImage(printed.image) : '',landscape:isLandscapeCard(printed)};
}

export function toolModel(deck,author='') {
  const rows=[];
  function add(card,zone,role) {
    if (!card) return;
    const existing=rows.find(r=>r.id===card.id && r.zone===zone && r.role===role);
    if (existing) existing.qty+=card.qty || 1;
    else rows.push(row(card,zone,role,deck));
  }
  for (const card of deck.personalities) add(card,'starting','Main Personality');
  add(deck.mastery,'starting','Mastery');
  add(deck.sensei,'starting','Sensei');
  add(deck.backer,'starting','Backer');
  for (const card of deck.cards) add(card,'life','Life Deck');
  for (const card of deck.senseiDeck || []) add(card,'sensei','Sensei Deck');
  // Shared legacy lists can carry only a discussion label. An explicit
  // builder format takes precedence even when the same cards fit other pools.
  const format=isDeckFormat(deck.format) ? deckFormatLabels[deck.format] : deck.discussion?.format || deckFormatLabel(deck);
  return {
    deck,rows,name:deck.name || 'Untitled deck',author,
    style:deck.tokui || deck.discussion?.style || '',format,
    drawSizes:format===deckFormatLabels.z || format==='Z Focused' ? [3] : [3,6],
    catalog:()=>catalog.map(card=>row(card,'life','Life Deck'))
  };
}

// Complement of missing every copy when sampling without replacement.
export function drawProbability(total,copies,draws) {
  if (!copies || !total) return 0;
  if (draws>total-copies) return 1;
  let miss=1;
  for (let i=0;i<draws;i++) miss*=(total-copies-i)/(total-i);
  return 1-miss;
}
