// Paths share a 64-unit medallion. Cutouts and facets keep the silhouettes
// legible at small sizes without filters or document-wide gradient IDs.
const emblem = (shape, light) =>
  `<path fill="#ff851b" fill-rule="evenodd" d="${shape}"/><path fill="#ffbf58" d="${light}"/>`;
const ranks = [
  // Newbie · single star and chevron
  emblem(
    'M32 9l5 10 11 1-8 7 2 10-10-5-10 5 2-10-8-7 11-1z M14 36l18 9 18-9-4 10-14 7-14-7z',
    'M32 9l5 10 11 1-16 4-16-4 11-1z M14 36l18 9v3z'
  ),
  // Namekian · antennae and flared ears
  emblem(
    'M25 25Q25 18 17 15C14 10 30 13 30 24z M39 25Q39 18 47 15C50 10 34 13 34 24z M10 22l14 7-3 13-7-7z M54 22l-14 7 3 13 7-7z M27 28h10l3 14-8 11-8-11z M32 32l-4 9 4 5 4-5z',
    'M10 22l14 7-1 4z M54 22l-14 7 1 4z M27 28h10l-5 4z'
  ),
  // Saiyan · scanning visor
  emblem(
    'M14 19h29l3 13-8 10H26l-7-6h-8z M46 16h4l5 16-4 10-5-1 4-9z M22 26h14l-2 4H20z M23 42l8 4h9l-2 4H28z',
    'M14 19h29l-3 4H17l-6 13z M46 16h4l5 16-4-2z'
  ),
  // Super Saiyan · charged aura
  emblem(
    'M32 54L16 43l-5-13 9 5-3-16 9 7 6-17 6 17 9-7-3 16 9-5-5 13z M36 23L23 39h8l-3 10 13-15h-8z',
    'M32 9l6 17-6-5-6 5z M17 19l9 7-4 3z M47 19l-9 7 4 3z'
  ),
  // Android · segmented reactor
  emblem(
    'M32 9l18 10-6 4-12-7-12 7-6-4z M12 23l6 4v13l12 7v7L12 44z M52 23l-6 4v13l-12 7v7l18-10z M32 20l10 6v12l-10 6-10-6V26z M32 26l-5 3v6l5 3 5-3v-6z',
    'M32 9l18 10-18-6-18 6z M32 20l10 6-5 3-5-3-5 3-5-3z'
  ),
  // Supreme Kai · paired pendants
  emblem(
    'M14 18l12-4-2 10h-5z M50 18l-12-4 2 10h5z M19 27h6v5a8.5 8.5 0 1 1-6 0z M39 27h6v5a8.5 8.5 0 1 1-6 0z',
    'M14 18l12-4-1 4-9 3z M50 18l-12-4 1 4 9 3z M22 34a6 6 0 0 0-6 6l4-1z M42 34a6 6 0 0 0-6 6l4-1z'
  ),
  // Majin · hooked horns
  emblem(
    'M14 17q8 0 18 13 10-13 18-13-8 9-4 18l7-9q0 16-15 21l2-16-8 11-8-11 2 16Q11 42 11 26l7 9q4-9-4-18z M32 46l4 4-4 5-4-5z',
    'M14 17q8 0 18 13 10-13 18-13L32 35z'
  ),
  // Super Saiyan 4 · great ape
  emblem(
    'M32 11l4 7 6-3-2 7 10-2-3 8 7-2-7 15-5-6-10 3-10-3-5 6-7-15 7 2-3-8 10 2-2-7 6 3z M19 25l5 7 6 1z M45 25l-5 7-6 1z M23 39l9 3 9-3 3 5-5 8-3-7h-8l-3 7-5-8z',
    'M32 11l4 7 6-3-10 10-10-10 6 3z M14 20l10 2 6 7z M50 20l-10 2-6 7z'
  ),
  // God · radiant sun
  emblem(
    'M32 9l6 9 10-2-2 10 9 6-9 6 2 10-10-2-6 9-6-9-10 2 2-10-9-6 9-6-2-10 10 2z M32 19a13 13 0 1 0 0 26 13 13 0 1 0 0-26z M32 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z',
    'M32 9l6 9h-12z M32 22l3 7 7 3H22l7-3z'
  ),
  // Super Saiyan God · spiralling flame
  emblem(
    'M24 52C9 46 10 31 16 24q0 5 4 7c-1-11 15-13 12-22q12 8 8 21 6-3 6-11c13 17 3 32-11 34 10-9 4-18-2-21q2 6-5 8-4-6 3-15-17 13-7 27z M32 40q7 7-2 13-5-5 2-13z',
    'M32 9q12 8 8 21 0-11-7-11l-13 12c-1-11 15-13 12-22z M46 19q9 12 2 23 3-11-3-16z'
  ),
  // Super Saiyan Blue · crystal spires
  emblem(
    'M32 8l9 16-9 29-9-29z M13 20l7 5 8 27-14-12 4-1-7-11 6 2z M51 20l-7 5-8 27 14-12-4-1 7-11-6 2z M32 18l-4 7 4 13 4-13z',
    'M32 8l9 16-5 1-4-7-4 7-5-1z M11 28l6 2 5 10z M53 28l-6 2-5 10z'
  ),
  // Ultra Instinct · eye and energy trails
  emblem(
    'M9 33q14-20 35-13-9-6-22-5 13-9 27 3l-1 8Q29 16 9 33z M55 31Q41 51 20 44q9 6 22 5-13 9-27-3l1-8q19 10 39-7z M32 24a8 8 0 1 0 0 16 8 8 0 1 0 0-16z M32 26l-3 6 3 6 3-6z',
    'M22 15q13-9 27 3-15-5-27-3z M42 49q-13 9-27-3 15 5 27 3z'
  )
];

export function badge(index) {
  const symbol = Number.isInteger(index) && index >= 0 && index < ranks.length ? ranks[index] : ranks[0];
  return `<svg class="profile-rank-badge" viewBox="0 0 64 64" width="44" height="44" aria-hidden="true" focusable="false">
    <circle cx="32" cy="32" r="32" fill="#08090c"/>
    <circle cx="32" cy="32" r="30.5" fill="#b74911"/>
    <path d="M1.5 32a30.5 30.5 0 1 1 61 0L52 49Q32 76 12 49z" fill="#ff8b23"/>
    <path d="M2 27A30.5 30.5 0 0 1 47 5.5Q20 0 2 27" fill="#ffcf77"/>
    <circle cx="32" cy="32" r="27.5" fill="#101115"/>
    ${symbol}
  </svg>`;
}
