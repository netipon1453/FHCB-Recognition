// หน้าที่ของไฟล์นี้ เตรียมสิ่งที่ส่งให้โมเดลให้สั้นและเร็วขึ้น (ข้อความจาก PDF, ภาพหน้าสแกน) และจัดคิวตรวจหลายไฟล์พร้อมกัน
// ไม่ติดต่อฐานข้อมูลหรือโมเดล จึงทดสอบได้ตรง ๆ (tests/ai-reading.test.js)

const OMITTED = "[... some pages are not shown ...]";
const CUT = "[... the middle of this page is not shown ...]";

// How much text each kind of document needs. Asking for a title or a name does not need a whole manual: the model reads less and
// answers sooner. MAX_DOC_CHARS stays the ceiling. Kinds that are not listed (a list of people can be anywhere) get the ceiling.
export const TEXT_BUDGET = {
  generic: 3000,
  clientForm: 3500,
  personnel: 5000,
  proofBilling: 5000,
  certificateRegistration: 6000,
  statutoryDeclaration: 6000,
  registration: 7000,
  recognition: 7000,
  halalCertificate: 7000,
  sampleCertificate: 7000,
  procedure: 11000,
  auditReport: 12000,
};
export const budgetFor = (kind, ceiling) => Math.min(ceiling, TEXT_BUDGET[kind] ?? ceiling);

// For these only the kind of document and its title are asked, which the first pages show: leaving the rest out loses nothing.
const TITLE_ONLY = new Set(["generic", "clientForm"]);

// Pages worth keeping when not everything fits.
const KEYWORDS = {
  procedure: [/revision history|record of (revision|amendment)/i, /approved\s+by/i, /effective\s+date/i, /document\s+(no|number)|doc\.?\s*no/i, /registration\s+(no|number)|commercial register|\bvat\b/i, /responsib|\bshall\b/i, /halal|haram|shariah|syariah/i],
  auditReport: [/finding|non[- ]?conformit|observation|recommendation|corrective/i, /audit\s+date|date\s+of\s+(the\s+)?audit/i, /auditor|audit\s+team|lead\s+auditor/i, /conclusion/i],
  organisationDocument: [/appointment|list of|committee|director|chairman|president|member/i],
  registration: [/registration\s+(no|number)|company\s+(no|number)/i, /registered|incorporat/i, /valid|expir/i],
  halalCertificate: [/valid|expir|renewal/i, /certificate\s+(no|number)/i, /certif(y|ied)/i],
  recognition: [/valid|expir/i, /recogni|accredit/i],
  statutoryDeclaration: [/declar/i, /signed|signature/i, /notary|witness|commissioner/i],
};
KEYWORDS.sampleCertificate = KEYWORDS.halalCertificate;
KEYWORDS.certificateRegistration = KEYWORDS.registration;

export function headAndTail(text, limit) {
  if (text.length <= limit) return text;
  const room = Math.max(limit - CUT.length - 4, 0);
  const tail = Math.floor(room * 0.3);
  return `${text.slice(0, room - tail)}\n\n${CUT}\n\n${text.slice(text.length - tail)}`;
}

const tidy = (line) => line.replace(/[.·•_]{5,}/g, "...").replace(/-{5,}/g, "---").replace(/[ \t ]+/g, " ").trim();
const sameLine = (line) => line.toLowerCase().replace(/\bpage\s*\d+(\s*(of|\/)\s*\d+)?/g, "page #");

// A controlled document prints the same header and footer on every page. Each such line is sent once, on the first page that has it.
// Only lines found on at least three pages and on half of all pages count, so rows of a table are never taken for a header.
export function compactPages(pages) {
  const lines = pages.map((page) => String(page ?? "").split(/\r?\n/).map(tidy).filter(Boolean));
  const seenOn = new Map();
  lines.forEach((page) => new Set(page.map(sameLine)).forEach((key) => seenOn.set(key, (seenOn.get(key) ?? 0) + 1)));
  const needed = Math.max(3, Math.ceil(pages.length / 2));
  const sent = new Set();
  return lines.map((page) => page.filter((line) => {
    const key = sameLine(line);
    if (seenOn.get(key) < needed) return true;
    if (sent.has(key)) return false;
    sent.add(key);
    return true;
  }).join("\n"));
}

