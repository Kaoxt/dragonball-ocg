// Static entries and fragment links remain available with scripting disabled.
const form = document.querySelector('#crd-form');
const query = form.querySelector('input');
const clear = form.querySelector('button');
const status = document.querySelector('#search-status');
const browse = document.querySelector('#browse-chapters');
const nav = document.querySelector('#chapter-links');
const up = document.querySelector('.crd-up');
const normalize = value => value.toLowerCase().normalize('NFKD').replace(/['’]/g,'')
  .replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const sections = [...document.querySelectorAll('[data-section]')].map(section => {
  const heading = normalize(section.querySelector('h2').textContent);
  let group = '';
  const entries = [];
  for (const node of section.children) {
    if (node.matches('.crd-group')) group = normalize(node.textContent);
    if (!node.matches('[data-entry]')) continue;
    const body = [...node.children].map(el => el.textContent).join(' ');
    entries.push({node, text: normalize(group + ' ' + body)});
  }
  const title = nav.querySelector('a[href="#' + section.id + '"]').textContent.split('·').pop();
  return {section, entries, heading, title:normalize(title)};
});
function filter() {
  const value = normalize(query.value);
  const words = value.split(' ').filter(Boolean);
  let matches = 0;
  for (const {section,entries,heading,title} of sections) {
    const whole = !value || heading === value || title === value;
    let any = false;
    for (const {node,text} of entries) {
      const match = whole || words.every(word => text.includes(word));
      node.hidden = !match;
      if (match) { matches++; any = true; }
    }
    section.hidden = !any;
    for (const label of section.querySelectorAll('.crd-alpha,.crd-initial,.crd-group')) {
      label.hidden = !whole;
    }
  }
  document.querySelector('#no-results').hidden = matches > 0;
  clear.hidden = !value;
  status.textContent = value ? matches + (matches === 1 ? ' result' : ' results') : '';
  updateLocation();
}
function apply(value, scroll = false) {
  query.value = value;
  const url = new URL(location.href);
  if (value.trim()) url.searchParams.set('q', value.trim());
  else url.searchParams.delete('q');
  url.hash = '';
  history.replaceState(null, '', url);
  filter();
  if (scroll) document.querySelector('#reader').scrollIntoView({behavior:'instant'});
}
function updateLocation() {
  const active = sections.filter(s => !s.section.hidden);
  const current = active.filter(s => s.section.getBoundingClientRect().top < 160).at(-1) || active[0];
  for (const link of nav.children) {
    if (link.hash === '#' + current?.section.id) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  up.hidden = window.scrollY < 500;
}
document.documentElement.classList.add('rules-enhanced');
form.hidden = false;
browse.onclick = () => browse.setAttribute('aria-expanded', String(browse.getAttribute('aria-expanded') !== 'true'));
form.onsubmit = event => { event.preventDefault(); apply(query.value, true); };
form.onreset = event => { event.preventDefault(); apply('', true); query.focus({preventScroll:true}); };
query.oninput = () => apply(query.value, window.scrollY > form.offsetHeight + 180);
document.querySelector('.manual').addEventListener('click', e => {
  const link = e.target.closest('a[href^="#"]');
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  browse.setAttribute('aria-expanded','false');
  if (query.value && link !== up) apply('');
});
window.addEventListener('scroll', updateLocation, {passive:true});
function restore() {
  query.value = new URL(location.href).searchParams.get('q') || '';
  filter();
  const anchor = location.hash && document.getElementById(location.hash.slice(1));
  if (anchor || query.value) (anchor || document.querySelector('#reader')).scrollIntoView({behavior:'instant'});
}
window.addEventListener('popstate', restore);
restore();

// Font swaps can move a deep fragment by several screens in this long document.
// Re-align only the initial link, after Firefox has restored its scroll position.
if (location.hash) {
  const target = document.getElementById(location.hash.slice(1));
  const href = location.href;
  window.addEventListener('pageshow', () => {
    document.fonts.ready.then(() => requestAnimationFrame(() => {
      if (target && href === location.href && !target.hidden) target.scrollIntoView({behavior:'instant'});
    }));
  }, {once:true});
}
