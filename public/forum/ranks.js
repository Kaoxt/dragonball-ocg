// Rank depends on a member’s visible forum topics and replies.
export const ranks = [
  'Newbie', 'Namekian', 'Saiyan', 'Super Saiyan', 'Android', 'Supreme Kai',
  'Majin', 'Super Saiyan 4', 'God', 'SS God', 'SS Blue', 'Ultra Instinct'
].map((name, index) => ({name, posts:index === 0 ? 0 : 50 + (index - 1) * 100}));

export function rankProgress(posts) {
  const index = ranks.findLastIndex(rank => posts >= rank.posts);
  const current = ranks[index], next = ranks[index + 1];
  return {index, current, next, remaining:next ? next.posts - posts : 0,
    percent:next ? (posts - current.posts) * 100 / (next.posts - current.posts) : 100};
}
