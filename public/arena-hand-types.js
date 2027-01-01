import {catalog} from './cards/catalog.js';

// Cached hands can contain only an ID. Keep type descriptions and field
// orientation available even when the saved card has no printed type.
const printedTypes = new Map(catalog.map(card => [card.id, card.type]));
const categories = new Map([
  ['Physical Combat', 'physical'], ['Energy Combat', 'energy'], ['Event', 'event'], ['Combat', 'event'],
  ['Setup', 'setup'], ['Drill', 'drill'], ['Dragon Ball', 'dragonball'],
  ['Main Personality', 'ally'], ['Personality', 'ally'], ['Ally', 'ally'],
  ['Battleground', 'field'], ['Location', 'field']
]);

export function handCardType(card) {
  const type = printedTypes.get(card.id) ?? card.type;
  const category = categories.get(type);
  if (!category) return null;
  return {category, label: category === 'ally' ? 'Ally' : type};
}
