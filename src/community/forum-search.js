import { IssueError } from './issues.js';

const day = 86400000;

function count(q, field) {
  const value = q.get(field);
  if (!value) return null;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new IssueError('Enter a whole number of replies or views.');
  }
  return Number(value);
}

function localDate(value, offset) {
  if (!value) return null;
  const stamp = Date.parse(value + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(stamp) ||
      new Date(stamp).toISOString().slice(0,10) !== value) {
    throw new IssueError('Enter a valid date.');
  }
  return stamp + offset * 60000;
}

function dateRange(q, field, now) {
  const period = q.get(field) || 'any';
  if (period === 'any') return [];
  if (period === 'custom') {
    const offset = Number(q.get('offset'));
    if (!Number.isInteger(offset) || Math.abs(offset) > 840) throw new IssueError('Invalid time zone.');
    const from = localDate(q.get(field + 'From'), offset);
    const to = localDate(q.get(field + 'To'), offset);
    if (from === null && to === null) throw new IssueError('Choose at least one date.');
    if (from !== null && to !== null && from > to) throw new IssueError('The start date must come before or on the end date.');
    // End dates include the whole local day, up to the next midnight.
    return [from, to === null ? null : to + day];
  }
  if (period === 'day' || period === 'week') return [now - (period === 'day' ? 1 : 7) * day];
  const months = {month:1, half:6, year:12};
  if (!Object.hasOwn(months, period)) throw new IssueError('Invalid date range.');
  // Clamp to the last day of the target month, including leap years.
  const date = new Date(now), originalDay = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() - months[period] + 1, 0);
  date.setUTCDate(Math.min(originalDay, date.getUTCDate()));
  return [date.getTime()];
}

// Return a topic once. Prefer its opening post, then the first matching
// visible reply. The author and all required words must match the same post.
function matchingPost(q) {
  const scope = q.get('scope') || 'all', match = q.get('match') || 'all';
  if (!['titles','body','all'].includes(scope) || !['all','any'].includes(match)) {
    throw new IssueError('Invalid search options.');
  }
  const text = (q.get('q') || '').trim();
  const author = (q.get('author') || '').trim().replace(/^@/, '').trim();
  if (text.length > 100 || author.length > 80) throw new IssueError('Search text or author is too long.');
  if (!text && !author) return null;
  const words = [...new Set(text.split(/\s+/))];
  const values = [];
  function matchPost(alias, content) {
    const predicates = [];
    if (author) {
      predicates.push(`${alias}.member_id IN (
        SELECT m.id FROM forum_members m LEFT JOIN account_preferences p ON p.user_id=m.user_id
        WHERE instr(lower(COALESCE(NULLIF(p.display_name,''),m.author)), lower(?))>0)`);
      values.push(author);
    }
    if (text) {
      if (words.length === 1) {
        predicates.push(`instr(lower(${content}),lower(?))>0`);
        values.push(words[0]);
      } else {
        // One bound JSON value keeps the SQL and binding count independent
        // of the number of words. Percent and underscore are literal text.
        const all = match === 'all';
        predicates.push(`${all ? 'NOT ' : ''}EXISTS (SELECT 1 FROM json_each(?) word
          WHERE instr(lower(${content}),lower(word.value))${all ? '=' : '>'}0)`);
        values.push(JSON.stringify(words));
      }
    }
    return predicates.join(' AND ');
  }
  const opening = matchPost('t', scope === 'titles' ? 't.title' : scope === 'body' ? 't.body' : "t.title||' '||t.body");
  const reply = scope === 'titles' ? 'NULL' : `(SELECT r.id FROM forum_replies r
    WHERE r.topic_id=t.id AND r.hidden=0 AND ${matchPost('r','r.body')} ORDER BY r.id LIMIT 1)`;
  return {sql:`CASE WHEN ${opening} THEN 0 ELSE ${reply} END`,values};
}

export function advancedSearch(q, replyCount, latestPostedAt) {
  const filters = [], values = [], now = Date.now();
  for (const [key, expression] of [['Views','t.view_count'], ['Replies',replyCount]]) {
    const min = count(q, 'min' + key), max = count(q, 'max' + key);
    if (min !== null && max !== null && min > max) throw new IssueError('The minimum cannot exceed the maximum.');
    if (min !== null) { filters.push(expression + '>=?'); values.push(min); }
    if (max !== null) { filters.push(expression + '<=?'); values.push(max); }
  }
  const updated = dateRange(q, 'updated', now);
  for (const [[from,to], expression] of [[dateRange(q,'created',now),'t.created_at'], [updated,latestPostedAt]]) {
    if (from != null) { filters.push(expression + '>=?'); values.push(new Date(from).toISOString()); }
    if (to != null) { filters.push(expression + '<?'); values.push(new Date(to).toISOString()); }
  }
  const post = matchingPost(q);
  if (post) {
    filters.push('(' + post.sql + ') IS NOT NULL');
    values.push(...post.values);
  }
  return {filters,values,post,needsLatest:updated.length > 0};
}
