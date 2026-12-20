// หน้าที่ของไฟล์นี้ ตรวจการนับไฟล์ที่เหลือและเวลาที่ประมาณของการตรวจ AI
// Run with: npm test   (no network, no database, no model)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { aiProgress, aiStage, timeLeftText } from "../src/lib/aiProgress.js";

const start = Date.parse("2026-12-04T07:00:00Z");
const review = (seconds, extra = {}) => ({
  started_at: "2026-12-04T07:00:00Z",
  result: { total: 10, documents: seconds.map(second => ({ at: start + second * 1000 })), ...extra },
});

describe("aiProgress", () => {
  test("counts what is left, including files that finished ahead of their turn", () => {
    const progress = aiProgress(review([20, 40], { buffered: { 3: { at: start + 60000 } } }));
    assert.deepEqual([progress.total, progress.checked, progress.remaining], [10, 3, 7]);
    assert.equal(progress.msLeft, 7 * 20000);
  });

  test("gives no time before there is enough to judge by", () => {
    assert.equal(aiProgress(review([20, 40])).msLeft, null);
    assert.equal(aiProgress(null, 49).remaining, 49);
  });

  test("leaves out a pause and results kept from an earlier check", () => {
    const paused = review([10, 20, 30, 1030, 1040]);
    paused.result.documents.push({ at: start - 5000, reused: true });
    const progress = aiProgress(paused);
    assert.equal(progress.remaining, 4);
    assert.equal(progress.msLeft, 4 * 10000);
  });

  test("has no time left to show once everything is checked", () => {
    assert.equal(aiProgress({ started_at: "2026-12-04T07:00:00Z", result: { total: 1, documents: [{ at: start + 1 }] } }).msLeft, null);
  });
});

describe("timeLeftText", () => {
  test("reads in words", () => {
    assert.equal(timeLeftText(null), "estimating time…");
    assert.equal(timeLeftText(30000), "less than 1 min left");
    assert.equal(timeLeftText(12 * 60000), "about 12 min left");
    assert.equal(timeLeftText(75 * 60000), "about 1 h 15 min left");
  });
});

describe("aiStage", () => {
  const counts = [1, 1, 4, 6, 6, 31];
  const at = (checked, extra = {}) => ({ status: "running", started_at: "2026-12-04T07:00:00Z", result: { total: 49, documents: Array.from({ length: checked }, () => ({})) }, ...extra });
  const now = start + 600000;

  test("names the form of the next file to be saved", () => {
    assert.equal(aiStage(at(0), counts, now).form, 1);
    assert.equal(aiStage(at(2), counts, now).form, 3);
    assert.equal(aiStage(at(21), counts, now).form, 6);
    // after the last file the forms are read one by one, then only the final summary is left
    assert.equal(aiStage(at(49), counts, now).form, 1);
    const read = at(49);
    read.result.formReads = Object.fromEntries([1, 2, 3, 4, 5, 6].map(no => [no, { form: no }]));
    assert.equal(aiStage(read, counts, now).form, null);
  });

  test("says whether anything is working on it", () => {
    assert.equal(aiStage(at(5, { lease_until: new Date(now + 60000).toISOString() }), counts, now).state, "checking");
    assert.equal(aiStage(at(5), counts, now).state, "waiting");
    assert.equal(aiStage(at(5, { paused_at: "2026-12-04T07:01:00Z" }), counts, now).state, "paused");
  });

  test("has nothing to say about a finished or missing check", () => {
    assert.equal(aiStage({ status: "done" }, counts, now), null);
    assert.equal(aiStage(null, counts, now), null);
  });
});
