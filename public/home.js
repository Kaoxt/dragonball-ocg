// Keep previously shared room invitations working at the original root URL.
if(/^#[a-f0-9]{32}$/i.test(location.hash))location.replace('/arena/'+location.hash);

// The news router preserves and reattaches the original home section.
const reduced=matchMedia('(prefers-reduced-motion:reduce)')
document.querySelectorAll('#news-home .sagas [data-track]').forEach(carousel=>{
 const row=carousel.querySelector('.row')
 let goal=0
 const step=direction=>{
  const n=Number(getComputedStyle(row).getPropertyValue('--visible'))
  const stride=row.children[1].offsetLeft-row.children[0].offsetLeft
  const last=row.children.length-n
  const index=Math.round(row.scrollLeft/stride)
  const move=row.classList.contains('sagaRow') ? Math.max(1,n-1) : 1
  goal=direction<0?(index===0?last:Math.max(0,index-move)):(index>=last?0:Math.min(last,index+move))
  row.scrollTo({left:row.children[goal].offsetLeft-row.children[0].offsetLeft,behavior:reduced.matches?'instant':'smooth'})
 }
 carousel.querySelector('.next').addEventListener('click',()=>step(1))
 carousel.querySelector('.prev').addEventListener('click',()=>step(-1))
})
const tabs=[...document.querySelectorAll('#news-home .explore [role=tab]')]
function activate(tab){
 tabs.forEach(btn=>{
  const selected=btn===tab
  btn.setAttribute('aria-selected',String(selected))
  btn.tabIndex=selected?0:-1
  document.getElementById(btn.getAttribute('aria-controls')).hidden=!selected
 })
}
tabs.forEach((tab,i)=>{
 tab.addEventListener('click',()=>activate(tab))
 tab.addEventListener('keydown',e=>{
  const idx={ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[e.key]
  if(idx!==undefined){e.preventDefault();tabs[idx].focus();activate(tabs[idx])}
 })
})
