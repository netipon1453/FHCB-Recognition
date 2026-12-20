// หน้าที่ของไฟล์นี้ สร้างไฟล์ Excel (.xlsx) ที่จัดรูปแบบแล้วจากตารางข้อมูล และสั่งดาวน์โหลด
import { strToU8, zipSync } from "fflate";

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// Colours behind a status cell. The word stays in the cell, so the colour is never the only sign.
const TONES = { good: "DDF1E4", bad: "F8E1E4", waiting: "FBF0D9", fix: "FBE5D8", info: "DCEEF0", off: "ECEFED" };
const KINDS = ["text", "number", "money", "date"];
const NUMBER_FORMAT = { text: 0, number: 3, money: 4, date: 164 };

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

// Control characters other than tab and line breaks are not allowed in XML at all.
const FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;
const escape = value => String(value).replace(FORBIDDEN, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function columnName(index) {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

// The day in Thailand as Excel counts days. Empty when there is no date.
export function excelDay(timestamp) {
  const ms = typeof timestamp === "number" ? timestamp : Date.parse(timestamp);
  return Number.isFinite(ms) ? Math.floor((ms + 7 * 3600000) / 86400000) + 25569 : null;
}

// Style numbers: 0 default, 1 title, 2 subtitle, 3 heading; then plain and banded cells of every kind; then the status colours.
const styleOf = (kind, banded) => 4 + KINDS.indexOf(kind) * 2 + (banded ? 1 : 0);
const toneStyle = tone => 4 + KINDS.length * 2 + Object.keys(TONES).indexOf(tone);

function styles() {
  const solid = colour => `<fill><patternFill patternType="solid"><fgColor rgb="FF${colour}"/><bgColor indexed="64"/></patternFill></fill>`;
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', solid("1F5C45"), solid("F3F8F5"), ...Object.values(TONES).map(solid)];
  const side = name => `<${name} style="thin"><color rgb="FFD5E2DA"/></${name}>`;
  const font = (size, colour, extra = "") => `<font>${extra}<sz val="${size}"/><color rgb="FF${colour}"/><name val="Calibri"/><family val="2"/></font>`;
  const fonts = [font(11, "000000"), font(16, "153D30", "<b/>"), font(10, "52665B", "<i/>"), font(11, "FFFFFF", "<b/>"), font(10.5, "1D2B25")];
  const xf = ({ format = 0, fontId = 0, fillId = 0, border = 0, align = "" }) =>
    `<xf numFmtId="${format}" fontId="${fontId}" fillId="${fillId}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : "/>"}`;
  const body = (kind, fillId) =>
    xf({ format: NUMBER_FORMAT[kind], fontId: 4, fillId, border: 1, align: `vertical="center"${kind === "text" ? ' wrapText="1"' : kind === "date" ? ' horizontal="center"' : ""}` });
  const cells = [
    xf({}),
    xf({ fontId: 1, align: 'vertical="center"' }),
    xf({ fontId: 2, align: 'vertical="center"' }),
    xf({ fontId: 3, fillId: 2, border: 1, align: 'vertical="center" wrapText="1"' }),
    ...KINDS.flatMap(kind => [body(kind, 0), body(kind, 3)]),
    ...Object.keys(TONES).map((tone, index) => xf({ fontId: 4, fillId: 4 + index, border: 1, align: 'vertical="center" wrapText="1"' })),
  ];
  return `${XML_HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${side("left")}${side("right")}${side("top")}${side("bottom")}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${cells.length}">${cells.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}

// Text is written as a text cell, never as a formula, whatever it starts with.
const textCell = (ref, style, value) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;

function cell(ref, column, row, banded) {
  const value = column.value(row);
  const tone = column.tone?.(row);
  const style = tone ? toneStyle(tone) : styleOf(column.type ?? "text", banded);
  if (value === null || value === undefined || value === "") return `<c r="${ref}" s="${style}"/>`;
  if (column.type && column.type !== "text" && Number.isFinite(value)) return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  return textCell(ref, style, value);
}

const HEADING_ROW = 4;

function sheet({ title, subtitle, columns, rows }) {
  const last = columnName(columns.length - 1);
  const line = (number, cells, height) => `<row r="${number}"${height ? ` ht="${height}" customHeight="1"` : ""}>${cells}</row>`;
  const data = [
    line(1, textCell("A1", 1, title), 26),
    line(2, textCell("A2", 2, subtitle), 18),
    line(HEADING_ROW, columns.map((column, i) => textCell(`${columnName(i)}${HEADING_ROW}`, 3, column.header)).join(""), 24),
    ...rows.map((row, r) => {
      const number = HEADING_ROW + 1 + r;
      return line(number, columns.map((column, i) => cell(`${columnName(i)}${number}`, column, row, r % 2 === 1)).join(""));
    }),
  ];
  const end = HEADING_ROW + Math.max(rows.length, 1);
  const widths = columns.map((column, i) => `<col min="${i + 1}" max="${i + 1}" width="${column.width}" customWidth="1"/>`).join("");
  return `${XML_HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}${end}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${HEADING_ROW}" topLeftCell="A${HEADING_ROW + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${HEADING_ROW + 1}" sqref="A${HEADING_ROW + 1}"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${widths}</cols><sheetData>${data.join("")}</sheetData><autoFilter ref="A${HEADING_ROW}:${last}${end}"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}

// columns: [{ header, width, type: "text" | "number" | "money" | "date", value(row), tone?(row) }]
export function buildWorkbook({ sheetName, title, subtitle, columns, rows }) {
  const name = sheetName.replace(/[[\]:*?/\\]/g, " ").slice(0, 31);
  const quoted = `'${name.replace(/'/g, "''")}'`;
  const last = columnName(columns.length - 1);
  const end = HEADING_ROW + Math.max(rows.length, 1);
  const files = {
    "[Content_Types].xml": `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${XML_HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${escape(name)}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">${escape(quoted)}!$A$${HEADING_ROW}:$${last}$${end}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">${escape(quoted)}!$${HEADING_ROW}:$${HEADING_ROW}</definedName></definedNames></workbook>`,
    "xl/_rels/workbook.xml.rels": `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": styles(),
    "xl/worksheets/sheet1.xml": sheet({ title, subtitle, columns, rows }),
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, strToU8(text)])));
}

// halal_applications_2026-12-20.xlsx, dated in Thailand
export const datedName = (name, extension, now = new Date()) => `${name}_${now.toLocaleDateString("en-CA", { timeZone: "Asia/Bangkok" })}.${extension}`;

export function saveFile(parts, type, name) {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export const exportStamp = (now = new Date()) =>
  `Exported ${now.toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Bangkok" })}`;
