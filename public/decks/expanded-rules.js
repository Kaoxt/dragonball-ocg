// Expanded CRD §8. Resolve saved IDs against the catalog so older snapshots,
// alternative printings and cards split between piles use the same limits.
import {catalog} from '../cards/catalog.js';
import {cardRules, namedForPersonality} from '../card-rules.js';
import {personalityCharacter, personalityMetadata} from '../cards/personality-identity.js';

const printed = new Map(catalog.map(card => [card.id,card]));
const canonical = card => printed.get(String(card?.id ?? "").trim());
// Site rule across all formats, separate from v11.24.04 pp. 2 and 45.
const siteBan = 'Super Dragon Fist';
const banned = new Set([
  'Dream Machine Battle', 'This Too Shall Pass', "Dragon's Glare", 'The Talking Ends Here!',
  "Chiaotzu's Psychic Halt", 'Cosmic Backlash', 'Feeding Frenzy', 'Black Weakness Drill',
  'What the HECK???'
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

function bannedTitle(name, format) {
  if (name === siteBan) return name + ' is banned in all formats.';
  return format === 'expanded' && banned.has(name) ? name + ' is banned in Expanded.' : '';
}

export function formatBanReason(card, format) {
  const current = canonical(card);
  if (current?.banned) return current.banReason || current.name + ' is banned from decks.';
  return bannedTitle(current?.name,format);
}

const explosion = printed.get('gt-judge-j1-brolys-legendary-ki-explosion');
const drill = printed.get('lost-episodes-p6-instant-teleportation-drill');
function titleLimit(name, mp, format) {
  if (bannedTitle(name,format)) return 0;
  if (format !== 'expanded') return;
  if (restricted.has(name)) return 1;
  if (name === drill.name) return 3;
  if (name === explosion.name) {
    const personality = canonical(mp);
    return personality && namedForPersonality(personality, explosion) ? 4 : 3;
  }
}

// Only a sentence imposing a limit counts. Some effects merely refer to
// other cards with “Limit 1 per deck”. Tokui exceptions use the declared style
// and are checked by assertTokuiRestrictions across both piles.
const printedLimits = new Map();
const textLimits = new Map();
for (const card of catalog) {
  if (Number.isInteger(card.limitPerDeck)) printedLimits.set(card.name,card.limitPerDeck);
  const match = cardRules(card).match(/(?:^|[.!?]\s*)\(?limit (\d+) per deck\b(?: unless ([^.]+))?/i);
  if (!match || /Tokui/i.test(match[2])) continue;
  const except = match[2]?.toLowerCase().replace(/^your (?:main personality|mp) is | is your mp$/g, '');
  textLimits.set(card.name,{max:Number(match[1]),except});
}
printedLimits.set('Saiyan Discovery', 1);
printedLimits.set('Caught Off Guard Drill', 2);

// Untagged collections retain their legacy metadata checks until a room selects a format.
function copyLimit(name, mp, format) {
  const limit = titleLimit(name,mp,format) ?? printedLimits.get(name);
  if (limit !== undefined || !format) return limit;
  const rule = textLimits.get(name);
  if (rule?.except && personalityCharacter(canonical(mp)).replace(/\.$/, '') === rule.except) return;
  return rule?.max;
}

export function deckCopyLimit(card, mp, format) {
  return copyLimit(canonical(card)?.name,mp,format);
}

export const requiresFusion = card => card?.id === 'shadow-dragon-192-gogeta-super-saiyan-4';
// Appendix II caps Allies independently of the length of the starting stack.
// Focused Z depends on the finished MP stack and is checked on Arena entry.
function overAllyLevel(card, format) {
  return (format === 'expanded' || format === 'gt') && !requiresFusion(card) && personalityMetadata(card).level > 2;
}

// Section 8 uses the same shared limits with every MP, including Android 18.
const groupKey = name => name.toLowerCase().replaceAll('’',"'");
const groups = new Map();
for (const {deckCopyGroup:group} of catalog) {
  if (group) for (const title of group.cards) groups.set(groupKey(title), group);
}

// Each title or shared group has a single count, even across reprints.
function totals(deck, format, addition) {
  const result = new Map();
  function add(key, qty) {
    result.set(key,(result.get(key) || 0) + qty);
  }
  function count(card, qty) {
    const current = canonical(card);
    if (!current) return;
    add(current.name,qty);
    if (overAllyLevel(current,format)) add(current,qty);
    const group = format === 'expanded' && groups.get(groupKey(current.name));
    if (group) add(group,qty);
  }
  for (const card of [...(deck.personalities || []),deck.mastery,deck.sensei,deck.backer]) {
    if (formatBanReason(card,format)) count(card,1);
  }
  for (const card of [...(deck.cards || []),...(deck.senseiDeck || [])]) count(card,Number(card.qty ?? 1));
  if (addition) count(addition,1);
  return result;
}

// Collections save all drafts at once. A previously saved violation may be
// repaired in stages, but never increased, copied or newly published.
export function deckLimitError(deck, format, addition, previous) {
  const adding = canonical(addition);
  const mp = deck.personalities?.find(Boolean);
  const group = format === 'expanded' && adding && groups.get(groupKey(adding.name));
  if (adding && !group && !overAllyLevel(adding,format) && copyLimit(adding.name,mp,format) === undefined) return '';
  const repairing = previous && previous.format === format &&
    (deck.visibility === 'private' || deck.visibility === previous.visibility || previous.visibility === 'public');
  const before = repairing ? totals(previous,format) : null;
  for (const [key,count] of totals(deck,format,addition)) {
    if (adding && key !== adding.name && key !== adding && key !== group) continue;
    const limit = key.id ? 0 : key.max_total ?? copyLimit(key,mp,format);
    if (limit === undefined || count <= limit) continue;
    if (before && count <= before.get(key)) {
      const oldLimit = key.id ? 0 : key.max_total ?? copyLimit(key,previous.personalities?.find(Boolean),format);
      if (before.get(key) > oldLimit) continue;
    }
    if (key.id) return key.name + ' exceeds the level 2 Ally limit for this deck.';
    if (limit === 0) return bannedTitle(key,format);
    if (key.cards) return key.cards.join(' / ') + ' are limited to ' + limit + ' total across the Life Deck and Sensei Deck.';
    const extra = key === explosion.name && limit === 3 ? ' (4 with Broly as your Main Personality)' : '';
    const quantity = limit === 1 && titleLimit(key,mp,format) === undefined ? 'one' : limit;
    return key + ' is limited to ' + quantity + ' per deck' + extra + '.';
  }
  return '';
}
