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
  const addresses = /(^|[\s([{"'<“‘\]])(\*{1,2}|\+\+)?((?:https?:\/\/|www\.)[^\s\0<>"`]+)/gi;
  return text.replace(addresses, (match, before, marker = '', raw) => {
    // Leave sentence punctuation and unpaired closers outside the link,
    // preserving balanced parentheses in paths and brackets in IPv6 hosts.
    const stop = raw.search(/\[\/(?:color|size|highlight|align|font|sup|sub|s)\]/);
    const suffix = stop < 0 ? '' : raw.slice(stop);
    if (stop >= 0) raw = raw.slice(0, stop);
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
      return before + marker + keep(webLink(parsed, label)) + raw.slice(end) + suffix;
    } catch { return match; }
  });
}

// Protect whole code spans, selected mentions and links before formatting.
// The scan can cross lines and requires matching backtick-run lengths.
function tokenizeInline(original, tokens) {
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
          const parsed = new URL(url);
          if (!parsed.username && !parsed.password) replacement = keep(webLink(parsed, linkLabel));
        }
      } catch { replacement = linkLabel; }
    }
    text += replacement;
    cursor = pattern.lastIndex;
  }
  return linkWebAddresses(text + original.slice(cursor), keep);
}

// The toolbar and renderer share this closed vocabulary. Never put user
// input into a style declaration, attribute name or HTML tag.
const colors = Object.freeze(['default', 'faint', 'prominent', 'red', 'orange', 'yellow', 'green', 'blue', 'indigo', 'violet']);
export const messageStyles = Object.freeze({
  size: Object.freeze(['80', '90', '100', '125', '150', '175', '200']),
  color: colors,
  highlight: colors,
  font: Object.freeze(['arial', 'arial-black', 'baskerville', 'comic', 'courier', 'georgia', 'impact', 'times', 'trebuchet', 'verdana']),
  align: Object.freeze(['left', 'center', 'right', 'justify'])
});
export const legacyStyles = Object.freeze({
  size: Object.freeze(['small', 'normal', 'large', 'larger']),
  color: Object.freeze(['purple', 'pink', 'white'])
});
const emphasis = {'**': 'strong', '*': 'em', '++': 'u'};
const alignment = value => value ? ' class="pm-align-' + value + '"' : '';
const restore = (value, tokens) => esc(value).replace(/\0(\d+)\0/g, (_, n) => tokens[n] || '');

// Match both kinds of toolbar delimiters together. A crossed or incomplete
// pair never emits an orphaned HTML tag. Code, links, mentions and uploads
// have already been replaced by opaque references.
function formatLines(lines, tokens) {
  const stack = [];
  const pattern = /\[(size|color|highlight|font|align)=([a-z0-9-]{1,12})\]|\[(s|sup|sub)\]|\[\/(size|color|highlight|font|align|s|sup|sub)\]|\*{1,6}|\+\+/g;
  for (const line of lines) {
    line.marks = [];
    const open = (kind, value, start, end) => {
      const tag = emphasis[kind] || kind;
      const mark = {kind, value, start, end, opening: true,
        html: kind === 'align' ? '' : value ? '<span class="pm-' + kind + '-' + value + '">' : '<' + tag + '>',
        close: kind === 'align' ? '' : value ? '</span>' : '</' + tag + '>'};
      stack.push(mark);
      line.marks.push(mark);
    };
    const close = (kind, start, end) => {
      if (stack.at(-1)?.kind !== kind) return;
      const mark = stack.pop();
      // Limit expansion when an entire multiline post has been wrapped
      // many times. Keep excessive wrappers as literal text.
      if (stack.length >= 16) return;
      mark.matched = true;
      line.marks.push({kind, start, end, matched: true, html: mark.close});
    };
    for (const match of line.text.matchAll(pattern)) {
      const [raw, kind, value, simple, closing] = match;
      let start = match.index;
      const end = start + raw.length;
      if (escapedAt(line.text, start)) continue;
      if (kind) {
        if (messageStyles[kind].includes(value) || legacyStyles[kind]?.includes(value)) open(kind, value, start, end);
      } else if (simple) open(simple, '', start, end);
      else if (closing) close(closing, start, end);
      else {
        // Preserve spaces selected along with words. A leading "* " is
        // still a list bullet, and a standalone marker can wrap a paragraph.
        const standalone = start === 0 && end === line.text.length;
        const canClose = standalone || start > 0 && (!/\s/.test(line.text[start-1]) ||
          raw.length > 3 || end === line.text.length || /\s|\[/.test(line.text[end]));
        const canOpen = standalone || end < line.text.length && (raw !== '*' || !/\s/.test(line.text[end]));
        while (start < end) {
          const top = stack.at(-1)?.kind;
          const rest = line.text.slice(start, end);
          if (canClose && top && rest.startsWith(top)) {
            close(top, start, start + top.length);
            start += top.length;
          } else if (canOpen) {
            // "***both** italic*" and "***both* bold**" start identically.
            const marker = rest === '***' && /^[^*]*\*\*(?!\*)/.test(line.text.slice(end)) ? '*' : rest.slice(0, 2);
            open(marker, '', start, start + marker.length);
            start += marker.length;
          } else break;
        }
      }
    }
  }
  // Close and reopen styles at each block boundary. Never span two list
  // items or headings with one inline element.
  const active = [];
  for (const row of lines) {
    row.align = active.findLast(mark => mark.kind === 'align')?.value;
    const prefix = active.map(mark => mark.html).join('');
    let text = '', cursor = 0, content = false;
    for (const mark of row.marks) {
      if (!mark.matched) continue;
      if (mark.start > cursor) content = true;
      text += row.text.slice(cursor, mark.start);
      cursor = mark.end;
      if (mark.kind === 'align') {
        if (mark.opening) row.align = mark.value;
      } else text += '\0' + (tokens.push(mark.html) - 1) + '\0';
      if (mark.opening) active.push(mark);
      else active.pop();
    }
    if (cursor && !content && cursor === row.text.length) row.skip = true;
    row.text = text + row.text.slice(cursor);
    const suffix = active.slice().reverse().map(mark => mark.close).join('');
    row.inline = value => prefix + restore(value, tokens) + suffix;
  }
  return lines;
}

function renderText(lines, tokens) {
  let html = '', list = '', quote = false;
  const close = () => { if (list) { html += '</' + list + '>'; list = ''; } };
  for (const {text, inline, quoted, code, align, skip} of formatLines(lines, tokens)) {
    if (skip) continue;
    const attrs = alignment(align);
    if (quoted) {
      close();
      html += quote ? '<br>' : '<blockquote>';
      html += align ? '<div' + attrs + '>' + inline(text) + '</div>' : inline(text);
      quote = true;
      continue;
    }
    if (quote) { html += '</blockquote>'; quote = false; }
    const bullet = text.match(/^\s*[-*] (.*)$/), number = text.match(/^\s*\d+\. (.*)$/), kind = bullet ? 'ul' : number ? 'ol' : '';
    if (kind) {
      if (list !== kind) { close(); list = kind; html += '<' + kind + '>'; }
      html += '<li' + attrs + '>' + inline((bullet || number)[1]) + '</li>';
    } else {
      close();
      const heading = text.match(/^(#{1,6}) (.+)$/);
      if (code) html += code;
      else if (heading) {
        const tag = 'h' + heading[1].length;
        html += '<' + tag + attrs + '>' + inline(heading[2]) + '</' + tag + '>';
      } else if (text === '---') html += '<hr>';
      else html += text ? '<div' + attrs + '>' + inline(text) + '</div>' : '<br>';
    }
  }
  close();
  return html + (quote ? '</blockquote>' : '');
}

function messageBlock(kind, lines, tokens) {
  if (kind === 'table') {
    const row = (line, tag) => '<tr>' + line.text.split('|').map(text => {
      const cell = formatLines([{text: text.trim()}], tokens)[0];
      return '<' + tag + alignment(cell.align) + '>' + (line.code || cell.inline(cell.text)) + '</' + tag + '>';
    }).join('') + '</tr>';
    return '<div class="pm-table"><table><thead>' + (lines.length ? row(lines[0],'th') : '') + '</thead><tbody>' +
      lines.slice(1).map(line => row(line,'td')).join('') + '</tbody></table></div>';
  }
  const content = renderText(lines, tokens);
  return kind === 'box' ? '<div class="pm-box">' + content + '</div>'
    : '<details class="pm-spoiler"><summary>Spoiler</summary>' + content + '</details>';
}

// Protect literal content before looking for block markers. A table separator
// or a line reading "[/box]" inside code must not split or close the block.
function tokenizeLines(value, tokens) {
  const lines = [], pending = [];
  let quoted = false, code = null, fence = '', fenceLength = 0;
  const flush = () => {
    if (!pending.length) return;
    const text = tokenizeInline(pending.join('\n'), tokens);
    for (const part of text.split('\n')) lines.push({text: part, quoted});
    pending.length = 0;
  };
  const endCode = () => {
    lines.push({text:'',code:'<pre><code>' + esc(code.join('\n')) + '</code></pre>'});
    code = null;
  };
  for (const line of String(value ?? '').replace(/\0/g, '\uFFFD').replace(/\r\n?/g, '\n').split('\n')) {
    const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (code !== null) {
      if (marker && marker[1][0] === fence && marker[1].length >= fenceLength && !marker[2].trim()) endCode();
      else code.push(line);
    } else if (marker) {
      flush();
      code = [];
      fence = marker[1][0];
      fenceLength = marker[1].length;
    } else {
      const quote = /^\s*>/.test(line);
      if (quoted !== quote) { flush(); quoted = quote; }
      pending.push(quoted ? line.replace(/^\s*> ?/, '') : line);
    }
  }
  if (code !== null) endCode();
  flush();
  return lines;
}

function render(value) {
  const tokens = [];
  let html = '', pending = [], block = '';
  for (const line of tokenizeLines(value, tokens)) {
    if (block) {
      if (!line.quoted && line.text === '[/' + block + ']') {
        html += messageBlock(block, pending, tokens);
        pending = [];
        block = '';
      } else pending.push(line);
    } else if (!line.quoted && /^\[(box|spoiler|table)\]$/.test(line.text)) {
      html += renderText(pending, tokens);
      pending = [];
      block = line.text.slice(1,-1);
    } else pending.push(line);
  }
  if (block) pending.unshift({text:'[' + block + ']'});
  return html + renderText(pending, tokens);
}

export { render as renderMessage };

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
