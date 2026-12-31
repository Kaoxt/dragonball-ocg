// Expanded CRD §8. Resolve saved IDs against the catalog so older snapshots,
// alternative printings and cards split between piles use the same limits.
import {catalog} from '../cards/catalog.js';
import {namedForPersonality} from '../card-rules.js';

const printed = new Map(catalog.map(card => [card.id,card]));
const canonical = card => printed.get(String(card?.id ?? "").trim());
const banned = new Set([
  'Dream Machine Battle', 'This Too Shall Pass', "Dragon's Glare", 'The Talking Ends Here!',
  "Chiaotzu's Psychic Halt", 'Cosmic Backlash', 'Feeding Frenzy', 'Black Weakness Drill',
  'What the HECK???', 'Super Dragon Fist'
]);
const restricted = new Set([
  "Vegeta's Smirk", "Goku's Lucky Break", "Vegeta's Plans", 'Vegeta’s Physical Stance',
  "Nappa's Physical Resistance", "Nappa's Energy Aura", "Frieza's Force Bubble",
  'Saiyan Truce Card', 'Expectant Trunks', 'Straining Destruction Move', 'Blue Terror',
  'Super Saiyan Effect', 'Battle Pausing', 'Teaching the Unteachable Forces Observation',
  'Initiative', 'Injured Circuits', 'Risky Maneuver', 'Saiyan Headshot', "Krillin's Search",
  'Trunks Thinking', "Cell's Backslap", 'Energy Lob', 'Blue Lunge', "Hercule's Amazing Techniques",
  "Krillin's Concentration", 'Orange Intense Power', 'Orange Reflex', 'Orange Uppercut',
  'Piccolo And Heroes Gather', 'Red Whiplash', 'Saiyan Power Block', 'Sneaky Tricks',
  'Unpredictable', 'Pure Defense', 'Saiyan Excitement', "Goku's Farewell",
  "Super Android 17's Ki Focus", "Super Android 17's Ki Intensity", 'Saiyan Discovery',
  'Old School Beatdown', 'Red Wishing Drill'
]);

export function expandedBanReason(card) {
  const name = canonical(card)?.name;
  return banned.has(name) ? name + ' is banned in Expanded.' : '';
}

const explosion = printed.get('gt-judge-j1-brolys-legendary-ki-explosion');
const drill = printed.get('lost-episodes-p6-instant-teleportation-drill');
function titleLimit(name, mp) {
  if (banned.has(name)) return 0;
  if (restricted.has(name)) return 1;
  if (name === drill.name) return 3;
  if (name === explosion.name) {
    const personality = canonical(mp);
    return personality && namedForPersonality(personality, explosion) ? 4 : 3;
  }
}

export function expandedCopyLimit(card, mp, format) {
  if (format === 'expanded') return titleLimit(canonical(card)?.name,mp);
}

// Section 8 uses the same shared limits with every MP, including Android 18.
const groupKey = name => name.toLowerCase().replaceAll('’',"'");
const groups = new Map();
for (const {deckCopyGroup:group} of catalog) {
  if (group) for (const title of group.cards) groups.set(groupKey(title), group);
}

// Each title or shared group has a single count, even across reprints.
function totals(deck, addition) {
  const result = new Map();
  function add(key, qty) {
    result.set(key,(result.get(key) || 0) + qty);
  }
  function count(card, qty) {
    const current = canonical(card);
    if (!current) return;
    add(current.name,qty);
    const group = groups.get(groupKey(current.name));
    if (group) add(group,qty);
  }
  for (const card of [...(deck.personalities || []),deck.mastery,deck.sensei,deck.backer]) {
    if (expandedBanReason(card)) count(card,1);
  }
  for (const card of [...(deck.cards || []),...(deck.senseiDeck || [])]) count(card,Number(card.qty ?? 1));
  if (addition) count(addition,1);
  return result;
}

// Collections save all drafts at once. A previously saved violation may be
// repaired in stages, but never increased, copied or newly published.
export function expandedDeckError(deck, format, addition, previous) {
  if (format !== 'expanded') return '';
  const adding = canonical(addition);
  const mp = deck.personalities?.find(Boolean);
  const group = adding && groups.get(groupKey(adding.name));
  if (adding && !group && titleLimit(adding.name,mp) === undefined) return '';
  const repairing = previous?.format === format && (deck.visibility !== 'public' || previous.visibility === 'public');
  const before = repairing ? totals(previous) : null;
  for (const [key,count] of totals(deck,addition)) {
    if (adding && key !== adding.name && key !== group) continue;
    const limit = key.max_total ?? titleLimit(key,mp);
    if (limit === undefined || count <= limit) continue;
    if (before && count <= before.get(key)) {
      const oldLimit = key.max_total ?? titleLimit(key,previous.personalities?.find(Boolean));
      if (before.get(key) > oldLimit) continue;
    }
    if (limit === 0) return key + ' is banned in Expanded.';
    if (key.cards) return key.cards.join(' / ') + ' are limited to ' + limit + ' total across the Life Deck and Sensei Deck.';
    const extra = key === explosion.name && limit === 3 ? ' (4 with Broly as your Main Personality)' : '';
    return key + ' is limited to ' + limit + ' per deck' + extra + '.';
  }
  return '';
}
