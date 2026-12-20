// หน้าที่ของไฟล์นี้ ทดสอบการสร้างไฟล์ Excel ที่ส่งออกจากหน้าแอดมิน
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { ASSESSOR_COLUMNS } from "../src/lib/assessorList.js";
import { buildWorkbook, columnName, datedName, excelDay } from "../src/lib/xlsx.js";

const open = bytes => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([path, data]) => [path, strFromU8(data)]));

describe("excel export", () => {
  it("names columns and days the way Excel does", () => {
    assert.deepEqual([columnName(0), columnName(25), columnName(26)], ["A", "Z", "AA"]);
    assert.equal(excelDay(Date.parse("2026-12-03T20:00:00Z")), 46360); // 4 December in Thailand
    assert.equal(excelDay(null), null);
    assert.equal(excelDay(undefined), null);
  });

  it("dates file names in Thailand", () => {
    assert.equal(datedName("assessors", "xlsx", new Date("2026-12-03T20:00:00Z")), "assessors_2026-12-04.xlsx");
  });

  it("writes every text as text, so nothing runs as a formula, and keeps XML valid", () => {
    const files = open(buildWorkbook({ sheetName: "A/B", title: "T", subtitle: "S", columns: ASSESSOR_COLUMNS, rows: [{ name: '=1+1 <x> & "y"\u0001', role: "", active: true }] }));
    const sheet = files["xl/worksheets/sheet1.xml"];
    assert.ok(sheet.includes('t="inlineStr"><is><t xml:space="preserve">=1+1 &lt;x&gt; &amp; &quot;y&quot;</t>'));
    assert.ok(!sheet.includes("<f>"));
    assert.ok(files["xl/workbook.xml"].includes('name="A B"'));
    assert.match(sheet, /state="frozen"/);
    assert.match(sheet, /<autoFilter ref="A4:C5"\/>/);
  });
});
