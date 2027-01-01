import {deckLimitError, formatBanReason} from './expanded-rules.js?v=20270101-crd';
import {formatError, formatPoolError} from '../arena-formats.js?v=20270101-crd';
import {deckFormatLabels} from './format-labels.js';

export const isDeckFormat = value => typeof value === 'string' && Object.hasOwn(deckFormatLabels, value);

function deckCards(deck) {
  return [...deck.personalities, deck.mastery, deck.sensei, deck.backer,
    ...deck.cards, ...(deck.senseiDeck || [])].filter(Boolean);
}

// Older decks have no fixed format. They can still mix eras or use focused-only
// cards, but new search results must be usable in at least one Arena format.
export function builderCards(catalog, deck) {
  if (isDeckFormat(deck.format)) return catalog.filter(card => !formatError(card, deck.format));
  return catalog.filter(card => !formatError(card, 'expanded') || !formatError(card, 'z') || !formatError(card, 'gt'));
}

export function builderFormatError(card, deck) {
  return isDeckFormat(deck.format) ? formatError(card, deck.format) : formatBanReason(card);
}

// Check a draft (including the Backer) without requiring a complete deck.
export function assertBuilderFormat(deck, previous) {
  const violation = deckLimitError(deck,deck.format,undefined,previous);
  if (violation) throw new Error(violation);
  if (!isDeckFormat(deck.format)) return;
  if (deck.format === 'z' && deck.advancement === 'discard') throw new Error('Focused Z requires anger advancement.');
  for (const card of deckCards(deck)) {
    const reason = formatPoolError(card, deck.format);
    if (reason) throw new Error(reason);
  }
}

// Keep an explicit selection even on empty drafts. For older lists prefer the
// narrowest matching pool, without certifying size or copy limits.
export function deckFormatLabel(deck) {
  if (isDeckFormat(deck.format)) return deckFormatLabels[deck.format];
  const cards = deckCards(deck);
  if (!cards.length) return '';
  const fits = format => cards.every(card => !formatError(card, format));
  if (deck.advancement !== 'discard' && fits('z')) return deckFormatLabels.z;
  if (fits('gt')) return deckFormatLabels.gt;
  return fits('expanded') ? deckFormatLabels.expanded : '';
}
