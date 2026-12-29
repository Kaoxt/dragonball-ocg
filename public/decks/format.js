import {formatError} from '../arena-formats.js?v=20261228-regional-deck';
import {deckFormatLabels} from './format-labels.js';

// Decks store card IDs, not a room's format. Prefer the narrowest matching
// card pool. This describes the list, including drafts, without certifying it
// passes unrelated size, copy-limit or starting-slot checks.
export function deckFormatLabel(deck) {
  const cards = [...deck.personalities, deck.mastery, deck.sensei, deck.backer,
    ...deck.cards, ...(deck.senseiDeck || [])].filter(Boolean);
  if (!cards.length) return '';
  const fits = format => cards.every(card => !formatError(card, format));
  if (deck.advancement !== 'discard' && fits('z')) return deckFormatLabels.z;
  if (fits('gt')) return deckFormatLabels.gt;
  return fits('expanded') ? deckFormatLabels.expanded : '';
}
