// หน้าที่ของไฟล์นี้ ตรวจส่วนคำนวณของหน้ารายชื่อผู้ประเมิน
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { assessorsCsv, countViews, filterAssessors } from "../src/lib/assessorList.js";

const list = [
  { id: "1", name: "Dr. Jane Doe", role: "Lead assessor", active: true },
  { id: "2", name: "Ali Hassan", role: "", active: false },
  { id: "3", name: "Somchai", role: "Technical", active: true },
];

describe("assessor list", () => {
  test("counts each view", () => assert.deepEqual(countViews(list), { all: 3, active: 2, inactive: 1 }));

  test("filters by view and by words in name or role", () => {
    assert.deepEqual(filterAssessors(list, { view: "inactive" }).map(a => a.id), ["2"]);
    assert.deepEqual(filterAssessors(list, { query: "lead jane" }).map(a => a.id), ["1"]);
    assert.deepEqual(filterAssessors(list, { view: "active", query: "ali" }), []);
  });

  test("csv quotes cells", () => {
    const csv = assessorsCsv([{ name: 'A "B"', role: "x, y", active: true }]);
    assert.equal(csv, 'Name,Role,Active\n"A ""B""","x, y",yes');
  });
});
