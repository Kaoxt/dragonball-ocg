// The deck router can start public reads before the account check finishes.
// Pages that assign card artwork must wait for the user's chosen view.
const entry = document.querySelector('link[rel="modulepreload"][data-card-page]');
if (!entry.hasAttribute('data-router')) await window.DragonSession?.ready;
try {
  await import(entry.href);
} catch (error) {
  const status = document.querySelector('.page-loader:not([hidden])');
  if (!status) throw error;
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = 'Try again';
  retry.onclick = () => location.reload();
  status.classList.remove('page-loader');
  status.removeAttribute('aria-label');
  status.replaceChildren('Unable to load this page. ', retry);
}
