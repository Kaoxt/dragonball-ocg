import {visualDraft} from './editor-visual.js?v=20270102-editor-shortcuts';

const fontNames = {
  arial:'Arial', 'arial-black':'Arial Black', baskerville:'Baskerville', comic:'Comic Sans MS',
  courier:'Courier New', georgia:'Georgia', impact:'Impact', times:'Times New Roman',
  trebuchet:'Trebuchet MS', verdana:'Verdana'
};
const title = text => text[0].toUpperCase() + text.slice(1);
const strip = text => text.replace(/^(?:#{1,6} |>\s?|[-*] |\d+\. )/gm,'')
  .replace(/^(?:~~~|---|\[\/?(?:table|box|spoiler)\])(?:\n|$)/gm,'')
  .replace(/\[([^\]\n]+)\]\(https?:\/\/[^\s<>]+\)/gi,'$1')
  .replace(/\[\/?(?:size|color|highlight|font|align|sub|sup|s)(?:=[a-z0-9-]+)?\]/g,'')
  .replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/\*([^*\n]+)\*/g,'$1')
  .replace(/\+\+([^+\n]+)\+\+/g,'$1').replace(/\x60([^\x60\n]+)\x60/g,'$1');

export function formattingTools({input, editor, bar, preview, mention, insertImage, icon, render, tags, fits, inProse, styles}) {
  const draft = visualDraft(input, render);
  const panel = document.createElement('div');
  panel.id = input.id + '-tools';
  panel.className = 'pm-format-panel';
  panel.hidden = true;
  panel.setAttribute('role','group');
  bar.after(panel);
  let active, selection, editingSource = false;
  const close = () => {
    active?.setAttribute('aria-expanded','false');
    active = null;
    panel.hidden = true;
    panel.replaceChildren();
  };
  const get = () => selection || draft.current();
  const selected = () => get().text.slice(get().start,get().end);
  const remember = () => { selection = draft.current(true); };
  bar.addEventListener('pointerdown',()=>{
    if (!active) remember();
  });
  editor.addEventListener('focusout',event => {
    if (event.target === draft.surface || event.target === input) remember();
    if (active && !bar.contains(event.relatedTarget) && !panel.contains(event.relatedTarget)) close();
  });
  const editable = event => {
    if (event.target === draft.surface || event.target === input) selection = null;
  };
  editor.addEventListener('focusin',editable);
  editor.addEventListener('input',editable);
  function replace(value, a=0, b=value.length, start=get().start, end=get().end, transient=false) {
    const {text} = get();
    close();
    if (draft.blocked()) return;
    if (!fits(input,start,end,value)) {
      input.setCustomValidity('Shorten your message before adding more formatting.');
      input.reportValidity();
      input.setCustomValidity('');
      return;
    }
    selection = null;
    draft.show({text:text.slice(0,start)+value+text.slice(end),start:start+a,end:start+b},transient);
  }
  function wrap(left,right=left,kind='') {
    const {text,start,end} = get();
    const chosen = selected();
    const before = text.slice(0,start), after = text.slice(end);
    const name=kind || left.match(/^\[([a-z]+)\]$/)?.[1] || left;
    const activeStyle = get().marks?.[name];
    const old = kind ? before.match(new RegExp('\\['+kind+'=[a-z0-9-]+\\]$'))?.[0] : left;
    if (!chosen && activeStyle && after.startsWith(right) && !before.endsWith(old)) {
      const offset=start+right.length;
      if (!left || !kind || left==='['+kind+'='+activeStyle+']') {
        close();
        selection=null;
        draft.show({text,start:offset,end:offset},true);
      } else replace(left+right,left.length,left.length,offset,offset,true);
      return;
    }
    if (old && before.endsWith(old) && after.startsWith(right) &&
        (left!=='*' || activeStyle || !before.endsWith('**'))) {
      if (old === left || !left) return replace(chosen,0,chosen.length,start-old.length,end+right.length);
      return replace(left+chosen+right,left.length,left.length+chosen.length,start-old.length,end+right.length,!chosen);
    }
    if (!left) {close();draft.focus();return;}
    const value = chosen.split('\n').map(line => left+line+right).join('\n');
    replace(value,left.length,value.length-right.length,start,end,!chosen);
  }
  function lineRange() {
    const {text,start,end}=get();
    const a = text.slice(0,start).lastIndexOf('\n')+1, next = text.indexOf('\n',end);
    const b = next === -1 ? text.length : next;
    return {a,b,body:text.slice(a,b)};
  }
  function lines(change) {
    const {a,b,body}=lineRange();
    const value = body.split('\n').map(change).join('\n');
    const offset = Math.max(0,value.length - (b-get().end));
    replace(value,offset,offset,a,b,!body && !!value.trim());
  }
  function block(prefix, suffix='', fallback='') {
    const {text,start,end} = get();
    const value = selected() || fallback;
    const left = (start && text[start-1]!=='\n'?'\n':'') + prefix;
    const right = suffix + (text[end]==='\n'?'':'\n');
    const length = fallback && !selected() ? value.split(' | ')[0].length : value.length;
    replace(left+value+right,left.length,left.length+length,start,end,!value && !!suffix);
  }
  // Use the same source and renderer as the toolbar. Only react to a single
  // typed character, never pasted text, IME composition or manual source edits.
  editor.addEventListener('beforeinput',event=>{
    if (event.target!==input && event.target!==draft.surface) return;
    if (event.defaultPrevented || !event.cancelable || event.isComposing || draft.blocked() ||
        event.inputType!=='insertText' || (event.data!==' ' && event.data!=='`')) return;
    if (editingSource && draft.surface.hidden) return;
    const {text,start,end}=draft.current();
    if (start!==end) return;
    const from=text.slice(0,start).lastIndexOf('\n')+1;
    const prefix=text.slice(from,start);
    let value=event.data, offset=1;
    if (event.data===' ') {
      if (!/^(?:#{1,6}|>|[-*]|1\.)$/.test(prefix)) return;
    } else if (prefix==='``' && (!text[start] || text[start]==='\n')) {
      value='`\n\n```';
      offset=2;
    } else if (!/(?:^|[^\\`])`[^`]+$/.test(prefix)) return;
    if (!inProse(text,from) || !fits(input,start,end,value)) return;
    event.preventDefault();
    selection=null;
    replace(value,offset,offset,start,end);
  });
  function control(parent,label,action,glyph) {
    const button=document.createElement('button');
    button.type='button';
    button.title=label;
    button.setAttribute('aria-label',label);
    if (glyph) button.innerHTML=icon(glyph);
    if (parent!==bar) button.append(label);
    button.onclick=action;
    parent.append(button);
    return button;
  }
  const item = (label,action,glyph) => control(panel,label,action,glyph);
  const tool = (name,action) => control(bar,name,action,name);
  function position() {
    if (!active) return;
    const toolbar=bar.parentElement;
    const box=toolbar.getBoundingClientRect(), trigger=active.getBoundingClientRect();
    panel.style.top=trigger.bottom-box.top+3+'px';
    panel.style.left=Math.max(0,Math.min(trigger.left-box.left,toolbar.clientWidth-panel.offsetWidth))+'px';
  }
  function dropdown(name,populate,style='') {
    const button=tool(name,async()=>{
      const opening=active!==button;
      close();
      if (!opening) return;
      active=button;
      button.setAttribute('aria-expanded','true');
      panel.hidden=false;
      panel.className='pm-format-panel '+style;
      panel.setAttribute('aria-label',name);
      panel.scrollTop=0;
      position();
      await populate();
      if (active!==button) return;
      position();
      const focus = panel.querySelector('input') || panel.querySelector('[aria-pressed=true]') || panel.querySelector('button');
      focus?.focus({preventScroll:true});
      panel.scrollIntoView({block:'nearest'});
    });
    button.setAttribute('aria-expanded','false');
    button.setAttribute('aria-controls',panel.id);
  }
  new ResizeObserver(position).observe(bar);
  editor.addEventListener('keydown',event=>{
    if (event.defaultPrevented) return;
    if ((event.target===input || event.target===draft.surface) && (event.ctrlKey||event.metaKey)) {
      const label={b:'Bold',i:'Italic',u:'Underline',k:'Link'}[event.key.toLowerCase()];
      if (label) {
        event.preventDefault();
        remember();
        bar.querySelector('[aria-label="'+label+'"]').click();
      }
    }
    if (!active) return;
    if (event.key==='Escape') {
      event.preventDefault();
      event.stopPropagation();
      active.focus();
      close();
    } else if (/^Arrow(Up|Down)$/.test(event.key) && event.target.tagName==='BUTTON') {
      const choices=[...panel.querySelectorAll('button')].filter(b=>b.offsetWidth && !b.disabled);
      event.preventDefault();
      const step=event.key==='ArrowUp'?-1:1;
      choices[(choices.indexOf(event.target)+step+choices.length)%choices.length]?.focus();
    }
  });
  input.form.addEventListener('reset',()=>{close();selection=null;editingSource=false;preview.hidden=true;preview.replaceChildren();});
  const codeBlock = () => block('~~~\n','\n~~~');
  dropdown('Paragraph style',()=>{
    const current=lineRange().body.match(/^(#{1,6}) /)?.[1].length || 0;
    for (let level=0;level<=6;level++) {
      const prefix=level?'#'.repeat(level)+' ':'';
      const choice=item(level?'Heading '+level:'Paragraph',()=>lines(line=>prefix+line.replace(/^#{1,6} /,'')));
      choice.className='pm-heading-'+level;
      choice.setAttribute('aria-pressed',String(level===current));
    }
    item('Code Block',codeBlock,'Code');
  },'pm-paragraph-panel');
  dropdown('Insert',()=>{
    const bounds=get().block;
    if (bounds) {
      item('New line above',()=>replace('\n',0,0,bounds.start,bounds.start),'Above');
      // Reuse the trailing blank line that Insert adds at the end of a draft.
      const after=get().text.slice(bounds.end)==='\n' ? bounds.end+1 : bounds.end;
      item('New line below',()=>replace('\n',1,1,bounds.end,after),'Below');
    }
    const list=(line,i,number)=> (number?(i+1)+'. ':'- ')+line.replace(/^\s*(?:[-*]|\d+\.) /,'');
    item('Ordered List',()=>lines((line,i)=>list(line,i,true)),'Numbered list');
    item('Bullet List',()=>lines((line,i)=>list(line,i,false)),'Bulleted list');
    item('Code Block',codeBlock,'Code');
    for (const label of ['Box','Spoiler']) {
      const key=label.toLowerCase();
      item(label,()=>block('['+key+']\n','\n[/'+key+']'),label);
    }
    item('Quote',()=>lines(line=>'> '+line),'Quote');
    item('Horizontal Rule',()=>replace('\n---\n',5,5,get().end,get().end),'Horizontal rule');
    item('Table',()=>block('[table]\n','\n[/table]','Heading 1 | Heading 2\nCell 1 | Cell 2'),'Table');
  });
  for (const [name,mark] of [['Bold','**'],['Italic','*'],['Underline','++']]) tool(name,()=>wrap(mark));
  function choices(parent,kind) {
    const current=get().marks?.[kind] || get().text.slice(0,get().start).match(new RegExp('\\['+kind+'=([a-z0-9-]+)\\]$'))?.[1];
    for (const value of styles[kind]) {
      const label=kind==='size'?value+'%':kind==='font'?fontNames[value]:title(value);
      const choice=control(parent,label,()=>{
        if (kind==='align') {
          const {a,b,body}=lineRange();
          const valueLines=body.split('\n').map(line=>{
            const part=line.replace(/^\[align=[a-z]+\](.*)\[\/align\]$/,'$1');
            return value==='left'?part:'[align='+value+']'+part+'[/align]';
          }).join('\n');
          const end=valueLines.length-(value==='left'?0:8);
          return replace(valueLines,end,end,a,b,!body);
        }
        const reset=value==='default'||value==='100';
        wrap(reset?'':'['+kind+'='+value+']','[/'+kind+']',kind);
      });
      choice.className='pm-'+kind+'-'+value;
      choice.setAttribute('aria-pressed',String(value===(current || {size:'100',color:'default',align:'left'}[kind])));
    }
  }
  dropdown('Font size',()=>choices(panel,'size'),'pm-size-panel');
  dropdown('Text color',()=>choices(panel,'color'),'pm-color-panel');
  dropdown('Link',()=>{
    const field = (label,name,placeholder,value) => {
      const el=document.createElement('input'), caption=document.createElement('label');
      caption.textContent=label;
      el.placeholder=placeholder;
      el.setAttribute('aria-label',name);
      el.value=value;
      el.autocomplete='off';
      caption.append(el);
      panel.append(caption);
      return el;
    };
    const title=field('Text','Link text','Link text',selected());
    const url=field('Url','Web address','E.g. https://google.com',/^https?:\/\//i.test(selected())?selected():'');
    url.inputMode='url';
    const error=document.createElement('span');
    error.setAttribute('role','alert');
    panel.append(error);
    const insert=item('Insert link',()=>{
      try {
        const target=new URL(url.value.trim());
        if (!['https:','http:'].includes(target.protocol)||target.username||target.password) throw Error();
        const label=(title.value.trim()||target.href).replace(/[\]\r\n]/g,' ');
        const href=target.href.replaceAll('(','%28').replaceAll(')','%29');
        const value='['+label+']('+href+')';
        replace(value,1,1+label.length);
      } catch {
        error.textContent='Enter an HTTP or HTTPS web address.';
        url.focus();
      }
    });
    for (const el of [title,url]) el.onkeydown=event=>{
      if (event.key==='Enter') {event.preventDefault();if(el===title&&!url.value)url.focus();else insert.click();}
    };
  },'pm-link-panel');
  tool('Insert image',()=>{
    if (draft.blocked()) return;
    const range=get();
    const {start,end}=range.text===input.value ? range : {start:input.selectionStart,end:input.selectionEnd};
    close();
    insertImage({start,end,show:()=>{
      if (draft.surface.hidden) draft.show(draft.current());
    }});
  });
  dropdown('Emoji',async()=>{
    panel.innerHTML='<div class="page-loader" role="status" aria-label="Loading emoji"></div>';
    try {
      const {symbolPicker}=await import('./editor-symbols.js?v=20261231-shared-editor');
      if (!active || !panel.classList.contains('pm-emoji-panel')) return;
      panel.replaceChildren();
      symbolPicker(panel,symbol=>replace(symbol,symbol.length,symbol.length));
    } catch {
      if (active && panel.classList.contains('pm-emoji-panel')) panel.textContent='Could not load the picker. Close and try again.';
    }
  },'pm-emoji-panel');
  function clearFormatting() {
    const {a,b,body}=lineRange();
    if (selected() && strip(selected())!==selected()) {
      const clean=strip(selected());
      replace(clean,0,clean.length);
    } else {
      const clean=strip(body);
      replace(clean,clean.length,clean.length,a,b);
    }
  }
  function reflect() {
    const marks=draft.marks();
    for (const [label,mark] of [['Bold','**'],['Italic','*'],['Underline','++']]) {
      bar.querySelector('[aria-label="'+label+'"]').setAttribute('aria-pressed',String(!!marks[mark]));
    }
  }
  for (const target of [input,draft.surface]) {
    for (const name of ['input','keyup','pointerup']) target.addEventListener(name,reflect);
  }
  bar.addEventListener('click',reflect);
  panel.addEventListener('click',reflect);
  reflect();
  dropdown('More formatting',()=>{
    item('Inline Code',()=>wrap('`'),'Code');
    const clear=item('Clear formatting',clearFormatting,'Clear formatting');
    clear.disabled=!Object.keys(get().marks || {}).length && strip(input.value)===input.value;
    for (const [label,tag,glyph] of [['Strikethrough','s','Strike'],['Subscript','sub','Sub'],['Superscript','sup','Sup']]) {
      item(label,()=>wrap('['+tag+']','[/'+tag+']'),glyph);
    }
    for (const [label,kind,glyph] of [['Font family','font','Font'],['Text Align','align','Align'],['Highlight Color','highlight','Highlight']]) {
      const group=document.createElement('div');
      const button=item(label,()=>{
        const open=group.hidden;
        for (const previous of panel.querySelectorAll('.pm-submenu')) {
          previous.hidden=true;
          previous.previousElementSibling.setAttribute('aria-expanded','false');
        }
        group.hidden=!open;
        button.setAttribute('aria-expanded',String(open));
        if (open) button.scrollIntoView({block:'nearest'});
      },glyph);
      button.setAttribute('aria-expanded','false');
      group.className='pm-submenu';
      group.hidden=true;
      panel.append(group);
      if (kind==='font') control(group,'Default',()=>wrap('','[/font]','font'));
      choices(group,kind);
    }
    if (mention) {
      const tag=item('Tag a member',()=>{close();mention.click();});
      tag.prepend('@  ');
    }
    item(preview.hidden?'Preview':'Close preview',()=>{
      close();
      preview.hidden=!preview.hidden;
      preview.innerHTML=render(tags.encoded())||'<p>Nothing to preview yet.</p>';
      if (!preview.hidden) preview.scrollIntoView({block:'nearest'});
      else draft.focus();
    },'Preview');
    if (!draft.surface.hidden) item('Edit source',()=>{close();editingSource=true;draft.plain();},'Code');
  },'pm-more-panel');
  input.addEventListener('input',()=>{if (!preview.hidden) preview.innerHTML=render(tags.encoded());});
}
