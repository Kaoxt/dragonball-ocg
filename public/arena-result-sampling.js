// Draw the original immediately. If the viewport magnifies it, let a worker
// handle the high-density display surface once, outside the animation loop.
export function samplePainting(img, workerURL = '/arena-result-sampler.js?v=20270101-result-hd', zoomable = false) {
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h || h > 800 || w*h > 450000 || !globalThis.Worker) return;
  let task, surface, observer, removed = false;
  function clean() {
    removed = true;
    observer?.disconnect();
    task?.terminate();
    surface?.remove();
  }
  function prepare() {
    if (removed || task || !img.isConnected) return;
    const rect = img.getBoundingClientRect();
    const scale = Math.min(rect.width/w, rect.height/h) * (devicePixelRatio || 1);
    if (!zoomable && scale <= 1) return;
    try {
      const view = document.createElement('canvas');
      view.width = w;
      view.height = h;
      const context = view.getContext('2d', {willReadFrequently:true});
      context.drawImage(img,0,0);
      const source = context.getImageData(0,0,w,h);
      task = new Worker(workerURL);
      task.onerror = clean;
      task.onmessage = ({data}) => {
        if (removed || !img.isConnected) return clean();
        view.width = data.width;
        view.height = data.height;
        context.putImageData(data,0,0);
        view.className = 'result-sampling';
        view.setAttribute('aria-hidden','true');
        surface = view;
        const mirror = () => {
          view.style.transform = img.style.transform;
          view.style.setProperty('--figure-tones', img.style.getPropertyValue('--figure-tones'));
        };
        mirror();
        observer?.disconnect();
        // Framing of selected legacy cutouts changes on rotation.
        if (img.style.transform) {
          observer = new MutationObserver(mirror);
          observer.observe(img, {attributes:true, attributeFilter:['style']});
        }
        img.after(view);
      };
      task.postMessage(source,[source.data.buffer]);
    } catch {
      // Keep normal browser scaling when workers or pixel access are unavailable.
      clean();
    }
  }
  if (!zoomable) {
    observer = new ResizeObserver(prepare);
    observer.observe(img);
  }
  prepare();
  return clean;
}
