import {currentPersonality} from './cards/personality-identity.js';
import {portraitCharacter, portraitChoices, portraitUrl, validPortraitId} from './arena-portraits.js?v=20261228-avatars';
import {characterPalette} from './arena-character.js?v=20261228-avatars';

// Result art follows the active printing. These are presentation hints only,
// never character aliases for deck legality, level advancement or card powers.
const printedForms = new Map([
  ['baby-278-baby', 'baby-parasite'],
  ['baby-282-baby-vegeta', 'baby-vegeta-super'],
  ['baby-289-general-rilldo', 'general-rilldo-metal'],
  ['baby-291-goku-energized', 'goku-ssj-gt'],
  ['baby-ht2-baby-vegeta-the-maniacal', 'baby-vegeta-ape'],
  ['baby-292-goku-earth-s-protector', 'goku-ssj3-gt'],
  ['baby-ht1-goku-the-victorious', 'goku-ssj4-gt'],
  ['cell-191-goku-earth-s-hero', 'goku-ssj-z'],
  ['world-games-159-goku-the-galaxys-hero', 'goku-ssj-z'],
  ['majin-buu-168-kid-trunks', 'kid-trunks-ssj'],
  ['majin-buu-170-kid-trunks', 'kid-trunks-ssj'],
  ['majin-buu-154-gotenks', 'gotenks-base'],
  ['movie7-m03-super-android-13', 'android-13-super'],
  ['trunks-108-captain-ginyu-changes', 'captain-ginyu-change'],
  ['trunks-163-frieza-the-cyborg', 'frieza-mecha'],
  ['trunks-178-garlic-jr-the-monster', 'garlic-jr-monster'],
  ['frieza-048-dende-the-unlikely-hero', 'dende-child'],
  ['cosmic-anthology-ca9-zarbon-fanatical', 'zarbon-monster'],
  ['shadow-dragon-vi27-zarbon-the-monstrous', 'zarbon-monster'],
  ['shadow-dragon-268-vegeta-golden-oozaru', 'vegeta-ape'],
  ['shadow-dragon-292-vegeta-experienced-warrior', 'vegeta-ape'],
  ['shadow-dragon-278-oceanus-shenron', 'oceanus-shenron-princess'],
  ['shadow-dragon-279-oceanus-shenron-of-the-ocean', 'oceanus-shenron-princess'],
  ['shadow-dragon-280-oceanus-shenron-of-the-wind', 'oceanus-shenron-princess'],
  ['shadow-dragon-277-nouva-shenron-the-red', 'nouva-shenron-shell'],
  ['shadow-dragon-140-rage-shenron-electrified', 'rage-shenron-electric'],
  ['kid-buu-066-pan-granddaughter-of-goku', 'pan-z']
]);

// Some printings have a distinct full-body design without a matching avatar.
// Keep the nearest existing headshot as the image-load fallback.
const specialFigures = new Map([
  ['fusion-125-vegito-super-saiyan', 'vegito-ssj'],
  ['shadow-dragon-268-vegeta-golden-oozaru', 'vegeta-ape-gt'],
  ['baby-pre6-vegeta-super-saiyan', 'vegeta-ssj-gt'],
  ['shadow-dragon-267-vegeta-the-rash-ss', 'vegeta-ssj-gt'],
  ['shadow-dragon-117-gohan-super-saiyan', 'gohan-ssj-gt'],
  ['super-17-078-goten-super-saiyan', 'goten-ssj-gt'],
  ['kid-buu-053-kid-trunks-teenager', 'kid-trunks-teen']
]);

