// Presentation only. Keep the site's authenticated controls, badges and navigation listeners.
(()=>{
 const header=document.querySelector('.site-header')
 const nav=header?.querySelector('#site-navigation'),toggle=header?.querySelector('#nav-toggle')
 if(!nav||!toggle||header.hasAttribute('data-ocg-menu'))return
 const compact=matchMedia('(max-width:899px), (max-width:1200px) and (orientation:portrait)')
 const links=document.createElement('div')
 links.id='ocg-section-links'
 const account=()=>nav.querySelector('.account-dropdown')
 const theme=document.createElement('button')
 theme.id='ocg-theme'
 theme.type='button'
 theme.innerHTML='<svg class="ico i-sun" aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4.2 4.2l1.5 1.5m12.6 12.6 1.5 1.5m0-15.6-1.5 1.5m-12.6 12.6-1.5 1.5"/></svg><svg class="ico i-moon" aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="M20.8 14a9 9 0 0 1-10.7-10.8A9 9 0 1 0 20.8 14Z"/></svg>'
 nav.append(theme)
 function setTheme(light) {
   document.documentElement.dataset.theme=light?'light':'dark'
   theme.title=light?'Switch to dark mode':'Switch to light mode'
   theme.setAttribute('aria-label',theme.title)
 }
 let saved=false
 try{saved=localStorage.getItem('dragon:light-theme')==='true'}catch{}
 setTheme(saved)
 theme.addEventListener('click',()=>{
   setTheme(document.documentElement.dataset.theme!=='light')
   try{localStorage.setItem('dragon:light-theme',String(document.documentElement.dataset.theme==='light'))}catch{}
   close()
 })
 let known
 function sync(){
   const profile=account()
   const controls=nav.querySelector('#account-nav-actions')
   if(controls&&controls.previousElementSibling!==theme)nav.insertBefore(theme,controls)
   if(compact.matches){
     if(!links.isConnected)nav.prepend(links)
     for(const link of nav.querySelectorAll(':scope > a:has(.nav-wordmark)'))links.append(link)
     if(profile&&profile!==known)profile.open=false
     toggle.setAttribute('aria-controls',links.id)
   }else{
     if(links.isConnected){links.replaceWith(...Array.from(links.children))}
     toggle.setAttribute('aria-controls',nav.id)
   }
   // The badge links to the account's messages and alerts, now separate from the section list.
   const badge=header.querySelector('#mobile-alert-count')
   const badgeParent=compact.matches&&profile?profile.querySelector('summary'):toggle
   if(badge&&badgeParent&&badge.parentElement!==badgeParent)badgeParent.append(badge)
   known=profile
   header.setAttribute('data-ocg-menu',compact.matches?'compact':'wide')
 }
 function close(){
   if(nav.classList.contains('is-open'))toggle.click()
   const profile=account()
   if(profile?.open)profile.open=false
 }
 function layout(){
   close()
   sync()
   // The account module changes its native details state on device rotation.
   requestAnimationFrame(()=>{const profile=account();if(profile)profile.open=false})
 }
 nav.addEventListener('click',event=>{
   if(!compact.matches)return
   if(event.target.closest('.account-dropdown>summary')&&nav.classList.contains('is-open'))toggle.click()
   if(event.target.closest('a')&&account()?.open)account().open=false
 })
 document.addEventListener('click',event=>{
   if(compact.matches&&!event.target.closest('.account-dropdown')&&account()?.open)account().open=false
 })
 document.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&compact.matches&&account()?.open){
     event.stopImmediatePropagation()
     account().open=false
     account().querySelector('summary')?.focus()
   }
 },true)
 document.addEventListener('focusin',event=>{if(compact.matches&&!header.contains(event.target))close()})
 new MutationObserver(sync).observe(header,{childList:true,subtree:true})
 compact.addEventListener('change',layout)
 sync()
})()
