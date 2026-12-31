import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createEditor} from '../public/forum/editor.js';
import * as DragonForumFormat from '../public/forum/format.js';
const {render, plainMentions} = DragonForumFormat;
test('production image policy permits local upload decoding and attachment previews only as images',()=>{
 const headers=fs.readFileSync(new URL('../public/_headers',import.meta.url),'utf8');
 const policy=headers.match(/^\s*Content-Security-Policy:\s*(.+)$/m)[1];
 const directives=Object.fromEntries(policy.split(';').map(value=>value.trim().split(/\s+/)).map(([name,...sources])=>[name,sources]));
 for(const scheme of ['blob:','data:']){
  assert.ok(directives['img-src'].includes(scheme),`${scheme} images must be usable by the upload compressor and previews`);
  for(const directive of ['script-src','frame-src','connect-src','default-src'])assert.ok(!directives[directive].includes(scheme),`${scheme} must stay restricted to images`);
 }
 assert.deepEqual(directives['object-src'],["'none'"]);
});
test('formatting supports toolbar syntax and keeps code literal',()=>{
 const html=render('**bold** *italic* ++underline++\n> quote\n- first\n- second\n1. numbered\n`**literal**`\n```\n<script>\n```');
 for(const expected of ['<strong>bold</strong>','<em>italic</em>','<u>underline</u>','<blockquote>quote</blockquote>','<ul><li>first</li><li>second</li></ul>','<ol><li>numbered</li></ol>','<code>**literal**</code>','&lt;script&gt;'])assert.ok(html.includes(expected),expected);
});
test('HTML and link attributes are escaped and dangerous schemes stay text',()=>{
 const html=render('<img src=x onerror=alert(1)>\n[x](javascript:alert(1))\n[x](https://example.com/"onclick="alert)');
 assert.ok(!html.includes('<img'));assert.ok(!html.includes('href="javascript:'));assert.ok(!html.includes('"onclick="'));assert.ok(html.includes('rel="noopener noreferrer nofollow"'));
 assert.ok(render('[ok](https://example.com)').includes('href="https://example.com/"'));
});

const memberId = '12345678-1234-1234-abcd-1234567890ab';
const token = name => '@[' + name.replace(/[\\[\]]/g, '\\$&') + '](member:' + memberId + ')';

