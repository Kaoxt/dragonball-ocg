// All distances below are PDF points (72 per inch). Keep the same coordinates
// for the preview and the printed sheet. The optional gutter is 1.5 mm.
const mm = 72 / 25.4;
const width = 180, height = 252;
export const perSheet = 9;

export function sheetLayout(paper, spaced) {
  const [pageWidth, pageHeight] = paper === 'a4' ? [210 * mm, 297 * mm] : [612, 792];
  const gap = spaced ? 1.5 * mm : 0;
  const left = (pageWidth - width * 3) / 2 - gap;
  const top = (pageHeight - height * 3) / 2 - gap;
  return {pageWidth, pageHeight, left, top, gap, width, height};
}

function drawSheet(images, {pageWidth, pageHeight, left, top, gap}) {
  const xs = new Set(), ys = new Set();
  const commands = ['0.35 w 0.4 G'];
  for (const [i, id] of images.entries()) {
    const x = left + (i % 3) * (width + gap);
    const y = pageHeight - top - height - Math.floor(i / 3) * (height + gap);
    commands.push(`q ${width} 0 0 ${height} ${x.toFixed(3)} ${y.toFixed(3)} cm /C${id} Do Q`);
    xs.add(x.toFixed(3)).add((x + width).toFixed(3));
    ys.add(y.toFixed(3)).add((y + height).toFixed(3));
  }
  // Short trim marks in the margins only. No strokes over the artwork.
  for (const x of xs) {
    for (const y of [top - 8, pageHeight - top + 1]) {
      commands.push(`${x} ${y.toFixed(3)} m ${x} ${(y + 7).toFixed(3)} l S`);
    }
  }
  for (const y of ys) {
    for (const x of [left - 8, pageWidth - left + 1]) {
      commands.push(`${x.toFixed(3)} ${y} m ${(x + 7).toFixed(3)} ${y} l S`);
    }
  }
  return new Blob([commands.join('\n')]);
}

// Store one JPEG per card as an image XObject. Copies across all pages
// reference that object. Blob sizes give exact byte offsets even for binary data.
export function proxyPDF(images, copies, layout) {
  const parts = [new Blob(['%PDF-1.6\n%âãÏÓ\n'])];
  const offsets = [0];
  let size = parts[0].size;
  function addObject(id, properties, stream) {
    const body = stream
      ? [`/Length ${stream.size} >>\nstream\n`, stream, '\nendstream']
      : ['>>'];
    const object = new Blob([`${id} 0 obj\n<< ${properties} `, ...body, '\nendobj\n']);
    parts.push(object);
    offsets[id] = size;
    size += object.size;
  }

  addObject(1, '/Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >>');
  // Object 2 is the page tree. Write it last once all page IDs are known.
  for (const [i, jpeg] of images.entries()) {
    addObject(i + 3, '/Type /XObject /Subtype /Image /Width 750 /Height 1050 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode', jpeg);
  }
  const pages = [];
  for (let start = 0; start < copies.length; start += perSheet) {
    const page = copies.slice(start, start + perSheet);
    const id = offsets.length;
    const resources = Array.from(new Set(page), index => `/C${index} ${index + 3} 0 R`).join(' ');
    addObject(id, '', drawSheet(page, layout));
    addObject(id + 1, `/Type /Page /Parent 2 0 R /Resources << /XObject << ${resources} >> >> /Contents ${id} 0 R`);
    pages.push(`${id + 1} 0 R`);
  }
  const media = `[0 0 ${layout.pageWidth.toFixed(3)} ${layout.pageHeight.toFixed(3)}]`;
  addObject(2, `/Type /Pages /MediaBox ${media} /Count ${pages.length} /Kids [${pages.join(' ')}]`);

  parts.push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) parts.push(String(offset).padStart(10, '0') + ' 00000 n \n');
  parts.push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`);
  return new Blob(parts, {type:'application/pdf'});
}
