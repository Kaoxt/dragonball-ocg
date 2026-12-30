const byId = id=>document.getElementById(id);
const home = '/decks/?view=library';
const path = id=>home+(id?'&folder='+encodeURIComponent(id):'');
const folderIcon='<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><path d="M2 6a2 2 0 0 1 2-2h5l2.3 2.5H20a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z"/></svg>';
const numberOfDecks = n=>n+' deck'+(n===1?'':'s');

export function setupLibrary({data,initial,save,render,message,create,blocked}) {
  const folders = data.folders ??= [];
  const find = id=>folders.find(folder=>folder.id===id);
  let current = find(initial);
  const dialog=byId('library-dialog'), form=byId('library-form');
  const fields=byId('library-fields'),error=byId('library-error'),submit=byId('library-submit');
  const menu=byId('new-menu');
  const sorted=()=>[...folders].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));
  const isBlocked=()=>{
    if (!blocked()) return false;
    message('Account sync is paused. Reload before changing your library.');
    return true;
  };
  function show(title,markup,action,apply) {
    byId('library-title').textContent=title;
    fields.innerHTML=markup;
    error.textContent='';
    submit.textContent=action;
    form.onsubmit=e=>{
      e.preventDefault();
      if (isBlocked()) { dialog.close(); return; }
      apply(new FormData(form));
    };
    if(!dialog.open)dialog.showModal();
  }
  byId('library-cancel').onclick=()=>dialog.close();
  byId('library-close').onclick=()=>dialog.close();
  document.addEventListener('click',event=>{if(!menu.contains(event.target))menu.open=false;});
  menu.onkeydown=event=>{
    if(event.key==='Escape'&&menu.open){menu.open=false;menu.querySelector('summary').focus();}
  };
  function closeMenu() {
    if(menu.open){menu.open=false;menu.querySelector('summary').focus();}
  }
  function choose() {
    closeMenu();
    if(isBlocked())return;
    if(data.decks.length>=100){message('You have reached 100 decks. Remove a deck before creating another.');return;}
    show('New Deck',`<fieldset class="new-deck-formats"><legend>Choose a format</legend>
      <label><input type="radio" name="format" value="expanded" required><span><strong>Expanded</strong>Z and GT cards</span></label>
      <label><input type="radio" name="format" value="z" required><span><strong>Focused Z</strong>Dragon Ball Z cards only</span></label>
      <label><input type="radio" name="format" value="gt" required><span><strong>Focused GT</strong>Dragon Ball GT cards only</span></label>
    </fieldset>`, 'Create Deck',values=>{
      dialog.close();
      create(values.get('format'),current?.id);
    });
  }
  byId('new-deck').onclick=choose;
  function edit(folder) {
    closeMenu();
    if(isBlocked())return;
    if(!folder && folders.length>=100){message('You have reached 100 folders.');return;}
    show(folder?'Rename folder':'New Folder',
      '<label>Folder name<input name="name" maxlength="70" required autocomplete="off" autofocus></label>',
      folder?'Rename':'Create Folder', values=>{
        const name=values.get('name').trim();
        if(/[\x00-\x1f\x7f]/.test(name)){
          error.textContent='Remove control characters from the folder name.';
          return;
        }
        if(!name || folders.some(f=>f!==folder && f.name.normalize().toLowerCase()===name.normalize().toLowerCase())){
          error.textContent=name?'That folder name is already in use.':'Enter a folder name.';
          form.elements.namedItem('name').focus();
          return;
        }
        if(folder)folder.name=name;
        else folders.push({id:crypto.randomUUID(),name});
        dialog.close();
        if(current&&!folder)open();
        else render();
        save(false);
        message(folder?'Folder renamed':'Folder created');
      });
    const input=form.elements.namedItem('name');
    input.value=folder?.name||'';
    input.focus();
    input.select();
  }
  byId('new-folder').onclick=()=>edit();
  function manage(folder) {
    if(isBlocked())return;
    show(folder.name,'<button type="button" data-rename>Rename folder</button>', 'Delete folder',()=>{
      show('Delete folder?', '<p></p>', 'Delete folder',()=>{
        for(const deck of data.decks)if(deck.folderId===folder.id)delete deck.folderId;
        folders.splice(folders.indexOf(folder),1);
        dialog.close();
        save(false);
        render();
        message('Folder deleted. Its decks are in My Decks.');
      });
      fields.querySelector('p').textContent='“'+folder.name+'” will be removed. Its decks will move to My Decks.';
    });
    fields.querySelector('[data-rename]').onclick=()=>edit(folder);
  }
  function move(deck) {
    if(isBlocked())return;
    show('Move deck','<p></p><label>Destination<select name="destination"></select></label>','Move',values=>{
      const folder=find(values.get('destination'));
      if(folder)deck.folderId=folder.id;
      else delete deck.folderId;
      dialog.close();
      save(false);
      render();
      message('Moved to '+(folder?.name||'My Decks'));
    });
    fields.querySelector('p').textContent=deck.name;
    const select=fields.querySelector('select');
    if(deck.folderId)select.add(new Option('My Decks',''));
    for(const folder of sorted())if(folder.id!==deck.folderId)select.add(new Option(folder.name,folder.id));
  }
  function open(folder) {
    current=folder;
    history.pushState(null,'',path(current?.id));
    render();
    byId('gallery-title').focus({preventScroll:true});
  }
  function folderTile(folder) {
    const tile=document.createElement('div');
    tile.className='library-folder';
    tile.innerHTML=`<a>${folderIcon}<strong></strong><small></small></a><button type="button" class="small-control" aria-haspopup="dialog">⋮</button>`;
    const link=tile.querySelector('a'),options=tile.querySelector('button');
    link.href=path(folder.id);
    link.onclick=e=>{
      if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
      e.preventDefault();
      open(folder);
    };
    tile.querySelector('strong').textContent=folder.name;
    tile.querySelector('small').textContent=numberOfDecks(data.decks.filter(d=>d.folderId===folder.id).length);
    options.setAttribute('aria-label','Folder options for '+folder.name);
    options.onclick=()=>manage(folder);
    return tile;
  }
  byId('all-decks').onclick=e=>{
    if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
    e.preventDefault();
    open();
  };
  function list() {
    const root=!current, showFolders=root && folders.length>0;
    byId('all-decks').hidden=root;
    byId('gallery-title').textContent=current?.name||'My Decks';
    byId('library-folders').hidden=!showFolders;
    byId('deck-folders').replaceChildren(...(showFolders?sorted().map(folderTile):[]));
    byId('tile-move').hidden=!folders.length;
    const decks=data.decks.filter(deck=>find(deck.folderId)===current);
    byId('gallery-count').textContent=numberOfDecks(root?data.decks.length:decks.length);
    const empty=byId('empty-library');
    empty.hidden=!!decks.length;
    if(!decks.length) {
      empty.querySelector('h2').textContent=current?'This folder is empty':'Your next deck starts here';
      empty.querySelector('p').textContent=current?
        'Create a deck here or choose Move to folder from a deck’s options in My Decks.':
        'Add a Main Personality to give your deck an avatar.';
    }
    return decks;
  }
  return {list,choose,move,get id(){return current?.id;},get url(){return path(current?.id);},restore(id){current=find(id);}};
}
