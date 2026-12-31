/* Derived from MeowSaint/XJTU-PPT-Capture-Extension v3.2.4 · MIT
 * Copyright (c) 2026 MeowSaint and contributors. See licenses/MeowSaint-MIT.txt. */
'use strict';
async function writePDF(pages, {layout = 'single', timestamps = false, bookmarks = false, readImage, write}) {
  await writeExport(pdfParts(pages, {layout, timestamps, bookmarks}), readImage, write);
}

// Parts are byte chunks or requests for one image; the generator never caches JPEGs.
async function writeExport(parts, readImage, write) {
  try {
    for (let step = parts.next(); !step.done;) {
      if (step.value instanceof Uint8Array) {
        await write(step.value);
        step = parts.next();
      } else {
        step = parts.next(await readImage(step.value.page));
      }
    }
  } finally {
    parts.return();
  }
}

function pdfTime(sourceTime) {
  if (!Number.isFinite(sourceTime) || sourceTime < 0) return '';
  const seconds = BigInt(Math.floor(sourceTime));
  return [seconds / 3600n, seconds / 60n % 60n, seconds % 60n].map(n => String(n).padStart(2, '0')).join(':');
}

// PDF outline strings use UTF-16BE; replace historical titles truncated inside a surrogate pair.
function pdfUnicode(value) {
  let hex = 'FEFF';
  for (let char of String(value)) {
    const code = char.charCodeAt(0);
    if (char.length === 1 && code >= 0xd800 && code <= 0xdfff) char = '\ufffd';
    for (let i = 0; i < char.length; i++) hex += char.charCodeAt(i).toString(16).padStart(4, '0');
  }
  return `<${hex}>`;
}

