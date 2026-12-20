// หน้าที่ของไฟล์นี้ ตรวจว่าใบที่ใช้เส้นทาง Europe-wide ไม่ถูกนับเอกสารของฟอร์มที่ไม่ต้องกรอกว่าขาด และความถี่ที่เขียนต่างคำนับว่าตรงกัน
// Run with: npm test   (no network, no database, no model)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CICOT_ITEMS, buildPartA, buildRequests, skippedForms } from "../supabase/functions/_shared/reportCicot.js";
import { buildOverallAiDraft, findMissingDocuments } from "../supabase/functions/_shared/reportDrafts.js";
import { frequencyMonths } from "../supabase/functions/_shared/formReading.js";

const logo = { field: "application-logo", name: "logo.png" };
const europe = { ref: "FHCB-TEST", docs: [logo], data: { f1: { company_name: "TEST Iberia", europeWideRecognition: true }, f2: {}, f3: {}, f4: {}, f5: {}, f6: {} } };
const review = { id: "r1", status: "done", result: { documents: [{ file: "logo.png", label: "Organisation logo", readable: true, verdict: "ok", issues: [] }] } };
const usual = { ...europe, data: { ...europe.data, f1: { company_name: "TEST Iberia" } } };

describe("Europe-wide recognition route", () => {
  test("only the forms left empty on that route are skipped", () => {
    assert.deepEqual(skippedForms([{ europeWideRecognition: true }, {}, {}, {}, {}, {}]), [2, 3, 4, 5, 6]);
    assert.deepEqual(skippedForms([{ europeWideRecognition: true }, { registered_name: "x" }]), [3, 4, 5, 6]);
    assert.deepEqual(skippedForms([{ europeWideRecognition: true }, {}, {}, {}, {}, { president: [] }]), []);
    assert.deepEqual(skippedForms([{ europeWideRecognition: false }, {}]), []);
  });

  test("documents of the skipped forms are not missing", () => {
    assert.deepEqual(findMissingDocuments(europe), []);
    assert.deepEqual(findMissingDocuments({ ...europe, docs: [] }).map(slot => slot.field), ["application-logo"]);
    assert.ok(findMissingDocuments(usual).length > 5);
  });

  test("their items are left to the reviewer and nothing is requested", () => {
    const rows = buildPartA(europe, review);
    assert.equal(rows.length, CICOT_ITEMS.length);
    assert.ok(rows.every(row => row.status === ""));
    assert.deepEqual(buildRequests(europe, rows, []), []);
    assert.ok(buildPartA(usual, review).some(row => row.status === "Not met"));
  });

  test("an older check that calls those forms unanswered is not repeated in the report", () => {
    const old = { ...review, result: { ...review.result, forms: [2, 3, 4, 5, 6].map(form => ({ form, title: `Form ${form} has no saved answers`, detail: "" })) } };
    assert.deepEqual(buildOverallAiDraft(europe, old).draft.verification.inconsistencies, []);
    assert.equal(buildOverallAiDraft(usual, old).draft.verification.inconsistencies.length, 1);
  });

  test("the report says so and does not claim that every item has a file", () => {
    const { draft } = buildOverallAiDraft(europe, review);
    assert.match(draft.summary, /Europe-wide recognition route/);
    assert.match(draft.summary, /16 of the 20 required items were not asked for/);
    assert.doesNotMatch(draft.summary, /have a corresponding file|no file at all/);
    assert.match(draft.verification.reviewIntro, /not asked for/);
  });
});

describe("frequencyMonths", () => {
  test("the words of Form 3 and Form 4 for the same frequency agree", () => {
    assert.equal(frequencyMonths("Annually"), frequencyMonths("Yearly"));
    assert.equal(frequencyMonths("Quarterly"), frequencyMonths("Every 3 months"));
    assert.equal(frequencyMonths("Bi-Annually"), frequencyMonths("Every 6 months"));
    assert.equal(frequencyMonths("Monthly"), 1);
  });

  test("different frequencies stay different", () => {
    assert.notEqual(frequencyMonths("Annually"), frequencyMonths("Bi-Annually"));
    assert.notEqual(frequencyMonths("Monthly"), frequencyMonths("Every 3 months"));
    assert.equal(frequencyMonths("Validity period"), 0);
  });
});
