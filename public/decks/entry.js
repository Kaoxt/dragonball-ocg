const params=new URLSearchParams(location.search);
const view=params.get('view');
const accountAction=params.get('deck')||params.get('new')==='1'||params.get('import')==='1';

function showLogin(){
  const workspace=document.getElementById('deck-workspace');
  workspace.hidden=true;workspace.inert=true;
  const gate=document.getElementById('deck-access');
  for(const link of gate.querySelectorAll('a')){
    const url=new URL(link.href);
    url.searchParams.set('next',location.pathname+location.search);
    link.href=url.href;
  }
  gate.hidden=false;
}

async function openWorkspace(){
  // Ask for account decks alongside the session. A guest doesn't need the
  // builder or its full card catalog just to see the login prompt.
  const pending=new AbortController();
  const cancel=()=>{pending.abort();showLogin();};
  window.addEventListener('dragon:auth-signed-out',cancel);
  try{
    const response=await (window.DragonNetwork?.fetch||fetch)('/api/decks',{
      credentials:'same-origin',cache:'no-store',signal:pending.signal
    });
    if(response.status===401)return showLogin();
    if(!response.ok)throw Error('Unable to load account decks.');
    const result=await response.json();
    if(!result.userId)throw Error('Unable to verify your account.');
    await window.DragonSession?.ready;
    if(pending.signal.aborted)return;
    const {initialize}=await import('./decks.js?v=20270102-full-grid');
    if(!pending.signal.aborted)return initialize(result,showLogin);
  }catch(error){
    if(!pending.signal.aborted)throw error;
  }finally{
    window.removeEventListener('dragon:auth-signed-out',cancel);
  }
}

if(view==='library'||view==='builder'||(!view&&accountAction)){
  const heading=document.getElementById('deck-heading');
  heading.firstChild.textContent='My ';
  heading.nextElementSibling.textContent='Organize your decks, import a QR code or start a new deck.';
  await openWorkspace();
}else{
  const {showDirectory}=await import('./directory.js?v=20270102-public-list');
  showDirectory(params);
}
