import './navigation-design.js?v=20261210-current-only';

// Local servers serve the source pages directly. Published pages already
// contain the full footer, so they never request a separate fragment.
const footerSlot = document.querySelector('body > footer[data-shared-footer]');
if (footerSlot) {
  fetch('/footer.html')
    .then(response => {
      if (!response.ok) throw new Error('Footer request failed: ' + response.status);
      return response.text();
    })
    .then(html => {
      const template = document.createElement('template');
      template.innerHTML = html.trim();
      const footer = template.content.firstElementChild;
      if (!footer?.matches('footer.site-footer')) throw new Error('Invalid footer fragment');
      footerSlot.replaceWith(footer);
    })
    .catch(error => console.error('Unable to preview the shared footer', error));
}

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

