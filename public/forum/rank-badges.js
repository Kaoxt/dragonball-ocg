// Use the same flat orange and dark ink as the circular hand icons.
const ranks = [
  // Newbie · single star and chevron
  'M32 9l5 10 11 1-8 7 2 10-10-5-10 5 2-10-8-7 11-1z M14 36l18 9 18-9-4 10-14 7-14-7z',
  // Namekian · antennae and flared ears
  'M25 25Q25 18 17 15C14 10 30 13 30 24z M39 25Q39 18 47 15C50 10 34 13 34 24z M10 22l14 7-3 13-7-7z M54 22l-14 7 3 13 7-7z M27 28h10l3 14-8 11-8-11z M32 32l-4 9 4 5 4-5z',
  // Saiyan · scanning visor
  'M14 19h29l3 13-8 10H26l-7-6h-8z M46 16h4l5 16-4 10-5-1 4-9z M22 26h14l-2 4H20z M23 42l8 4h9l-2 4H28z',
  // Super Saiyan · charged aura
  'M32 54L16 43l-5-13 9 5-3-16 9 7 6-17 6 17 9-7-3 16 9-5-5 13z M36 23L23 39h8l-3 10 13-15h-8z',
  // Android · segmented reactor
  'M32 9l18 10-6 4-12-7-12 7-6-4z M12 23l6 4v13l12 7v7L12 44z M52 23l-6 4v13l-12 7v7l18-10z M32 20l10 6v12l-10 6-10-6V26z M32 26l-5 3v6l5 3 5-3v-6z',
  // Supreme Kai · paired pendants
  'M14 18l12-4-2 10h-5z M50 18l-12-4 2 10h5z M19 27h6v5a8.5 8.5 0 1 1-6 0z M39 27h6v5a8.5 8.5 0 1 1-6 0z',
  // Majin · hooked horns
  'M14 17q8 0 18 13 10-13 18-13-8 9-4 18l7-9q0 16-15 21l2-16-8 11-8-11 2 16Q11 42 11 26l7 9q4-9-4-18z M32 46l4 4-4 5-4-5z',
  // Super Saiyan 4 · great ape
  'M32 11l4 7 6-3-2 7 10-2-3 8 7-2-7 15-5-6-10 3-10-3-5 6-7-15 7 2-3-8 10 2-2-7 6 3z M19 25l5 7 6 1z M45 25l-5 7-6 1z M23 39l9 3 9-3 3 5-5 8-3-7h-8l-3 7-5-8z',
  // God · radiant sun
  'M32 9l6 9 10-2-2 10 9 6-9 6 2 10-10-2-6 9-6-9-10 2 2-10-9-6 9-6-2-10 10 2z M32 19a13 13 0 1 0 0 26 13 13 0 1 0 0-26z M32 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z',
  // Super Saiyan God · spiralling flame
  'M24 52C9 46 10 31 16 24q0 5 4 7c-1-11 15-13 12-22q12 8 8 21 6-3 6-11c13 17 3 32-11 34 10-9 4-18-2-21q2 6-5 8-4-6 3-15-17 13-7 27z M32 40q7 7-2 13-5-5 2-13z',
  // Super Saiyan Blue · crystal spires
  'M32 8l9 16-9 29-9-29z M13 20l7 5 8 27-14-12 4-1-7-11 6 2z M51 20l-7 5-8 27 14-12-4-1 7-11-6 2z M32 18l-4 7 4 13 4-13z',
  // Ultra Instinct · eye and energy trails
  'M9 33q14-20 35-13-9-6-22-5 13-9 27 3l-1 8Q29 16 9 33z M55 31Q41 51 20 44q9 6 22 5-13 9-27-3l1-8q19 10 39-7z M32 24a8 8 0 1 0 0 16 8 8 0 1 0 0-16z M32 26l-3 6 3 6 3-6z'
];

export function badge(index) {
  const symbol = Number.isInteger(index) && index >= 0 && index < ranks.length ? ranks[index] : ranks[0];
  return `<svg class="profile-rank-badge" viewBox="0 0 64 64" width="44" height="44" aria-hidden="true" focusable="false">
    <circle cx="32" cy="32" r="31" fill="#ff8e0b"/>
    <path fill="#1a0a05" d="M4 28Q6 11 24 5 11 12 4 28ZM5 36Q4 26 12 18 7 27 5 36ZM38 59Q53 52 60 37 56 55 38 59Z"/>
    <path fill="#1a0a05" fill-rule="evenodd" d="${symbol}"/>
  </svg>`;
}
