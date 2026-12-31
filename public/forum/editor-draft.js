import { IMAGE_PATH, messageStyles, legacyStyles } from './format.js?v=20261231-shared-editor';

const imagePath = new RegExp('^' + IMAGE_PATH + '$', 'i');
const topicPath = /^\/forums\/#?topic\/[1-9]\d{0,14}(?:\?reply=[1-9]\d{0,14})?$/;
const block = /^(DIV|P|H[1-6]|OL|UL|LI|HR|BLOCKQUOTE|PRE|DETAILS|TABLE|THEAD|TBODY|TFOOT|TR)$/;
const ignored = /^(SUMMARY|SCRIPT|NOSCRIPT|STYLE|TEMPLATE|SVG|MATH)$/i;
const clean = value => value.replace(/\u00a0/g,' ').replace(/\r\n?/g,'\n');
const unmark = value => value.replace(/\u200b/g,'');

// Ranges and textarea offsets both count UTF-16 units. Translate the two
// endpoints as each enclosing pair of delimiters is added, without placing
// markers in the live editable element or disturbing the browser's undo stack.
function wrap(part, left, right = left, perLine = false) {
  let text = '', start, end, from = 0;
  for (const line of perLine ? part.text.split('\n') : [part.text]) {
    if (from) text += '\n';
    // Browser-generated blank lines inherit the preceding inline tags. Do
    // not emit empty pairs there, but keep a style around its caret marker.
    const decorate = line || !perLine || !right;
    if (decorate) text += left;
    const to = from + line.length;
    if (part.start >= from && part.start <= to) start = text.length + part.start - from;
    if (part.end >= from && part.end <= to) end = text.length + part.end - from;
    text += line;
    if (decorate) text += right;
    from = to + 1;
  }
  return {text,start,end};
}

function link(node, part) {
  const href = node.getAttribute('href') || '';
  if (!part.text || /[\]\r\n]/.test(part.text) || node.querySelector('img')) return part;
  if (!topicPath.test(href)) {
    if (!/^https?:\/\//i.test(href) || /[\s<>\\]/.test(href)) return part;
    try {
      const target = new URL(href);
      if (target.username || target.password) return part;
      // Keep a typed URL (including www. and an omitted trailing slash) plain.
      const label = unmark(part.text).replace(/^www\./i, 'https://www.');
      if (/^https?:\/\//i.test(label) && !/\s/.test(label)) {
        try { if (new URL(label).href === target.href) return part; }
        catch { /* A label can look like a URL without being one. */ }
      }
    } catch { return part; }
  }
  return wrap(part, '[', '](' + href + ')');
}

function style(node, part) {
  for (const name of node.classList) {
    const match = /^pm-(size|color|highlight|font|align)-([a-z0-9-]+)$/.exec(name);
    if (!match) continue;
    const [,kind,value] = match;
    if (messageStyles[kind]?.includes(value) || legacyStyles[kind]?.includes(value)) {
      part = wrap(part, '[' + kind + '=' + value + ']', '[/' + kind + ']', true);
    }
  }
  return part;
}

