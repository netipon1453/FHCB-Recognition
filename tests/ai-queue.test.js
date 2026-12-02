// หน้าที่ของไฟล์นี้ ตรวจการวางแผนคิวตรวจ AI
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createStallWatch, minutesLeft, moveToFront, planQueue, savedFiles } from "../src/lib/aiQueue.js";

const app = (id, status, day) => ({ id, status, submittedAt: Date.parse(`2026-01-0${day}`), alerts: [], data: { f1: { uploads: [{ name: "a.pdf" }, { name: "b.pdf" }] } } });

describe("planQueue", () => {
  const apps = [app(1, "pending", 3), app(2, "review", 1), app(3, "approved", 1), app(4, "review", 2)];
  const rows = planQueue(apps, {
    1: { status: "running", result: { documents: [{}] } },
    4: { status: "done", finished_at: "2026-01-05" },
  });

  test("takes only applications waiting for review, longest waiting first", () => {
    assert.deepEqual(rows.map(row => row.app.id), [2, 4, 1]);
  });

  test("leaves out what is already checked unless it was sent again", () => {
    assert.deepEqual(rows.map(row => row.selected), [true, false, true]);
    assert.equal(rows[2].label, "Partly checked · 1 of 2 files");
    const [row] = planQueue([app(4, "review", 8)], { 4: { status: "done", finished_at: "2026-01-05" } });
    assert.equal(row.selected, true);
  });
});

describe("queue helpers", () => {
  test("moves one application to the front", () => {
    assert.deepEqual(moveToFront([{ id: 1 }, { id: 2 }, { id: 3 }], 3).map(item => item.id), [3, 1, 2]);
    assert.deepEqual(moveToFront([{ id: 1 }], 9).map(item => item.id), [1]);
  });

  test("notices a check that stops getting further", () => {
    const stalled = createStallWatch(1000);
    assert.equal(stalled(2, 0), false);
    assert.equal(stalled(2, 999), false);
    assert.equal(stalled(3, 1500), false);
    assert.equal(stalled(3, 2400), false);
    assert.equal(stalled(3, 2500), true);
    assert.equal(savedFiles({ result: { documents: [{}, {}], buffered: { 3: {} } } }), 3);
  });

  test("estimates only once some files are done", () => {
    assert.equal(minutesLeft(60000, 2, 10), null);
    assert.equal(minutesLeft(180000, 3, 9), 6);
    assert.equal(minutesLeft(180000, 9, 9), null);
  });
});
