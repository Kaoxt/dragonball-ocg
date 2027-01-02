// A zoomed or keyboard-sized view can be smaller than the layout viewport.
// Size against the visible area and follow its origin when the player pans.
export function watchPickerViewport(panel, {isOpen = () => panel.open, shortHeight = 280} = {}) {
  const viewport = window.visualViewport;
  function fit() {
    const root = document.documentElement;
    const zoom = panel.currentCSSZoom || 1;
    const width = Math.min(root.clientWidth, viewport?.width || innerWidth);
    const height = Math.min(root.clientHeight, viewport?.height || innerHeight);
    const left = Math.max(0, Math.min(viewport?.offsetLeft || 0, root.clientWidth - width));
    const top = Math.max(0, Math.min(viewport?.offsetTop || 0, root.clientHeight - height));
    panel.toggleAttribute('data-short-picker', height / zoom < shortHeight);
    panel.toggleAttribute('data-compact-picker', height / zoom < 185 || width / zoom < 175);
    panel.style.setProperty('--picker-width', width / zoom + 'px');
    panel.style.setProperty('--picker-height', height / zoom + 'px');
    panel.style.setProperty('--picker-x', width === root.clientWidth ? '50%' : (left + width / 2) / zoom + 'px');
    panel.style.setProperty('--picker-y', height === root.clientHeight ? '50%' : (top + height / 2) / zoom + 'px');
  }
  // WebKit may resize the window without a visualViewport event and can
  // defer animation frames during rotation. Refit immediately in either case.
  const refit = () => { if (isOpen()) fit(); };
  window.addEventListener('resize', refit);
  window.addEventListener('pageshow', refit);
  document.addEventListener('fullscreenchange', refit);
  viewport?.addEventListener('resize', refit);
  viewport?.addEventListener('scroll', refit);
  return fit;
}
