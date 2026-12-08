// Draws the printed Al-Burhan attendance register on a canvas and packs the pages into an A4 landscape PDF.
// The browser draws the text, so Urdu letters join correctly. Coordinates are in a 1900 x 1344 design space.
(function () {
  const PAGE_W = 2339, PAGE_H = 1654; // A4 landscape at 200 dpi
  const ROWS = 11, LESSONS = 15;
  const FONT = "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', 'Urdu Typesetting', 'Segoe UI', Tahoma, serif";

  const RIGHT = 1854, TOP = 150, HEAD = 112, ROW = 84;
  // columns from right to left
  const WIDTHS = [75, 294, 78, 73, ...Array(LESSONS).fill(70.8), 75.4, 75.4, 75.4];
  const EDGES = WIDTHS.reduce((edges, w) => [...edges, edges.at(-1) - w], [RIGHT]);
  const LEFT = EDGES.at(-1);
  const BOTTOM = TOP + HEAD + ROWS * ROW;
  const SUMMARY = 4 + LESSONS; // index of the first total column (leave)
  const center = (col) => (EDGES[col] + EDGES[col + 1]) / 2;

  function text(ctx, value, x, y, maxWidth, size, align = 'center') {
    ctx.textAlign = align;
    do ctx.font = `${size}px ${FONT}`;
    while (ctx.measureText(value).width > maxWidth && --size > 10);
    ctx.fillText(value, x, y, maxWidth);
  }

  function line(ctx, ...points) {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.stroke();
  }

  // present = tick, absent = cross, leave = circle
  function mark(ctx, code, x, y) {
    ctx.save();
    ctx.lineWidth = 5;
    ctx.lineCap = ctx.lineJoin = 'round';
    if (code === 'P') line(ctx, x - 17, y + 1, x - 5, y + 14, x + 19, y - 15);
    if (code === 'A') { line(ctx, x - 14, y - 14, x + 14, y + 14); line(ctx, x + 14, y - 14, x - 14, y + 14); }
    if (code === 'L') { ctx.beginPath(); ctx.arc(x, y, 15, 0, Math.PI * 2); ctx.stroke(); }
    ctx.restore();
  }

  function drawPage(ctx, { info, rows, first, highest, block, page, pages, logo }) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.setTransform(PAGE_W / 1900, 0, 0, PAGE_W / 1900, 0, 0);
    ctx.fillStyle = ctx.strokeStyle = '#000';
    ctx.direction = 'rtl';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(24, 20, 1852, 1296);

    if (logo) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(1796, 85, 55, 41, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(logo, 1738, 42, 115, 90);
      ctx.restore();
    }

    // heading fields: [label, value, right edge, space up to the next label]
    [['معلمہ کا نام:', info.teacher, 1720, 410],
      ['قبیلہ / علاقہ:', info.area, 1300, 355],
      ['شہر:', info.city, 935, 325],
      ['صوبہ:', info.province, 600, 245],
      ['حلقہ کوڈ:', info.code, 345, 305]].forEach(([label, value, x, space]) => {
      text(ctx, label, x, 92, 180, 30, 'right');
      const used = ctx.measureText(label).width + 14;
      if (value) text(ctx, value, x - used, 92, space - used, 28, 'right');
    });

    // grid
    line(ctx, LEFT, TOP, RIGHT, TOP);
    for (let r = 0; r <= ROWS; r++) line(ctx, LEFT, TOP + HEAD + r * ROW, RIGHT, TOP + HEAD + r * ROW);
    line(ctx, LEFT, TOP + 56, EDGES[SUMMARY], TOP + 56);
    EDGES.forEach((x, i) => line(ctx, x, i > SUMMARY && i < SUMMARY + 3 ? TOP + 56 : TOP, x, BOTTOM));

    const two = (col, a, b) => {
      if (a) text(ctx, a, center(col), TOP + 34, WIDTHS[col] - 8, 28);
      if (b) text(ctx, b, center(col), TOP + 82, WIDTHS[col] - 8, 28);
    };
    two(0, 'شمار', 'نمبر');
    text(ctx, 'نام', center(1), TOP + 34, 260, 30);
    two(2, 'تعارفی', 'نشست');
    two(3, 'ابتدائی', 'کلاس');
    const start = block * LESSONS;
    for (let i = 0; i < LESSONS; i++) {
      const number = start + i + 1;
      if (number <= Math.max(2, highest)) two(4 + i, 'سبق', String(number));
    }
    text(ctx, 'اب تک کی حاضری', (EDGES[SUMMARY] + LEFT) / 2, TOP + 28, EDGES[SUMMARY] - LEFT - 12, 28);
    ['رخصت', 'غیر حاضر', 'حاضر'].forEach((label, i) =>
      text(ctx, label, center(SUMMARY + i), TOP + 84, WIDTHS[SUMMARY + i] - 8, 26));

    for (let r = 0; r < ROWS; r++) {
      const y = TOP + HEAD + r * ROW + ROW / 2;
      text(ctx, String(first + r + 1), center(0), y, 60, 26);
      const student = rows[r];
      if (!student) continue;
      text(ctx, student.name, EDGES[1] - 16, y, WIDTHS[1] - 30, 34, 'right');
      for (let i = 0; i < LESSONS; i++) mark(ctx, student.marks[start + i + 1], center(4 + i), y);
      // totals run up to the last sabaq column of this page
      const total = { L: 0, A: 0, P: 0 };
      for (const [number, code] of Object.entries(student.marks)) if (Number(number) <= start + LESSONS) total[code]++;
      [total.L, total.A, total.P].forEach((n, i) => text(ctx, String(n), center(SUMMARY + i), y, 60, 32));
    }

    if (pages > 1) text(ctx, `${page} / ${pages}`, 950, 1260, 200, 22);
  }

  // students: [{ name, marks: { sabaqNumber: 'P'|'A'|'L' } }], highest: last sabaq with attendance
  function sheetPages({ info, students, highest, logo }) {
    const blocks = Math.max(1, Math.ceil(highest / LESSONS));
    const perBlock = Math.max(1, Math.ceil(students.length / ROWS));
    const list = [];
    for (let block = 0; block < blocks; block++) {
      for (let p = 0; p < perBlock; p++) {
        const first = p * ROWS;
        list.push({ info, logo, highest, block, first, rows: students.slice(first, first + ROWS) });
      }
    }
    return list.map((page, i) => ({ ...page, page: i + 1, pages: list.length }));
  }

  // Each page is one full-page JPEG.
  function pdf(images) {
    const enc = new TextEncoder();
    const parts = [], offsets = [];
    let length = 0;
    const push = (chunk) => {
      const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk;
      parts.push(bytes);
      length += bytes.length;
    };
    const object = (id, ...chunks) => {
      offsets[id] = length;
      push(`${id} 0 obj\n`);
      chunks.forEach(push);
      push('\nendobj\n');
    };
    push('%PDF-1.4\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
    images.forEach((image, i) => {
      const id = 3 + i * 3;
      const draw = 'q 842 0 0 595 0 0 cm /Im Do Q';
      object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents ${id + 1} 0 R /Resources << /XObject << /Im ${id + 2} 0 R >> >> >>`);
      object(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
      object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${PAGE_W} /Height ${PAGE_H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`, image, '\nendstream');
    });
    const xref = length, count = offsets.length;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return parts;
  }

  async function buildRegisterPdf(data) {
    const logo = new Image();
    logo.src = 'logo.png';
    const loaded = await logo.decode().then(() => logo, () => null);
    const canvas = Object.assign(document.createElement('canvas'), { width: PAGE_W, height: PAGE_H });
    const ctx = canvas.getContext('2d');
    const images = [];
    for (const page of sheetPages({ ...data, logo: loaded })) {
      drawPage(ctx, page);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
      images.push(new Uint8Array(await blob.arrayBuffer()));
    }
    return pdf(images);
  }

  window.buildRegisterPdf = buildRegisterPdf;
  window.drawRegisterPage = drawPage;
  window.registerPages = sheetPages;
})();
