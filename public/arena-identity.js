export const DEFAULT_AVATAR = '/assets/icons/default-avatar.svg';
// Persist only the neutral fallback URL in game state. Color at display time.
export const defaultAvatarFor = name => globalThis.DragonDefaultAvatar?.(name) || DEFAULT_AVATAR;
export function arenaAvatar(value) {
  if (typeof value !== 'string' || value.length > 2048) return DEFAULT_AVATAR;
  if (/^\/api\/avatars\/[0-9a-f-]{36}$/i.test(value)) return value;
  try { const url = new URL(value); if (url.protocol === 'https:' && !url.username && !url.password) return url.href; } catch { /* Use the site default. */ }
  return DEFAULT_AVATAR;
}
export function setArenaAvatar(image, value, name) {
  const src = arenaAvatar(value);
  const fallback = defaultAvatarFor(name);
  if (src !== DEFAULT_AVATAR) image.addEventListener('error', () => { image.src = fallback; }, {once:true});
  image.src = src === DEFAULT_AVATAR ? fallback : src;
}
