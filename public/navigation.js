import './navigation-design.js?v=20261210-current-only';

const toggle=document.getElementById('nav-toggle'),nav=document.getElementById('site-navigation');
if(toggle&&nav){
 function setOpen(open){
  toggle.setAttribute('aria-expanded',String(open));
  toggle.setAttribute('aria-label',open?'Close navigation':'Open navigation');
  nav.classList.toggle('is-open',open);
 }
 const close=()=>setOpen(false);
 toggle.onclick=()=>setOpen(toggle.getAttribute('aria-expanded')!=='true');
 nav.addEventListener('click',e=>{if(e.target.closest('a[href]'))close();});
 // Browsers can restore this exact DOM on Back. Keep the page and its scroll position.
 window.addEventListener('pagehide',close);
 window.addEventListener('pageshow',e=>{if(e.persisted)close();});
 window.addEventListener('popstate',close);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){close();toggle.focus();}});
 document.addEventListener('click',e=>{if(!e.target.closest('.site-header'))close();});
}