// pages: [{ number, text }] in order. Returns the text to send and whether something that matters was left out.
export function selectText(pages, kind, limit) {
  const blocks = pages.filter((page) => page.text.trim()).map((page) => `Page ${page.number}${page.label ? ` (${page.label})` : ""}:\n${page.text.trim()}`);
  const whole = blocks.join("\n\n");
  if (whole.length <= limit) return { text: whole, truncated: false };
  const truncated = !TITLE_ONLY.has(kind);
  if (blocks.length === 1) return { text: headAndTail(whole, limit), truncated };

  const last = blocks.length - 1;
  const score = (block) => (KEYWORDS[kind] ?? []).filter((pattern) => pattern.test(block)).length;
  const others = blocks.map((block, index) => ({ index, score: score(block) })).slice(1, last);
  // the first page (title, header), the last (approval, signature), then what talks about the fields asked for, then the rest in order
  const order = TITLE_ONLY.has(kind)
    ? blocks.map((_, index) => index)
    : [0, last, 1, ...others.sort((a, b) => b.score - a.score || a.index - b.index).map((item) => item.index)];

  const chosen = new Map();
  let room = limit - OMITTED.length * 2;
  for (const index of order) {
    if (chosen.has(index) || index > last) continue;
    const cap = index === 0 ? Math.floor(limit * 0.5) : index === last ? Math.floor(limit * 0.25) : Math.floor(limit * 0.35);
    const space = Math.min(cap, room);
    if (space < 400) {
      if (room < 400) break;
      continue;
    }
    const block = headAndTail(blocks[index], space);
    chosen.set(index, block);
    room -= block.length + 2;
  }
  const assemble = () => {
    const parts = [];
    let previous = -1;
    for (const index of [...chosen.keys()].sort((a, b) => a - b)) {
      if (index > previous + 1) parts.push(OMITTED);
      parts.push(chosen.get(index));
      previous = index;
    }
    if (previous < last) parts.push(OMITTED);
    return parts.join("\n\n");
  };
  let text = assemble();
  // many gaps need many markers: give up the least wanted pages until it fits
  while (text.length > limit && chosen.size > 1) {
    chosen.delete([...chosen.keys()].pop());
    text = assemble();
  }
  return { text, truncated };
}

// Reading a page from its picture is by far the slowest step. Which pages without text are tried, in which order, and how many.
export function scanPlan(blankPages, pageCount, textLength) {
  if (!blankPages.length) return { order: [], limit: 0 };
  // a document that already has its text: only a cover or a signature page can still add something
  if (textLength >= 3000) {
    const ends = blankPages.filter((page) => page <= 2 || page > pageCount - 2);
    return { order: ends, limit: Math.min(2, ends.length) };
  }
  const [first, ...rest] = blankPages;
  const end = rest.pop();
  return { order: end === undefined ? [first] : [first, end, ...rest], limit: 3 };
}

