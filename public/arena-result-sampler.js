// Display interpolation only. The native source and its download link stay intact.
// At 2x, the two pixel centers on either side of a texel are at ±1/4.
// These are the four taps of Keys' sharp cubic at that offset (a = -1).
// Keep interpolation inside the adjacent color range to avoid bright halos.
function expand(source, target, count, rows, step, line, stride) {
  for (let y = 0; y < rows; y++) {
    let i = y * line, o = y * stride;
    for (let x = 0; x < count; x++, i += step, o += 2 * step) {
      const left = x > 0 ? i - step : i;
      const right = x + 1 < count ? i + step : i;
      const prev = x > 1 ? left - step : left;
      const next = x + 2 < count ? right + step : right;
      for (let k = 0; k < 4; k++) {
        const a = source[left+k], b = source[i+k], c = source[right+k];
        const u = (57*b + 19*a - 9*c - 3*source[prev+k]) / 64;
        const v = (57*b + 19*c - 9*a - 3*source[next+k]) / 64;
        target[o+k] = Math.min(Math.max(a,b), Math.max(Math.min(a,b),u));
        target[o+step+k] = Math.min(Math.max(b,c), Math.max(Math.min(b,c),v));
      }
    }
  }
}

self.onmessage = ({data:{width:w, height:h, data}}) => {
  // Interpolate premultiplied samples so transparent sprites keep clean edges.
  for (let i = 0; i < data.length; i += 4) {
    if (data[i+3] === 255) continue;
    const alpha = data[i+3] / 255;
    for (let k = 0; k < 3; k++) data[i+k] *= alpha;
  }
  const lines = new Uint8ClampedArray(w*h*8);
  const view = new ImageData(w*2,h*2);
  expand(data,lines,w,h,4,w*4,w*8);
  expand(lines,view.data,h,2*w,w*8,4,4);
  const rgba = view.data;
  for (let i = 0; i < rgba.length; i += 4) {
    if (!rgba[i+3] || rgba[i+3] === 255) continue;
    const scale = 255 / rgba[i+3];
    for (let k = 0; k < 3; k++) rgba[i+k] *= scale;
  }
  self.postMessage(view, [rgba.buffer]);
  self.close();
};