function fence(value, symbol, min) {
  let length = min;
  for (const run of value.match(symbol === '~' ? /~+/g : /`+/g) || []) length = Math.max(length,run.length+1);
  return symbol.repeat(length);
}

export function readDraft(root, range) {
  function contents(parent, literal = false) {
    let text = '', start, end, previous;
    const nodes = parent.childNodes;
    const quoted = parent.tagName === 'BLOCKQUOTE';
    const structural = /^(TABLE|THEAD|TBODY|TFOOT|TR|UL|OL)$/.test(parent.tagName);
    let number = parent.tagName === 'OL' ? Math.max(1,parent.start) : 1;
    for (let i=0; i<=nodes.length; i++) {
      const node = nodes[i], tag = node?.tagName;
      const before = text.length;
      const skip = node && (ignored.test(tag) || (node.nodeType !== 1 && node.nodeType !== 3) ||
        (node.nodeType === 3 && (!node.data || (structural && !node.data.trim()))) ||
        (/^(THEAD|TBODY|TFOOT)$/.test(tag) && !node.rows.length));
      // A DOM boundary between two blocks means the end of the preceding
      // line for a selection end, or the start of the next line for a caret.
      if (node && !skip && previous && !(quoted && (tag === 'BR' || previous.tagName === 'BR'))) {
        if (parent.tagName === 'TR' && /^(TD|TH)$/.test(tag)) text += ' | ';
        else if (block.test(previous.tagName) || block.test(tag)) text += '\n';
      }
      if (range?.startContainer === parent && range.startOffset === i) start = text.length;
      if (range?.endContainer === parent && range.endOffset === i) end = range.collapsed ? text.length : before;
      if (!node) break;
      if (skip) {
        if (range?.startContainer === node) start = text.length;
        if (range?.endContainer === node) end = text.length;
        continue;
      }
      if (node.nodeType === 3) {
        const at = position => text.length + clean(node.data.slice(0,position)).length;
        if (range?.startContainer === node) start = at(range.startOffset);
        if (range?.endContainer === node) end = at(range.endOffset);
        text += clean(node.data);
      } else if (tag === 'BR') {
        // The last BR in an editable line is its browser filler. A BR on
        // its own between divs is still a blank line via the block boundaries.
        if (quoted || (node.nextSibling && !block.test(node.nextSibling.tagName))) text += '\n';
      } else {
        const part = element(node, literal, tag === 'LI' ? number++ : 0);
        if (part.start != null) start = text.length + part.start;
        if (part.end != null) end = text.length + part.end;
        text += part.text;
      }
      previous = node;
    }
    return {text,start,end};
  }

  function element(node, literal, number) {
    const tag = node.tagName;
    if (literal) return contents(node,true);
    if (tag === 'IMG') {
      const src = node.getAttribute('src') || '';
      const alt = clean(node.alt).replace(/[\]\n]/g,' ').slice(0,160);
      return {text:imagePath.test(src) ? '![' + alt + '](' + src + ')' : ''};
    }
    if (tag === 'HR') return {text:'---'};
    if (tag === 'PRE' || tag === 'CODE') {
      const part = contents(node,true);
      if (tag === 'CODE') return wrap(part,fence(part.text,'`',1));
      const ticks = fence(part.text,'~',3);
      return wrap(part,ticks+'\n','\n'+ticks);
    }
    let part = contents(node);
    if (tag === 'A') return link(node,part);
    if (tag === 'STRONG' || tag === 'B') return wrap(part,'**','**',true);
    if (tag === 'EM' || tag === 'I') return wrap(part,'*','*',true);
    if (tag === 'U') return wrap(part,'++','++',true);
    if (/^(S|STRIKE|SUB|SUP)$/.test(tag)) {
      const name = tag === 'STRIKE' ? 's' : tag.toLowerCase();
      return wrap(part,'['+name+']','[/'+name+']',true);
    }
    if (tag === 'BLOCKQUOTE') return wrap(part,'> ','',true);
    if (tag === 'TABLE') return wrap(part,'[table]\n','\n[/table]');
    if (tag === 'DETAILS') return wrap(part,'[spoiler]\n','\n[/spoiler]');
    if (tag === 'DIV' && node.classList.contains('pm-box')) return wrap(part,'[box]\n','\n[/box]');
    part = style(node,part);
    if (tag === 'LI') return wrap(part,node.parentNode.tagName === 'OL' ? number+'. ' : '- ','');
    if (/^H[1-6]$/.test(tag)) return wrap(part,'#'.repeat(Number(tag[1]))+' ','');
    return part;
  }

  const draft = contents(root);
  const text = unmark(draft.text);
  const offset = index => index == null ? text.length : unmark(draft.text.slice(0,index)).length;
  return {text,start:offset(draft.start),end:offset(draft.end)};
}