// Scans are often 2500 x 3500 pixels or more. The model needs far fewer to read print, and each extra pixel costs time.
// Takes pixels with 1, 3 or 4 channels and returns RGBA no longer than maxSide on either side (averaging the pixels that merge).
export function shrinkImage({ data, width, height, channels }, maxSide = 1600) {
  const factor = Math.max(1, Math.max(width, height) / maxSide);
  const outWidth = Math.max(1, Math.round(width / factor));
  const outHeight = Math.max(1, Math.round(height / factor));
  const out = new Uint8Array(outWidth * outHeight * 4);
  for (let y = 0; y < outHeight; y++) {
    const top = Math.floor((y * height) / outHeight);
    const bottom = Math.max(top + 1, Math.floor(((y + 1) * height) / outHeight));
    for (let x = 0; x < outWidth; x++) {
      const left = Math.floor((x * width) / outWidth);
      const right = Math.max(left + 1, Math.floor(((x + 1) * width) / outWidth));
      let red = 0, green = 0, blue = 0;
      for (let row = top; row < bottom; row++) {
        for (let column = left; column < right; column++) {
          const source = (row * width + column) * channels;
          // transparent pixels of a scan are paper, not ink
          const alpha = channels === 4 ? data[source + 3] / 255 : 1;
          red += data[source] * alpha + 255 * (1 - alpha);
          green += data[source + (channels === 1 ? 0 : 1)] * alpha + 255 * (1 - alpha);
          blue += data[source + (channels === 1 ? 0 : 2)] * alpha + 255 * (1 - alpha);
        }
      }
      const count = (bottom - top) * (right - left);
      const target = (y * outWidth + x) * 4;
      out[target] = Math.round(red / count);
      out[target + 1] = Math.round(green / count);
      out[target + 2] = Math.round(blue / count);
      out[target + 3] = 255;
    }
  }
  return { data: out, width: outWidth, height: outHeight };
}

// Some scanners store a page in layers: a nearly white background picture, with the print in separate one-colour masks that cannot be
// taken out here. Reading the background would only show an empty page, so such a picture is recognised and not sent to the model.
// Blank means: fewer than 2 pixels in 1000 differ clearly from the usual shade of the picture.
export function isBlankImage({ data, width, height, channels }) {
  const step = Math.max(1, Math.floor((width * height) / 150000));
  const shades = new Uint32Array(256);
  let count = 0;
  for (let pixel = 0; pixel < width * height; pixel += step) {
    const at = pixel * channels;
    const alpha = channels === 4 ? data[at + 3] / 255 : 1;
    const shade = channels === 1 ? data[at] : (data[at] * 3 + data[at + 1] * 6 + data[at + 2]) / 10;
    shades[Math.round(shade * alpha + 255 * (1 - alpha))]++;
    count++;
  }
  let usual = 0, seen = 0;
  while (usual < 255 && seen + shades[usual] < count / 2) seen += shades[usual++];
  const different = shades.reduce((sum, many, shade) => (Math.abs(shade - usual) > 60 ? sum + many : sum), 0);
  return different < count * 0.002;
}

const ranges = (numbers) => numbers.reduce((list, number) => {
  const last = list[list.length - 1];
  if (last && number === last[1] + 1) last[1] = number;
  else list.push([number, number]);
  return list;
}, []).map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(", ");

// How much of a PDF reached the model: a page counts as read when it is in the text that was sent (possibly only in part).
export function pageCoverage(pageCount, sentText) {
  const shown = new Set([...String(sentText ?? "").matchAll(/^Page (\d+)(?: \([^)\n]*\))?:$/gm)].map((match) => Number(match[1])));
  const missed = Array.from({ length: pageCount }, (_, index) => index + 1).filter((number) => !shown.has(number));
  return { pages: pageCount, pagesRead: pageCount - missed.length, pagesNotRead: ranges(missed) };
}

// Keeps `size` jobs running: as soon as one file is done the next one starts, so a long file does not hold the others back.
// canStart() is asked before every new job; a job that returns false ends the starting of new ones. An error is thrown after the
// jobs already running have finished.
export async function runPool(items, size, work, canStart = async () => true) {
  let next = 0;
  let open = true;
  let failure = null;
  async function worker() {
    while (open && next < items.length) {
      try {
        if (!(await canStart())) { open = false; break; }
        if (!open || next >= items.length) break;
        if ((await work(items[next++])) === false) open = false;
      } catch (error) {
        failure ??= error;
        open = false;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, size) }, worker));
  if (failure) throw failure;
}