test('pasted web addresses link safely without absorbing sentence punctuation or formatting', () => {
  const deck = 'https://swudb.com/deck/wtWhmQojReNm';
  const html = render(deck + '\n> See (http://example.org/wiki/Deck_(game)).\n- **www.example.com** and https://example.org/?a=1&b=2#cards!');
  assert.ok(html.includes('<a href="' + deck + '" target="_blank" rel="noopener noreferrer nofollow">' + deck + '</a>'));
  assert.match(html, /<blockquote>See \(<a href="http:\/\/example\.org\/wiki\/Deck_\(game\)"[^>]+>[^<]+<\/a>\)\.<\/blockquote>/);
  assert.match(html, /<strong><a href="https:\/\/www\.example\.com\/"[^>]+>www\.example\.com<\/a><\/strong>/);
  assert.match(html, /href="https:\/\/example\.org\/\?a=1&amp;b=2#cards"[^>]+>https:\/\/example\.org\/\?a=1&amp;b=2#cards<\/a>!/);
});

test('bare links leave code, existing links, mentions and uploads intact', () => {
  const url = 'https://example.com';
  const html = render([
    '`' + url + '`', '~~~', url, '~~~', '[' + url + '](https://example.org)',
    token(url), '![' + url + '](/api/forum/images/12345678-1234-4234-abcd-1234567890ab)'
  ].join('\n'));
  assert.equal((html.match(/<a /g) || []).length, 3);
  assert.equal((html.match(/<code>https:\/\/example\.com<\/code>/g) || []).length, 2);
  assert.ok(html.includes('href="https://example.org/"'));
  assert.ok(html.includes('>@' + url + '</a>'));
  assert.ok(html.includes('alt="' + url + '"'));
});

test('unsafe schemes, credentials and malformed addresses stay plain text', () => {
  for (const value of ['javascript:alert(1)', 'data:text/html,https://example.com', 'ftp://www.example.org',
    'user@www.example.org', 'https://safe.example@evil.example', 'https:///missing.host', 'https://bad:port', 'https://x\\y']) {
    assert.doesNotMatch(render(value), /<a /, value);
  }
  const html = render('https://example.org/"onclick="bad <script>alert(1)</script>');
  assert.doesNotMatch(html, /"onclick="|<script>/);
});

function mockEditor(value='') {
  const element = () => Object.assign(new EventTarget(), {
    children: [], dataset: {}, append(...nodes) { this.children.push(...nodes); },
    replaceChildren() { this.children = []; }, before() {}, prepend() {}, closest() {},
    setAttribute() {}, removeAttribute() {}, getAttribute() {},
  });
  const input = element(), document = { createElement: element };
  Object.assign(input, {
    value, name:'body', maxLength:10000, form:element(), focus() { document.activeElement = input; },
    setRangeText(text,start,end) {
      this.value = this.value.slice(0,start) + text + this.value.slice(end);
      this.selectionStart = this.selectionEnd = start + text.length;
    },
  });
  input.form.querySelector = () => null;
  let picker, lookup, finish;
  input.after = node => { picker = node; };
  const queries = [];
  const window = { DragonForumFormat, DragonForum: { api({q}) {
    queries.push(q);
    return new Promise(resolve => { finish = resolve; });
  } } };
  // Exercise the native draft and autocomplete independently of the visual toolbar.
  createEditor({...window, document, Event, setTimeout(fn) { lookup = fn; }, clearTimeout() { lookup = null; }},
    () => {}).attach({querySelectorAll: () => [input]});
  document.activeElement = input;
  const type = (value, caret = value.length) => {
    input.value = value;
    input.selectionStart = input.selectionEnd = caret;
    input.dispatchEvent(new Event('input'));
  };
  const submit = () => {
    const formData = new Map();
    input.form.dispatchEvent(Object.assign(new Event('formdata'), {formData}));
    return formData.get('body');
  };
  return {input,picker,queries,type,submit,get lookup() { return lookup; },finish: result => finish(result)};
}

test('member autocomplete searches only the active handle and discards late results after punctuation', async () => {
  const editor = mockEditor();
  const {type,queries,picker,finish} = editor;
  type('Hey @Kaoxt');
  const result = editor.lookup();
  assert.deepEqual(queries, ['Kaoxt']);
  type('Hey @Kaoxt, hello!');
  finish({ members: [{member_id: memberId, author:'Kaoxt'}] });
  await result;
  assert.equal(picker.hidden,true);
  assert.equal(editor.lookup,null);
  for (const text of ['@Kaoxt ', '@Kaoxt please', 'email@Kaoxt', '> @Kaoxt', '`@Kaoxt', 'https://example.com/?@Kaoxt', token('Jamie Lee')]) {
    type(text);
    assert.equal(editor.lookup,null,text);
  }
  type('@Kaoxt',3);
  assert.equal(editor.lookup,null);
});

test('selected tags keep their account ID through surrounding edits without exposing it in the draft', async () => {
  const editor = mockEditor();
  const {input,type,submit} = editor;
  type('Hello @Jam');
  const result = editor.lookup();
  editor.finish({members:[{member_id:memberId,author:'Jamie Lee'}]});
  await result;
  input.dispatchEvent(Object.assign(new Event('keydown'), {key:'Enter'}));
  assert.equal(input.value,'Hello @Jamie Lee ');
  type('Hello @Jamie Lee today');
  type('Say hello @Jamie Lee today',9);
  const stored = 'Say hello ' + token('Jamie Lee') + ' today';
  assert.equal(submit(),stored);
  const reopened = mockEditor(stored);
  assert.equal(reopened.input.value,'Say hello @Jamie Lee today');
  assert.equal(reopened.submit(),stored);
  reopened.type(reopened.input.value,'Say hello @Jamie'.length);
  assert.equal(reopened.lookup,null,'a selected name must not reopen autocomplete');
  reopened.type('Say hello **@Jamie Lee** today',10);
  assert.equal(reopened.submit(),'Say hello **' + token('Jamie Lee') + '** today');
  reopened.type('Say hello @Jamie Lee2 today',21);
  assert.equal(reopened.submit(),'Say hello @Jamie Lee2 today');
  type('Say hello @Other today');
  assert.equal(submit(),'Say hello @Other today');
  const multiple = token('Tom ` T') + ' ' + token('Jamie Lee');
  assert.equal(mockEditor(multiple).submit(),multiple);
});

test('selected mentions render a clean label and a canonical internal member link', () => {
  const html = render('Hello ' + token('Jamie Lee') + '!');
  assert.ok(html.includes('<a class="forum-mention" href="/forums/#member/' + memberId + '">@Jamie Lee</a>'));
  assert.ok(!html.includes('](member:'));
  assert.ok(render(token('Jamie').replace(memberId, memberId.toUpperCase())).includes('#member/' + memberId));
  assert.equal(plainMentions('Hi ' + token('Jamie Lee')), 'Hi @Jamie Lee');
});

test('mention labels escape HTML and preserve literal formatting, brackets and backslashes', () => {
  const name = 'A [Team] \\ *name* `code` <img src=x> "Q"';
  const html = render(token(name));
  assert.ok(html.includes('@A [Team] \\ *name* `code` &lt;img src=x&gt; &quot;Q&quot;</a>'));
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<em>'));
  assert.ok(!html.includes('<code>'));
  assert.equal(plainMentions(token(name)), '@' + name);
});

test('invalid mention IDs and escaped literal tokens cannot become profile links', () => {
  for (const id of ['not-a-member', memberId + '" onclick="alert(1)', '../admin', 'javascript:alert(1)']) {
    const html = render('@[<b>name</b>](member:' + id + ')');
    assert.ok(!html.includes('class="forum-mention"'));
    assert.ok(!html.includes('<b>'));
  }
  assert.ok(!render('\\' + token('Jamie')).includes('class="forum-mention"'));
  assert.ok(render('\\\\' + token('Jamie')).includes('class="forum-mention"'));
});

test('mentions in code stay literal while quoted member labels remain readable', () => {
  for (const text of ['`' + token('Jamie') + '`', '```\n' + token('Jamie') + '\n```']) {
    const html = render(text);
    assert.ok(html.includes('<code>'));
    assert.ok(html.includes('](member:' + memberId + ')'));
    assert.ok(!html.includes('class="forum-mention"'));
  }
  const quote = render('> ' + token('Jamie Lee'));
  assert.ok(quote.includes('<blockquote>'));
  assert.ok(quote.includes('>@Jamie Lee</a>'));
});

test('language, tilde and indented fences keep mentions literal until the matching close', () => {
  for (const [open, close] of [['```js', '```'], ['~~~text', '~~~'], ['  ```', '  ```'], ['````', '````']]) {
    const html = render(open + '\n' + token('Jamie') + '\n' + close + '\n' + token('After code'));
    assert.ok(html.includes('<pre><code>' + token('Jamie') + '</code></pre>'));
    assert.equal((html.match(/class="forum-mention"/g) || []).length, 1);
    assert.ok(html.includes('>@After code</a>'));
  }
});

test('matching inline backtick runs can span lines without rendering mentions as links', () => {
  const html = render('Before ``first ` tick\n' + token('Jamie') + '`` after ' + token('Visible'));
  assert.ok(html.includes('<code>first ` tick\n' + token('Jamie') + '</code>'));
  assert.equal((html.match(/class="forum-mention"/g) || []).length, 1);
  assert.ok(html.includes('>@Visible</a>'));
});

test('encoded mention labels obey the same 160-character limit as the server', () => {
  const accepted = '@[' + '\\]'.repeat(80) + '](member:' + memberId + ')';
  const tooLong = '@[' + '\\]'.repeat(81) + '](member:' + memberId + ')';
  assert.ok(render(accepted).includes('class="forum-mention"'));
  assert.ok(!render(tooLong).includes('class="forum-mention"'));
  assert.equal(plainMentions(tooLong), tooLong);
});


test('a quoted author and message share one box, with the reply outside', () => {
  const html = render('> Kurt wrote:\n> Glad you like it!\n\nTest');
  assert.equal(html, '<blockquote>Kurt wrote:<br>Glad you like it!</blockquote><br><div>Test</div>');
});

test('quoted links in existing posts and new posts open the same reply', () => {
  for (const path of ['/forums/#topic/8?reply=3','/forums/topic/8?reply=3']) {
    assert.ok(render('> [Jamie wrote:]('+path+')').includes('<a href="/forums/topic/8?reply=3">Jamie wrote:</a>'));
  }
});

test('quoted paragraphs stay together while separate quotations stay separate', () => {
  const html = render('> First paragraph\n>\n> Second paragraph\n\nReply\n\n> Another quotation');
  assert.equal((html.match(/<blockquote>/g) || []).length, 2);
  assert.ok(html.includes('<blockquote>First paragraph<br><br>Second paragraph</blockquote>'));
  assert.ok(html.includes('<div>Reply</div>'));
});

test('multiline quotes preserve safe inline formatting and escaped HTML', () => {
  const html = render('> **Kurt wrote:**\n> <script>alert(1)</script>\n> [link](https://example.com)');
  assert.equal((html.match(/<blockquote>/g) || []).length, 1);
  assert.ok(html.includes('<strong>Kurt wrote:</strong><br>&lt;script&gt;'));
  assert.ok(html.includes('href="https://example.com/"'));
  assert.ok(!html.includes('<script>'));
});

test('uploaded images render inline with escaped captions and safe local URLs', () => {
  const path = '/api/forum/images/12345678-1234-4234-abcd-1234567890ab';
  const html = render('Before\n![Deck <img onerror="bad">](' + path + ')\nAfter');
  assert.ok(html.includes('class="forum-post-image"'));
  assert.ok(html.includes('src="' + path + '"'));
  assert.ok(html.includes('alt="Deck &lt;img onerror=&quot;bad&quot;&gt;"'));
  assert.ok(html.includes('<div>After</div>'));
  assert.equal((html.match(/<img /g) || []).length, 1);
});

test('image syntax stays literal in code, when escaped, or with untrusted URLs', () => {
  const image = '![Image](/api/forum/images/12345678-1234-4234-abcd-1234567890ab)';
  for (const value of ['`' + image + '`', '```\n' + image + '\n```', '\\' + image,
    '![x](javascript:alert(1))', '![x](data:image/svg+xml,test)', '![x](https://example.com/image.jpg)',
    '![x](/api/forum/images/../../admin)', '![x](/api/forum/images/12345678-1234-4234-abcd-1234567890ab?x="bad")']) {
    assert.ok(!render(value).includes('<img '), value);
  }
});

test('posts and private messages share headings, legacy named formatting, blocks and tables',()=>{
  const body=[
    '# Title','## First','### Second','#### Third','##### Fourth','###### Fifth',
    '[size=large][color=red]**Ready**[/color][/size]','---',
    '[box]','Check the *rules*','[/box]','[spoiler]','The answer is 42.','[/spoiler]',
    '[table]','Card | Quantity','[Deck](https://example.com/) | ++2++','[/table]',
    '1. Start','2. Finish','- Then shuffle','> One more game?','~~~','## literal','[box]','~~~'
  ].join('\n');
  const html=DragonForumFormat.renderMessage(body);
  for(let i=1;i<=6;i++)assert.ok(html.includes('<h'+i+'>'));
  assert.ok(html.includes('<span class="pm-size-large"><span class="pm-color-red"><strong>Ready</strong></span></span>'));
  assert.ok(html.includes('<hr>'));
  assert.match(html,/<div class="pm-box"><div>Check the <em>rules<\/em>/);
  assert.match(html,/<details class="pm-spoiler"><summary>Spoiler<\/summary><div>The answer is 42\.<\/div><\/details>/);
  assert.match(html,/<thead><tr><th>Card<\/th><th>Quantity<\/th><\/tr><\/thead>/);
  assert.match(html,/<td><a href="https:\/\/example\.com\/".*?<\/a><\/td><td><u>2<\/u><\/td>/);
  assert.match(html,/<ol><li>Start<\/li><li>Finish<\/li><\/ol><ul><li>Then shuffle<\/li><\/ul>/);
  assert.ok(html.includes('<blockquote>One more game?</blockquote>'));
  assert.ok(html.includes('<pre><code>## literal\n[box]</code></pre>'));
  assert.equal(render(body),html);
});

test('shared formatting rejects untrusted attributes, styles, markup and unsafe links',()=>{
  const {renderMessage}=DragonForumFormat;
  const body=[
    '## <img src=x onerror=alert(1)>',
    '[color=red" onclick="bad]a[/color] [size=huge]b[/size] [size=constructor]c[/size]',
    '[size=small]<script>alert(1)</script>[/size]',
    '[spoiler]','[bad](javascript:alert(1))','[/spoiler]',
    '[table]','</th><img src=x> | </td><style>','[/table]',
    '[color=blue]unclosed', '[box]', '<script>', '[spoiler]'
  ].join('\n');
  const html=renderMessage(body);
  assert.equal(render(body),html);
  assert.doesNotMatch(html,/<(?:script|img|style)|<a |onclick="bad|class="pm-color|pm-size-(?:huge|constructor)|class="pm-box"/i);
  assert.ok(html.includes('<span class="pm-size-small">&lt;script&gt;alert(1)&lt;/script&gt;</span>'));
  assert.ok(html.includes('&lt;/th&gt;&lt;img src=x&gt;'));
  assert.ok(html.includes('[color=blue]unclosed'));
  assert.ok(renderMessage('\x60[size=large]text[/size]\x60').includes('<code>[size=large]text[/size]</code>'));
});

test('toolbar styles and old messages render only predefined class names',()=>{
  const colors=['default','faint','prominent','red','orange','yellow','green','blue','indigo','violet'];
  const styles={
    size:['80','90','100','125','150','175','200'],color:colors,highlight:colors,
    font:['arial','arial-black','baskerville','comic','courier','georgia','impact','times','trebuchet','verdana'],
    align:['left','center','right','justify']
  };
  assert.deepEqual(DragonForumFormat.messageStyles,styles);
  const legacy={size:['small','normal','large','larger'],color:['purple','pink','white']};
  for(const [key,values] of Object.entries(styles)){
    for(const value of values.concat(legacy[key]||[])){
      const source='['+key+'='+value+']Text[/'+key+']';
      const expected=key==='align'?'<div class="pm-align-'+value+'">Text</div>':
        '<div><span class="pm-'+key+'-'+value+'">Text</span></div>';
      assert.equal(render(source),expected);
      assert.equal(DragonForumFormat.renderMessage(source),expected);
    }
  }
});

test('nested toolbar formatting is balanced across lines and follows block alignment',()=>{
  const source=[
    '# [align=center][size=175]***Title***[/size][/align]',
    '[align=right][font=arial-black][highlight=yellow][color=indigo]**one *two ++three++***[/color][/highlight][/font]',
    '[s]first','second[/s] H[sub]2[/sub]O and 2[sup]3[/sup][/align]',
    '- [align=left]item[/align]',
    '[table]','[align=center]a[/align] | b','[align=justify]c[/align] | [align=right]d[/align]','[/table]'
  ].join('\n');
  const html=render(source);
  assert.equal(DragonForumFormat.renderMessage(source),html);
  assert.ok(html.includes('<h1 class="pm-align-center"><span class="pm-size-175"><strong><em>Title</em></strong></span></h1>'));
  assert.ok(html.includes('<div class="pm-align-right"><span class="pm-font-arial-black"><span class="pm-highlight-yellow"><span class="pm-color-indigo"><strong>one <em>two <u>three</u></em></strong></span></span></span></div>'));
  assert.ok(html.includes('<div class="pm-align-right"><s>first</s></div><div class="pm-align-right"><s>second</s> H<sub>2</sub>O and 2<sup>3</sup></div>'));
  assert.ok(html.includes('<ul><li class="pm-align-left">item</li></ul>'));
  assert.ok(html.includes('<th class="pm-align-center">a</th><th>b</th>'));
  assert.ok(html.includes('<td class="pm-align-justify">c</td><td class="pm-align-right">d</td>'));
  assert.equal(render('[color=blue]**line one\nline two**[/color]'),
    '<div><span class="pm-color-blue"><strong>line one</strong></span></div><div><span class="pm-color-blue"><strong>line two</strong></span></div>');
  assert.equal(render('*italic **bold***'),'<div><em>italic <strong>bold</strong></em></div>');
  assert.equal(render('***both** italic*'),'<div><em><strong>both</strong> italic</em></div>');
  assert.equal(render('***both* bold**'),'<div><strong><em>both</em> bold</strong></div>');
  assert.equal(render('**first ****second**'),'<div><strong>first </strong><strong>second</strong></div>');
  assert.equal(render('**\nparagraph\n**'),'<div><strong>paragraph</strong></div>');
});

test('code, links, uploads and selected members are opaque to block and inline formatting',()=>{
  const upload='![<b> alt](/api/forum/images/12345678-1234-4234-abcd-1234567890ab)';
  const body=[
    '[box]','~~~','[/box]','[s]'+token('Jamie')+'[/s] '+upload,'~~~','[/box]',
    '`[color=red]code','[spoiler]',token('Jamie')+'[/color]`',
    '[table]','Head | Another','`a|b` | '+token('a|b *text*'),'[/table]',
    '[color=red]https://example.org/path[/color]',
    '[font=georgia]'+upload+'[/font]'
  ].join('\n');
  const html=render(body);
  assert.equal(DragonForumFormat.renderMessage(body),html);
  assert.ok(html.includes('<div class="pm-box"><pre><code>[/box]\n[s]'+token('Jamie')+'[/s]'));
  assert.ok(html.includes('<code>[color=red]code\n[spoiler]\n'+token('Jamie')+'[/color]</code>'));
  assert.ok(html.includes('<td><code>a|b</code></td><td><a class="forum-mention"'));
  assert.ok(html.includes('>@a|b *text*</a></td>'));
  assert.ok(html.includes('<span class="pm-color-red"><a href="https://example.org/path"'));
  assert.equal((html.match(/class="forum-mention"/g)||[]).length,1);
  assert.equal((html.match(/<img /g)||[]).length,1);
  assert.ok(html.includes('alt="&lt;b&gt; alt"'));
});

test('hostile and incomplete formatting stays inert, including comments and fake token references',()=>{
  const input=[
    '<!-- <img src=x onerror="bad"> -->','[size=81]x[/size] [size=999]x[/size]',
    '[font=constructor]x[/font] [color=var(--x)]x[/color]',
    '[align=center" style="background:url(javascript:bad)]x[/align]',
    '[highlight=red;background:blue]x[/highlight] [highlight=pink]x[/highlight]',
    '[font=arial-black]unclosed', '![bad](data:image/svg+xml,bad)',
    '[sign in](https://safe.example@evil.example)',
    '[s]one[color=red]two[/s]three[/color]', '\0'+'0\0 '+token('Jamie')
  ].join('\n');
  const html=render(input);
  assert.equal(DragonForumFormat.renderMessage(input),html);
  assert.ok(html.includes('&lt;!-- &lt;img src=x onerror=&quot;bad&quot;&gt; --&gt;'));
  assert.doesNotMatch(html,/<!--|<img |<s>| style="|href="https:|class="pm-(?:highlight|size|font|align)-/);
  assert.ok(html.includes('[font=arial-black]unclosed'));
  assert.equal((html.match(/class="forum-mention"/g)||[]).length,1);
  assert.equal((html.match(/<span /g)||[]).length,(html.match(/<\/span>/g)||[]).length);
  const deep=render('[color=blue]'.repeat(100)+'text'+'[/color]'.repeat(100));
  assert.ok((deep.match(/<span /g)||[]).length<=16);
});
