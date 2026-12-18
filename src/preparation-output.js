function toBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob =>
    blob ? resolve(blob) : reject(new Error('This browser could not encode the preview.')), type, quality));
}

async function loadPreview(blob) {
  const image = new Image();
  const url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function makeTechnicalPreview(imageBlob, dimensions, measurements, style) {
  const image = await loadPreview(imageBlob);
  const canvas = document.createElement('canvas');
  const width = Math.max(580, image.width);
  const unit = Math.max(1, width / 660);
  const header = 62 * unit;
  const row = 28 * unit;
  const inset = 19 * unit;
  canvas.width = width;
  canvas.height = Math.ceil(header + image.height + (measurements.length ? inset + row * measurements.length : 0));
  const context = canvas.getContext('2d');
  context.fillStyle = '#f2f2f2';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#161616';
  context.font = `600 ${16 * unit}px system-ui, sans-serif`;
  context.fillText('QuickLook · Measurement preview', inset, 25 * unit);
  context.font = `${13 * unit}px system-ui, sans-serif`;
  context.fillText(dimensions, inset, 46 * unit, width - inset * 2);
  const left = (width - image.width) / 2;
  context.drawImage(image, left, header);

  for (const [index, measurement] of measurements.entries()) {
    const { points, label } = measurement;
    if (points.length && points.every(Boolean)) {
      const positions = points.map(([x, y]) => [left + x * image.width, header + y * image.height]);
      context.lineWidth = Math.max(1.5, 1.6 * unit);
      context.beginPath();
      positions.forEach(([x, y], position) => position ? context.lineTo(x, y) : context.moveTo(x, y));
      context.strokeStyle = '#131313';
      context.stroke();
      for (const [x, y] of positions) {
        context.beginPath();
        context.arc(x, y, 3 * unit, 0, Math.PI * 2);
        context.fillStyle = '#fafafa';
        context.fill();
        context.stroke();
      }
      const [x, y] = positions[Math.floor(positions.length / 2)];
      const tag = style === 'technical' ? `${index + 1} · ${label}` : String(index + 1);
      const tagWidth = context.measureText(tag).width + 12 * unit;
      const tagX = Math.min(width - tagWidth - 4, Math.max(4, x + 7 * unit));
      const tagY = Math.max(header + 5, y - 25 * unit);
      context.fillStyle = '#151515';
      context.beginPath();
      context.roundRect(tagX, tagY, tagWidth, 20 * unit, 4 * unit);
      context.fill();
      context.fillStyle = '#ffffff';
      context.fillText(tag, tagX + 6 * unit, tagY + 14 * unit);
    }
    context.fillStyle = '#202020';
    context.fillText(`${index + 1}.  ${label}`, inset, header + image.height + inset + row * index, width - inset * 2);
  }
  return toBlob(canvas, 'image/png');
}

const encode = value => new TextEncoder().encode(value);
const pdfText = value => String(value)
  .replaceAll('×', 'x').replaceAll('²', '^2').replaceAll('³', '^3')
  .replaceAll('°', ' deg').replace(/[–—−·]/g, '-').replaceAll('’', "'")
  .normalize('NFKD').replace(/\p{Mark}/gu, '').replace(/[^\x20-\x7e]/g, '?')
  .replace(/[\\()]/g, '\\$&');

function wrap(value, limit = 81) {
  const lines = [];
  let line = '';
  for (let word of value.split(/\s+/)) {
    if (line && line.length + word.length + 1 > limit) { lines.push(line); line = ''; }
    while (word.length > limit) {
      lines.push(word.slice(0, limit));
      word = word.slice(limit);
    }
    if (word) line = line ? `${line} ${word}` : word;
  }
  return [...lines, line];
}

export async function makeInspectionPdf(png, lines) {
  const image = await loadPreview(png);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#f0f0f0';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  const jpeg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.9)).arrayBuffer());
  const imageScale = Math.min(511 / image.width, 272 / image.height);
  const imageWidth = Math.round(image.width * imageScale);
  const imageHeight = Math.round(image.height * imageScale);
  const objects = [null, null, null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    { header: `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, data: jpeg }];

  const pages = [];
  let cursor = 0;
  do {
    const page = objects.length;
    const first = pages.length === 0;
    pages.push(page);
    let text = '0.1 0.1 0.1 rg\n';
    const draw = (value, x, y, font = 'F1', size = 10) => {
      text += `BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${pdfText(value)}) Tj ET\n`;
    };
    draw(first ? 'QuickLook inspection report' : 'QuickLook inspection report (continued)', 42, 798, 'F2', 17);
    let y = 772;
    if (first) {
      text += `q ${imageWidth} 0 0 ${imageHeight} ${Math.round((595 - imageWidth) / 2)} ${y - imageHeight} cm /Model Do Q\n`;
      y -= imageHeight + 20;
    }
    while (cursor < lines.length) {
      const paragraph = wrap(lines[cursor]);
      if (y < 42 + paragraph.length * 14 && y < 690) break;
      for (const line of paragraph) {
        if (line) draw(line, 42, y);
        y -= line ? 15 : 8;
      }
      cursor += 1;
    }
    draw(String(pages.length), 542, 28, 'F1', 9);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Model 5 0 R >> >> /Contents ${page + 1} 0 R >>`,
      { header: '', data: encode(text) });
  } while (cursor < lines.length);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map(page => `${page} 0 R`).join(' ')}] >>`;

  const chunks = [];
  const offsets = [0];
  let length = 0;
  function append(value) {
    const bytes = typeof value === 'string' ? encode(value) : value;
    chunks.push(bytes);
    length += bytes.length;
  }
  append('%PDF-1.4\n%QuickLook\n');
  for (let id = 1; id < objects.length; id += 1) {
    offsets.push(length);
    const object = objects[id];
    append(`${id} 0 obj\n`);
    if (typeof object === 'string') append(object);
    else {
      append(`<< ${object.header} /Length ${object.data.length} >>\nstream\n`);
      append(object.data);
      append('\nendstream');
    }
    append('\nendobj\n');
  }
  append(`xref\n0 ${objects.length}\n0000000000 65535 f \n${offsets.slice(1).map(offset =>
    `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}
