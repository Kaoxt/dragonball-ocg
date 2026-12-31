const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MEMBER_ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const memberIdPattern = new RegExp('^' + MEMBER_ID + '$', 'i');
const IMAGE_PATH = '/api/forum/images/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
// A selected display name may contain brackets or backslashes. Its member ID,
// rather than the editable display label, identifies the tagged account.
const MENTION = '@\\[((?:\\\\[^\\r\\n]|[^\\]\\\\\\r\\n]){1,160})\\]\\(member:(' + MEMBER_ID + ')\\)';
const mentionLabel = label => label.replace(/\\([^\r\n])/g, '$1');
const escapedAt = (value, index) => {
  let slashes = 0;
  while (index > 0 && value[--index] === '\\') slashes++;
  return slashes % 2 === 1;
};
const plainMentions = value => String(value ?? '').replace(new RegExp(MENTION, 'gi'), (token, label, id, index, text) => escapedAt(text, index) || label.length > 160 ? token : '@' + mentionLabel(label));

const webLink = (url, label) => '<a href="' + esc(url.href) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(label) + '</a>';

// Scan the remaining plain text only. A NUL delimits an existing rich-text
// token, so code, mentions, uploads and explicit links stay intact.
function linkWebAddresses(text, keep) {
  const addresses = /(^|[\s([{"'<“‘])(\*{1,2}|\+\+)?((?:https?:\/\/|www\.)[^\s\0<>"`]+)/gi;
  return text.replace(addresses, (match, before, marker = '', raw) => {
    // Leave sentence punctuation and unpaired closers outside the link,
    // preserving balanced parentheses in paths and brackets in IPv6 hosts.
    const balance = [0, 0, 0];
    for (const char of raw) {
      const open = '([{'.indexOf(char), close = ')]}'.indexOf(char);
      if (open >= 0) balance[open]++;
      if (close >= 0) balance[close]--;
    }
    let end = raw.length;
    while (end > 0) {
      const char = raw[end - 1], close = ')]}'.indexOf(char);
      if (close >= 0 && balance[close] < 0) balance[close]++;
      else if (!/[.,;:!?'”’*]/.test(char)) break;
      end--;
    }
    if (marker === '++' && raw.slice(end - 2, end) === '++') end -= 2;
    const label = raw.slice(0, end);
    const href = /^www\./i.test(label) ? 'https://' + label : label;
    if (!/^https?:\/\/[^/?#]/i.test(href) || /[\\\x00-\x1f]/.test(href)) return match;
    try {
      const parsed = new URL(href);
      if (parsed.username || parsed.password) return match;
      return before + marker + keep(webLink(parsed, label)) + raw.slice(end);
    } catch { return match; }
  });
}

// Protect whole code spans, selected mentions and links before formatting.
// The scan can cross lines and requires matching backtick-run lengths.
function tokenizeInline(value) {
  const original = String(value).replace(/\u0000/g, '');
  const tokens = [];
  const keep = html => '\u0000' + (tokens.push(html) - 1) + '\u0000';
  const pattern = new RegExp('(`+)|!\\[([^\\]\\n]{0,160})\\]\\((' + IMAGE_PATH + ')\\)|' + MENTION + '|\\[([^\\]\\n]+)\\]\\((https?:\\/\\/[^\\s<>]+|\\/forums\\/#?topic\\/[1-9]\\d{0,14}(?:\\?reply=[1-9]\\d{0,14})?)\\)', 'gi');
  let text = '', cursor = 0, match;
  while ((match = pattern.exec(original))) {
    text += original.slice(cursor, match.index);
    const [token, ticks, imageLabel, imageUrl, label, memberId, linkLabel, url] = match;
    let replacement = token;
    if (ticks && !escapedAt(original, match.index)) {
      const runs = /`+/g;
      runs.lastIndex = pattern.lastIndex;
      let closing;
      while ((closing = runs.exec(original)) && closing[0].length !== ticks.length) {}
      if (closing) {
        replacement = keep('<code>' + esc(original.slice(pattern.lastIndex, closing.index)) + '</code>');
        pattern.lastIndex = closing.index + closing[0].length;
      }
    } else if (imageUrl) {
      replacement = escapedAt(original, match.index) ? keep(esc(token))
        : keep('<a class="forum-post-image" href="' + esc(imageUrl) + '" target="_blank" rel="noopener"><img src="' + esc(imageUrl) + '" alt="' + esc(imageLabel || 'Post image') + '" loading="lazy" decoding="async"></a>');
    } else if (memberId) {
      replacement = label.length <= 160 && !escapedAt(original, match.index)
        ? keep('<a class="forum-mention" href="/forums/#member/' + memberId.toLowerCase() + '">@' + esc(mentionLabel(label)) + '</a>')
        : keep(esc(token));
    } else if (url) {
      try {
        if (url.startsWith('/')) {
          replacement = keep('<a href="' + esc(url.replace('/#topic/','/topic/')) + '">' + esc(linkLabel) + '</a>');
        } else {
          replacement = keep(webLink(new URL(url), linkLabel));
        }
      } catch { replacement = linkLabel; }
    }
    text += replacement;
    cursor = pattern.lastIndex;
  }
  return { text: linkWebAddresses(text + original.slice(cursor), keep), tokens };
}

const formatInline = (text, tokens) => esc(text)
  .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  .replace(/\+\+([^+\n]+)\+\+/g, '<u>$1</u>')
  .replace(/\u0000(\d+)\u0000/g, (_, n) => tokens[Number(n)] || '');

// Private messages share the forum's escaped inline syntax. The extra controls
// emit only named styles. Never turn message text into CSS or arbitrary HTML.
export const messageStyles = Object.freeze({
  size: Object.freeze(['small', 'normal', 'large', 'larger']),
  color: Object.freeze(['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'white'])
});

function messageInline(text, tokens) {
  const parts = [];
  const pattern = /\[(size|color)=([a-z]{3,8})\]|\[\/(size|color)\]/g;
  // Mark matched pairs before adding tags. Unbalanced markup stays literal.
  const stack = [];
  for (const match of text.matchAll(pattern)) {
    const [, kind, value, close] = match;
    if (kind && messageStyles[kind].includes(value)) stack.push(match);
    else if (close && stack.at(-1)?.[1] === close) {
      const open = stack.pop();
      parts.push([open, '<span class="pm-' + open[1] + '-' + open[2] + '">'], [match, '</span>']);
    }
  }
  let cursor = 0, marked = '';
  for (const [match, tag] of parts.sort((a,b) => a[0].index - b[0].index)) {
    marked += text.slice(cursor, match.index) + '\u0000' + (tokens.push(tag)-1) + '\u0000';
    cursor = match.index + match[0].length;
  }
  return formatInline(marked + text.slice(cursor), tokens);
}

function renderText(lines, message = false) {
  const inline = message ? messageInline : formatInline;
  let html = '', group = [], quote = false;
  const flush = () => {
    if (!group.length) return;
    const { text, tokens } = tokenizeInline(group.join('\n'));
    // Consecutive quoted lines form one quotation, including its attribution.
    if (quote) {
      html += '<blockquote>' + text.split('\n').map(line => inline(line, tokens)).join('<br>') + '</blockquote>';
      group = [];
      return;
    }
    let list = '';
    const close = () => { if (list) { html += '</' + list + '>'; list = ''; } };
    for (const line of text.split('\n')) {
      const bullet = line.match(/^\s*[-*] (.*)$/), number = line.match(/^\s*\d+\. (.*)$/), kind = bullet ? 'ul' : number ? 'ol' : '';
      if (kind) {
        if (list !== kind) { close(); list = kind; html += '<' + kind + '>'; }
        html += '<li>' + inline((bullet || number)[1], tokens) + '</li>';
      } else {
        close();
        const heading = message && line.match(/^(#{2,6}) (.+)$/);
        if (heading) {
          const tag = 'h' + heading[1].length;
          html += '<' + tag + '>' + inline(heading[2], tokens) + '</' + tag + '>';
        } else if (message && line === '---') html += '<hr>';
        else html += line ? '<div>' + inline(line, tokens) + '</div>' : '<br>';
      }
    }
    close();
    group = [];
  };
  for (const line of lines) {
    const quoted = /^\s*>/.test(line);
    if (quoted !== quote) { flush(); quote = quoted; }
    group.push(quoted ? line.replace(/^\s*> ?/, '') : line);
  }
  flush();
  return html;
}

function messageBlock(kind, lines) {
  if (kind === 'table') {
    const rows = lines.map(line => line.split('|'));
    const row = (cells, tag) => '<tr>' + cells.map(cell => {
      const {text,tokens} = tokenizeInline(cell.trim());
      return '<' + tag + '>' + messageInline(text,tokens) + '</' + tag + '>';
    }).join('') + '</tr>';
    return '<div class="pm-table"><table><thead>' + row(rows[0] || [],'th') + '</thead><tbody>' +
      rows.slice(1).map(cells => row(cells,'td')).join('') + '</tbody></table></div>';
  }
  const content = renderText(lines, true);
  return kind === 'box' ? '<div class="pm-box">' + content + '</div>'
    : '<details class="pm-spoiler"><summary>Spoiler</summary>' + content + '</details>';
}

function renderContent(value, message) {
  const lines = String(value ?? '').replace(/\r\n?/g, '\n').split('\n');
  let html = '', pending = [], code = null, fence = '', fenceLength = 0;
  let block = '';
  for (const line of lines) {
    if (block) {
      if (line === '[/' + block + ']') {
        html += messageBlock(block,pending);
        pending = [];
        block = '';
      } else pending.push(line);
      continue;
    }
    const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (code !== null) {
      if (marker && marker[1][0] === fence && marker[1].length >= fenceLength && !marker[2].trim()) {
        html += '<pre><code>' + esc(code.join('\n')) + '</code></pre>';
        code = null;
      } else code.push(line);
    } else if (marker) {
      html += renderText(pending, message);
      pending = [];
      code = [];
      fence = marker[1][0];
      fenceLength = marker[1].length;
    } else if (message && /^\[(box|spoiler|table)\]$/.test(line)) {
      html += renderText(pending, true);
      pending = [];
      block = line.slice(1,-1);
    } else pending.push(line);
  }
  if (code !== null) html += '<pre><code>' + esc(code.join('\n')) + '</code></pre>';
  if (block) pending.unshift('[' + block + ']');
  return html + renderText(pending, message);
}

function render(value) { return renderContent(value, false); }
export function renderMessage(value) { return renderContent(value, true); }

export { esc, render, plainMentions, memberIdPattern, IMAGE_PATH, MENTION, escapedAt };

// Latest is the unfiltered feed, never a category saved on a story.
export const NEWS_CATEGORIES = Object.freeze({
  'game-design': 'Game Design',
  'site-updates': 'Site Updates',
  events: 'Events'
});

const storyArt = new Map([
  [3, '/assets/news/alternate/closed-rulebook.webp?v=a6d187af8de5'],
  [4, '/assets/news/alternate/goku-raditz.webp?v=c2b4529be0f9'],
  [5, '/assets/news/build-your-next-deck-v3.webp?v=39165b25a80e']
]);

export function storyImageSource(id, upload, fallback = false) {
  // This story has an approved replacement for its original upload.
  return (id === 4 ? storyArt.get(id) : upload) || storyArt.get(id) ||
    (fallback ? '/assets/dragon-ball-online-card-back.webp' : null);
}

export function summary(html, limit=180) {
  const entities = {'&amp;':'&','&quot;':'"','&#39;':"'",'&lt;':'<','&gt;':'>'};
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&(?:amp|quot|#39|lt|gt);/g, s=>entities[s])
    .replace(/\s+/g, ' ').trim();
  return text.length > limit ? text.slice(0,limit-3).replace(/\s+\S*$/, '')+'…' : text;
}

export function topicPreview(topic, origin, path) {
  const url = new URL(path,origin);
  const body = render(topic.body);
  const description = summary(body) || topic.title;
  const upload = body.match(/<a class="forum-post-image" href="([^"]+)"/)?.[1];
  const image = Number(topic.category_id) === 4 ? storyImageSource(topic.id,upload,true) : upload || '/assets/dragon-ball-online-logo.webp';
  const canonical = esc(url.origin+url.pathname);
  const head = `<link rel="canonical" href="${canonical}"><meta name="description" content="${esc(description)}"><meta property="og:type" content="article"><meta property="og:site_name" content="Dragon Ball OCG"><meta property="og:title" content="${esc(topic.title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${canonical}"><meta property="og:image" content="${esc(new URL(image,url).href)}"><meta name="twitter:card" content="summary_large_image">`;
  return {description,head};
}
