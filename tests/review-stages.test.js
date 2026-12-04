// หน้าที่ของไฟล์นี้ ตรวจแถบขั้นตอนและกฎการล็อกปุ่มตัดสินในหน้าตรวจใบสมัคร
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { decisionOptions, freeRounds, returnedForms, reviewStages, roundsUsedBy } from "../src/lib/reviewStages.js";

describe("returnedForms", () => {
  const formOfField = field => ({ "registration-certificate": "form2", "application-logo": "form1" })[field] ?? null;

  test("a ticked form and the form of a ticked document are both sent back", () => {
    const result = returnedForms(
      { forms: [{ form: "form1", text: "website" }], docs: [{ field: "registration-certificate", label: "Registration", text: "missing" }] },
      formOfField,
    );
    assert.deepEqual(Object.keys(result), ["1", "2"]);
    assert.equal(result[1][0].reason, "website");
    assert.deepEqual(result[2][0], { key: "returned:registration-certificate", label: "Registration", reason: "missing" });
  });

  test("a full revision sends back all six forms", () => {
    assert.deepEqual(Object.keys(returnedForms({ full: true }, formOfField)), ["1", "2", "3", "4", "5", "6"]);
  });

  test("a document of no known form marks nothing", () => {
    assert.deepEqual(returnedForms({ docs: [{ field: "unknown", label: "x", text: "y" }] }, formOfField), {});
  });
});

const states = app => reviewStages(app).map(step => step.state);
const open = result => result.filter(item => !item.locked).map(item => item.to);

describe("reviewStages", () => {
  test("marks where the application is", () => {
    assert.deepEqual(states({ status: "pending" }), ["done", "current", "todo", "todo"]);
    assert.deepEqual(states({ status: "correction" }), ["done", "wait", "todo", "todo"]);
    assert.deepEqual(states({ status: "onsite" }), ["done", "done", "current", "todo"]);
    assert.deepEqual(states({ status: "onsite_failed" }), ["done", "done", "wait", "todo"]);
  });

  test("an approval without a visit shows on-site as skipped", () => {
    assert.deepEqual(states({ status: "approved", certificates: [{ kind: "full" }] }), ["done", "done", "skipped", "done"]);
    assert.deepEqual(states({ status: "approved", certificates: [{ kind: "full" }, { kind: "provisional" }] }), ["done", "done", "done", "done"]);
  });

  test("a rejection is shown on the step where it happened", () => {
    assert.deepEqual(states({ status: "rejected" }), ["done", "failed", "todo", "todo"]);
    assert.deepEqual(states({ status: "rejected", certificates: [{ kind: "provisional" }] }), ["done", "done", "failed", "todo"]);
  });
});

describe("decisionOptions", () => {
  const base = { reviewsState: "ready", unchecked: [], aiFound: false };

  test("nothing can be decided before the six forms are checked", () => {
    const result = decisionOptions("review", { ...base, unchecked: [3, 4] });
    assert.equal(result.length, 4);
    assert.deepEqual(open(result), []);
    assert.match(result[0].locked, /2 left/);
    assert.deepEqual(open(decisionOptions("pending", { ...base, reviewsState: "loading" })), []);
  });

  test("points found by the AI check can be returned at once, and only that", () => {
    const result = decisionOptions("review", { ...base, unchecked: [1], aiFound: true });
    assert.deepEqual(open(result), ["correction"]);
    assert.deepEqual(result.find(item => item.to === "correction").options, { skipFormCheck: true });
  });

  test("everything opens when the forms are checked, without skipping the form check", () => {
    const result = decisionOptions("review", { ...base, aiFound: true });
    assert.deepEqual(open(result), ["approved", "onsite", "correction", "rejected"]);
    assert.ok(result.every(item => !item.options));
  });

  test("an AI check that passed stands in for the forms, but not over a form flagged by hand", () => {
    assert.deepEqual(open(decisionOptions("review", { ...base, unchecked: [1, 2], aiPassed: true })), ["approved", "onsite", "correction", "rejected"]);
    assert.deepEqual(open(decisionOptions("review", { ...base, unchecked: [2], flagged: [1], aiPassed: true })), ["correction", "rejected"]);
    assert.deepEqual(open(decisionOptions("review", { ...base, reviewsState: "loading", aiPassed: true })), []);
  });

  test("a form that needs a fix stops a pass, not a return or a rejection", () => {
    const result = decisionOptions("review", { ...base, flagged: [1] });
    assert.deepEqual(open(result), ["correction", "rejected"]);
    assert.match(result[0].locked, /1 form needs a fix/);
  });

  test("with the three on-site rounds used, the application cannot be sent to on-site again", () => {
    const roundsUsed = [3, 2, 1];
    assert.deepEqual(open(decisionOptions("onsite_failed", { ...base, roundsUsed })), ["rejected"]);
    assert.deepEqual(open(decisionOptions("review", { ...base, roundsUsed })), ["approved", "correction", "rejected"]);
    assert.match(decisionOptions("onsite_failed", { ...base, roundsUsed })[0].locked, /3 on-site/);
    assert.deepEqual(open(decisionOptions("onsite", { ...base, roundsUsed })), ["approved", "onsite_failed", "rejected"]);
    assert.deepEqual(open(decisionOptions("onsite_failed", { ...base, roundsUsed: [1, 2] })), ["onsite", "rejected"]);
  });

  test("a cancelled round can be used again", () => {
    const appointments = [{ round: 1, status: "completed" }, { round: 2, status: "cancelled" }, { round: 3, status: "confirmed" }];
    assert.deepEqual(freeRounds(roundsUsedBy(appointments)), [2]);
    assert.deepEqual(freeRounds([1, 2, 3, 4]), []);
  });

  test("every later status keeps its own decisions", () => {
    assert.deepEqual(open(decisionOptions("correction", base)), ["review", "rejected"]);
    assert.deepEqual(open(decisionOptions("onsite", base)), ["approved", "onsite_failed", "rejected"]);
    assert.deepEqual(open(decisionOptions("onsite_failed", base)), ["onsite", "rejected"]);
    assert.deepEqual(open(decisionOptions("rejected", base)), ["pending"]);
    assert.deepEqual(open(decisionOptions("approved", base)), ["review"]);
  });
});