function* pdfParts(pages, {layout, timestamps = false, bookmarks = false, course} = {}) {
  const enc = new TextEncoder(), offsets = [0], handout = layout === 'handout';
  const hasFont = handout || timestamps === true;
  let length = 0, next = hasFont ? 4 : 3;
  function* put(value) {
    const bytes = typeof value === 'string' ? enc.encode(value) : value;
    length += bytes.length;
    yield bytes;
  }
  function* obj(n, body) {
    offsets[n] = length;
    yield* put(`${n} 0 obj\n`); yield* put(body); yield* put('\nendobj\n');
  }
  const perSheet = handout ? 2 : 1;
  const sheets = [], groups = [];
  let slideNumber = 0;
  // Course lessons start on a new physical sheet, even after an odd handout row.
  for (const lesson of course ? course.lessons : [{pages}]) {
    const positions = [];
    for (let i = 0; i < lesson.pages.length; i += perSheet) {
      const slides = lesson.pages.slice(i, i + perSheet), n = next++;
      const sheet = {n, slides, images: slides.map(() => next++), content: next++, firstNumber: slideNumber + 1};
      sheets.push(sheet);
      for (const [row, page] of slides.entries()) {
        const time = pdfTime(page.sourceTime), top = handout ? row ? 364 : 758 : 960 * page.h / page.w + (timestamps === true && time ? 28 : 0);
        if (course) positions.push({title: `第 ${i + row + 1} 页${time ? ' · ' + time : ''}`, dest: `[${n} 0 R /XYZ 0 ${top} null]`});
        slideNumber++;
      }
    }
    if (course && positions.length) groups.push({title: lesson.title, children: positions, dest: positions[0].dest, count: positions.length});
  }
  const outline = (course || bookmarks === true) && sheets.length ? next++ : null;
  const items = outline && !course ? pages.map(() => next++) : [];
  const courseItem = outline && course ? {n: next++, title: course.title || '未命名课程', children: groups,
    dest: groups[0].dest, count: groups.length + slideNumber} : null;
  if (courseItem) for (const group of groups) {
    group.n = next++;
    for (const position of group.children) position.n = next++;
  }
  yield* put('%PDF-1.4\n');
  yield* obj(1, `<< /Type /Catalog /Pages 2 0 R${outline ? ` /Outlines ${outline} 0 R${course ? ' /PageMode /UseOutlines' : ''}` : ''} >>`);
  yield* obj(2, `<< /Type /Pages /Count ${sheets.length} /Kids [${sheets.map(sheet => `${sheet.n} 0 R`).join(' ')}] >>`);
  if (hasFont) yield* obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (const [i, sheet] of sheets.entries()) {
    const footer = !handout && timestamps === true && pdfTime(sheet.slides[0].sourceTime) ? 28 : 0;
    const w = handout ? 595 : 960, h = handout ? 842 : 960 * sheet.slides[0].h / sheet.slides[0].w + footer;
    const font = hasFont ? '/Font << /F1 3 0 R >> ' : '';
    yield* obj(sheet.n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << ${font}/XObject << ${sheet.images.map((n, row) => `/Im${row} ${n} 0 R`).join(' ')} >> >> /Contents ${sheet.content} 0 R >>`);
    let commands = '';
    for (const [row, p] of sheet.slides.entries()) {
      let bytes = yield {page: p};
      const n = sheet.images[row];
      offsets[n] = length;
      yield* put(`${n} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`);
      yield* put(bytes); bytes = null;
      yield* put('\nendstream\nendobj\n');
      if (handout) {
        const scale = Math.min(310 / p.w, 210 / p.h), w = p.w * scale, h = p.h * scale;
        const bottom = row === 0 ? 526 : 132, x = 40 + (310 - w) / 2, y = bottom + (210 - h) / 2;
        commands += `q ${w} 0 0 ${h} ${x} ${y} cm /Im${row} Do Q\n0.75 G 0.5 w\n`;
        for (let line = 0; line < 8; line++) {
          const y = bottom + 196 - line * 28;
          commands += `360 ${y} m 555 ${y} l S\n`;
        }
        const time = timestamps === true ? pdfTime(p.sourceTime) : '';
        commands += `BT /F1 10 Tf 40 ${bottom - 22} Td (${course ? sheet.firstNumber + row : i * 2 + row + 1}${time ? ' - ' + time : ''}) Tj ET\n`;
      } else {
        commands = `q ${w} 0 0 ${h - footer} 0 ${footer} cm /Im0 Do Q\n`;
        if (footer) commands += `BT /F1 10 Tf 24 10 Td (${pdfTime(p.sourceTime)}) Tj ET\n`;
      }
    }
    if (handout) commands += `BT /F1 10 Tf 280 24 Td (${i + 1} / ${sheets.length}) Tj ET\n`;
    yield* obj(sheet.content, `<< /Length ${enc.encode(commands).length} >>\nstream\n${commands}endstream`);
  }
  if (courseItem) {
    function* nodes(children, parent) {
      for (const [i, node] of children.entries()) {
        const links = `${i ? ` /Prev ${children[i - 1].n} 0 R` : ''}${i + 1 < children.length ? ` /Next ${children[i + 1].n} 0 R` : ''}`;
        const nested = node.children ? ` /First ${node.children[0].n} 0 R /Last ${node.children.at(-1).n} 0 R /Count ${node.count}` : '';
        yield* obj(node.n, `<< /Title ${pdfUnicode(node.title)} /Parent ${parent} 0 R${links}${nested} /Dest ${node.dest} >>`);
        if (node.children) yield* nodes(node.children, node.n);
      }
    }
    yield* obj(outline, `<< /Type /Outlines /First ${courseItem.n} 0 R /Last ${courseItem.n} 0 R /Count ${courseItem.count + 1} >>`);
    yield* nodes([courseItem], outline);
  } else if (outline) {
    yield* obj(outline, `<< /Type /Outlines /First ${items[0]} 0 R /Last ${items.at(-1)} 0 R /Count ${items.length} >>`);
    for (const [i, n] of items.entries()) {
      const p = pages[i], time = pdfTime(p.sourceTime), sheet = sheets[Math.floor(i / perSheet)];
      const top = handout ? (i % 2 === 0 ? 758 : 364) : 960 * p.h / p.w + (timestamps === true && time ? 28 : 0);
      yield* obj(n, `<< /Title (Page ${i + 1}${time ? ' - ' + time : ''}) /Parent ${outline} 0 R${i ? ` /Prev ${items[i - 1]} 0 R` : ''}${i + 1 < items.length ? ` /Next ${items[i + 1]} 0 R` : ''} /Dest [${sheet.n} 0 R /XYZ 0 ${top} null] >>`);
    }
  }
  const start = length;
  yield* put(`xref\n0 ${next}\n0000000000 65535 f \n`);
  for (let n = 1; n < next; n++) yield* put(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
  yield* put(`trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
}
