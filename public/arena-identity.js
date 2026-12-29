export const DEFAULT_AVATAR = '/assets/icons/default-avatar.svg';
export function arenaAvatar(value) {
  if (typeof value !== 'string' || value.length > 2048) return DEFAULT_AVATAR;
  if (/^\/api\/avatars\/[0-9a-f-]{36}$/i.test(value)) return value;
  try { const url = new URL(value); if (url.protocol === 'https:' && !url.username && !url.password) return url.href; } catch { /* Use the site default. */ }
  return DEFAULT_AVATAR;
}
