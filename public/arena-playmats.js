// Only these IDs may cross the deck, match and client boundaries.
export const PLAYMATS = [
  ['classic', 'OCG Classic'],
  ['gohan-storm', 'Gohan • Quiet Storm'],
  ['gohan-strike', 'Gohan • Kamehameha'],
  ['buu-candy', 'Majin Buu • Candy Rush'],
  ['eternal-rivals', 'Eternal Rivals'],
  ['shenrons-dream', 'Shenron’s Dream'],
  ['kamehameha', 'Kamehameha'],
  ['saiyan-fusion', 'Saiyan Fusion'],
  ['z-warriors', 'Z Warriors'],
  ['super-saiyan-2', 'Super Saiyan 2'],
  ['crimson-shatter', 'Crimson Shatter'],
  ['gt-rivals', 'GT Rivals'],
].map(([id, name]) => ({ id, name, src: id === 'crimson-shatter' ? '/assets/crimson-shatter-playmat.webp' : `/arena/playmats/${id}.webp` }));

export function normalizePlaymat(value) {
  return PLAYMATS.some(mat => mat.id === value) ? value : 'classic';
}
