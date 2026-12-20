// หน้าที่ของไฟล์นี้ ตรวจการสรุปผล AI และการจัดข้อที่พบเข้าฟอร์ม
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { aiFindingsByForm, aiPassed, aiSummary, followCheck } from "../src/lib/aiFindings.js";

const review = {
  status: "done",
  result: {
    documents: [
      { file: "reg.pdf", label: "Registration", readable: true, issues: ["No signature"] },
      { file: "scan.pdf", label: "Audit report", readable: false, issues: ["ignored"] },
    ],
    forms: [{ form: 3, title: "Audit frequency", detail: "Not answered" }],
    missing: [{ label: "Logo" }],
  },
};
const docs = [{ name: "reg.pdf", form: 2 }];
const formOf = doc => doc.form;

describe("aiFindingsByForm", () => {
  test("puts document points and answer points in their forms", () => {
    const byForm = aiFindingsByForm(review, docs, formOf);
    assert.deepEqual(Object.keys(byForm), ["2", "3"]);
    assert.deepEqual(byForm[2], [{ key: "ai:reg.pdf:0", label: "Registration", reason: "No signature" }]);
    assert.equal(byForm[3][0].reason, "Not answered");
  });

  test("offers nothing before the check is finished", () => {
    assert.deepEqual(aiFindingsByForm({ ...review, status: "running" }, docs, formOf), {});
    assert.deepEqual(aiFindingsByForm(null, docs, formOf), {});
  });
});

describe("aiPassed", () => {
  const app = { submittedAt: Date.parse("2026-01-01"), data: { f2: { uploads: [{ name: "reg.pdf" }] } }, alerts: [] };
  const doc = { file: "reg.pdf", readable: true, verdict: "ok", issues: [] };
  const clean = { status: "done", finished_at: "2026-01-02", result: { documents: [doc] } };
  const withDoc = changes => ({ ...clean, result: { documents: [{ ...doc, ...changes }] } });

  test("accepts only a finished check with nothing to look at", () => {
    assert.equal(aiPassed(clean, app), true);
    assert.equal(aiPassed(null, app), false);
    assert.equal(aiPassed({ ...clean, status: "running" }, app), false);
    assert.equal(aiPassed(withDoc({ issues: ["No signature"] }), app), false);
    assert.equal(aiPassed(withDoc({ verdict: "attention" }), app), false);
    assert.equal(aiPassed(withDoc({ readable: false }), app), false);
    assert.equal(aiPassed(withDoc({ failed: true }), app), false);
    assert.equal(aiPassed({ ...clean, result: { documents: [doc], missing: [{ label: "Logo" }] } }, app), false);
  });

  test("needs every file of the application, as last submitted", () => {
    const more = { ...app, data: { f2: { uploads: [{ name: "reg.pdf" }, { name: "new.pdf" }] } } };
    assert.equal(aiPassed(clean, more), false);
    assert.equal(aiPassed(clean, { ...app, data: {} }), false);
    assert.equal(aiPassed(clean, { ...app, alerts: [{ kind: "corrected", time: Date.parse("2026-01-03") }] }), false);
  });
});

describe("aiSummary", () => {
  test("says in one line where the check is", () => {
    assert.equal(aiSummary(null).tone, "idle");
    assert.equal(aiSummary(null, true).tone, "busy");
    const started = { status: "running", result: { total: 5, documents: [{}] } };
    assert.equal(aiSummary(started).text, "Waiting to continue · 1 of 5");
    assert.equal(aiSummary({ ...started, lease_until: "2999-01-01" }).text, "Checking documents · 1 of 5");
    assert.equal(aiSummary(started, true).tone, "busy");
    assert.equal(aiSummary({ status: "running", paused_at: "2026-01-01" }).tone, "waiting");
    assert.equal(aiSummary({ status: "failed" }).tone, "failed");
    assert.equal(aiSummary(review).text, "4 point(s) to look at");
    assert.equal(aiSummary({ status: "done", result: {} }).tone, "done");
  });
});

describe("following a check to its report", () => {
  const running = { id: "r1", status: "running" };
  const done = { id: "r1", status: "done" };
  const reports = [{ id: "form", verification: { aiReviewId: "r1", aiFormNumber: 2 } }, { id: "overall", verification: { aiReviewId: "r1" } }];

  test("opens the overall draft once, when the watched check finishes", () => {
    const seen = followCheck(null, running, []);
    const finished = followCheck(seen.watch, done, reports);
    assert.equal(finished.open, "overall");
    assert.equal(followCheck(finished.watch, done, reports).open, null);
  });

  test("stays where it is for a check already finished, one of a queue, or one that failed", () => {
    assert.equal(followCheck(null, done, reports).open, null);
    assert.equal(followCheck(followCheck(null, running, [], true).watch, done, reports).open, null);
    assert.equal(followCheck(followCheck(null, running, []).watch, { id: "r1", status: "failed" }, reports).open, null);
  });
});