// Never infer a transformation from the set slug. Even the base Movie 8
// Broly contains "legendary-super-saiyan" in its ID. Its third level is SSJ,
// whereas the two promo stacks already show Legendary Broly at level three.
function activeForm(card, character) {
  if (printedForms.has(card.id)) return printedForms.get(card.id);
  const name = card.name.toLowerCase(), gt = card.game === 'Dragon Ball GT';
  const ssj = /\bsuper saiyan\b/.test(name);
  const ssj4 = /\b(?:ss4|super saiyan 4)\b/.test(name);
  switch (character) {
    case 'broly':
      if (card.level === 1) return 'broly-base';
      if (card.level === 2 || name === 'broly, super saiyan') return 'broly-ssj';
      return 'broly';
    case 'goku':
      if (ssj4) return 'goku-ssj4-gt';
      if (name.includes('golden oozaru')) return 'goku-ape-gt';
      if (name.includes('super saiyan 3')) return gt ? 'goku-ssj3-gt' : 'goku-ssj3-z';
      if (name.includes('super saiyan 2')) return 'goku-ssj2-z';
      if (ssj) return gt ? 'goku-ssj-gt' : 'goku-ssj-z';
      if (/young again|child warrior/.test(name)) return 'goku-gt';
      break;
    case 'vegeta':
      if (ssj4) return 'vegeta-ssj4-gt';
      if (ssj || name.endsWith('rash ss')) return 'vegeta-ssj-z';
      break;
    case 'baby vegeta':
      if (name.includes('golden oozaru')) return 'baby-vegeta-ape';
      break;
    case 'trunks':
      if (ssj) return gt ? 'trunks-ssj-gt' : 'trunks-ssj-z';
      break;
    case 'gohan':
      if (name.includes('great saiyaman')) return 'gohan-saiyaman';
      if (name.includes('mystic')) return 'gohan-ultimate';
      if (name.includes('ascended super saiyan')) return 'gohan';
      if (ssj) return 'gohan-ssj-z';
      break;
    case 'goten':
      if (ssj) return 'goten-ssj';
      break;
    case 'gotenks':
      if (name.includes('super saiyan 3')) return 'gotenks-ssj3';
      if (ssj) return 'gotenks';
      break;
    case 'cell':
      if (name.includes('stage one')) return 'cell-first';
      if (name.includes('stage two')) return 'cell-second';
      if (name.includes('perfect')) return 'cell';
      break;
    case 'majin buu':
      if (name.startsWith('kid buu,')) return 'majin-buu-kid';
      if (name.includes('evil buu')) return 'majin-buu-evil';
      if (name.includes('super buu')) return 'majin-buu-super';
      if (name.includes('piccolo absorbed')) return 'majin-buu-piccolo';
      if (name.includes('gotenks absorbed')) return 'majin-buu-gotenks';
      if (name.includes('gohan absorbed')) return 'majin-buu-gohan';
      break;
    case 'uub':
      if (name.includes('papayaman')) return 'uub-papayaman';
      if (name.startsWith('majuub')) return 'uub-majuub';
      break;
    case 'videl':
      if (name.includes('super hero')) return 'videl-hero';
      if (name.includes('the student')) return 'videl-school';
      break;
    case 'zarbon':
      if (name.includes('transformed')) return 'zarbon-monster';
      break;
  }
}

// Broad era hints only apply without a chosen avatar or an explicit form.
function eraDefault(card, character) {
  if (card.game === 'Dragon Ball GT') return character.replaceAll(' ', '-') + '-gt';
  if (character === 'gohan' && /^(Saiyan|Frieza|Trunks) Saga$/.test(card.set)) return 'gohan-kid';
  if (character === 'krillin' && card.set === 'Saiyan Saga') return 'krillin-gi';
  if (/^(World Games|Babidi|Majin Buu|Fusion|Kid Buu) Saga$/.test(card.set)) {
    if (character === 'krillin') return 'krillin-buu';
    if (character === 'android 18') return 'android-18-buu';
  }
}

export function resultArtFor(player) {
  const active = player?.personalities?.[player.level - 1];
  // Only catalog identities may select an asset. A stale saved title, a
  // custom image URL or a previously selected fusion partner cannot do so.
  const card = currentPersonality({id:active?.id});
  const character = portraitCharacter(card);
  const [color, accent] = characterPalette(character);
  const id = card && (validPortraitId(card, activeForm(card, character)) ??
    validPortraitId(card, player.avatarId) ??
    validPortraitId(card, eraDefault(card, character)) ??
    portraitChoices(card)[0]?.id ?? null);
  const portrait = id ? portraitUrl(character, id, {hd:true}) : null;
  return {id, figureId:specialFigures.get(card?.id) || id, character, portrait, color, accent};
}
