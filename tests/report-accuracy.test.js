// หน้าที่ของไฟล์นี้ ตรวจว่าร่างรายงานไม่ตกหล่นข้อที่พบ นับจำนวนถูก และไม่ใส่ข้อสังเกตจากการอ่านฟอร์มที่ยังไม่ได้ยืนยัน
// Run with: npm test   (no network, no database, no model)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checkFormAnswer, fileSheet, formSheet } from "../supabase/functions/_shared/formReading.js";
import { askText, buildPartA, buildPartC, buildRequests, isReviewerNote } from "../supabase/functions/_shared/reportCicot.js";
import { aiFindingsByForm } from "../src/lib/aiFindings.js";
import { buildAiFormDrafts, buildExecutiveSummary, collectReportInputs } from "../supabase/functions/_shared/reportDrafts.js";

const docs = [
  { field: "officialHalalLogo", name: "logo.png" },
  { field: "officialCertificate", name: "cert.pdf" },
];
const result = (file, field, verdict, issues) => ({ file, field, label: field, readable: true, verdict, issues, evidence: "quoted words", formNumber: 5 });
const review = {
  id: "r1",
  status: "done",
  result: {
    documents: [
      result("logo.png", "officialHalalLogo", "attention", ["Could not confirm that this is a logo", "This is an image file"]),
      result("cert.pdf", "officialCertificate", "problem", ["Certificate number was not found", "Expiry date has passed"]),
    ],
    forms: [
      { form: 5, formTitle: "Form 5", title: "A rule found this", detail: "", source: "rule" },
      { form: 5, formTitle: "Form 5", title: "The model thinks this", detail: "", source: "read" },
    ],
    cross: [],
  },
};
const app = { id: "a1", forms: [true, true, true, true, true, true], data: { f1: {}, f5: { x: 1, uploads: docs } }, docs };

describe("requests to the applicant", () => {
  const text = buildRequests(app, buildPartA(app, review)).map(group => group.text).join("\n");

  test("hold every finding of an item with several files, the serious one first", () => {
    const row = text.split("\n").find(line => line.startsWith("Sample Halal certificate"));
    for (const finding of ["Certificate number was not found", "Expiry date has passed", "Could not confirm that this is a logo"]) assert.ok(row.includes(finding), finding);
    assert.ok(row.indexOf("Certificate number") < row.indexOf("Could not confirm"));
  });

  test("hold every finding in the report of one form, without the quoted evidence", () => {
    const draft = buildAiFormDrafts(app, review).drafts.find(item => item.verification.aiFormNumber === 5);
    const asked = draft.verification.requests.find(group => group.title === "Documents to correct or complete").text;
    assert.match(asked, /Certificate number was not found; Expiry date has passed\./);
    assert.doesNotMatch(asked, /quoted words/);
    assert.ok(draft.verification.review.every(row => !("ask" in row)));
  });

  test("askText joins findings once each", () => {
    assert.equal(askText(["One.\nTwo", "One"]), "One; Two.");
  });
});

describe("notes meant for the reviewer", () => {
  const pages = "Only 4 of 20 pages of this document were read (not read: page 4-19). Review the original manually.";
  const image = "Text was read from an image by AI and must be checked against the original image.";
  const only = {
    ...review,
    result: {
      documents: [
        result("logo.png", "officialHalalLogo", "attention", [image]),
        result("cert.pdf", "officialCertificate", "attention", [pages, "Expiry date has passed"]),
      ],
      forms: [],
      cross: [],
    },
  };
  const alone = { ...only, result: { ...only.result, documents: [result("cert.pdf", "officialCertificate", "attention", [pages])] } };

  test("are recognised", () => {
    assert.ok(isReviewerNote(pages) && isReviewerNote(image) && !isReviewerNote("Expiry date has passed"));
  });

  test("never reach what the applicant is asked to correct", () => {
    const partA = buildPartA(app, only);
    const drafts = buildAiFormDrafts(app, only).drafts;
    const asked = JSON.stringify([buildRequests(app, partA), buildPartC(app, only), drafts.map(draft => draft.verification.requests), collectReportInputs(app, only).fromAi, aiFindingsByForm(only, docs, () => 5)]);
    assert.match(asked, /Expiry date has passed/);
    assert.doesNotMatch(asked, /pages of this document|read from an image|manually/);
    assert.doesNotMatch(JSON.stringify([partA, drafts]), /manually/);
  });

  test("on their own leave the item to the reviewer instead of asking for a correction", () => {
    const row = buildPartA(app, alone).find(item => item.document.startsWith("Sample Halal certificate"));
    assert.equal(row.status, "");
    assert.match(row.finding, /^Only 4 of 20 pages/);
    const draft = buildAiFormDrafts(app, alone).drafts.find(item => item.verification.aiFormNumber === 5);
    assert.ok(!draft.verification.requests.some(group => group.title === "Documents to correct or complete"));
    assert.match(draft.verification.conclusion, /still to be confirmed by the reviewer/);
    assert.equal(collectReportInputs(app, alone).toConfirm, 1);
  });
});

describe("points from reading a whole form", () => {
  test("are left out of the report drafts", () => {
    const everything = JSON.stringify([buildPartC(app, review), buildAiFormDrafts(app, review).drafts]);
    assert.match(everything, /A rule found this/);
    assert.doesNotMatch(everything, /The model thinks this/);
  });

  const sheet = formSheet({ affiliations: "No", audit_date: "30 April 2026", next_audit: "5 May 2027" });
  const today = new Date("2026-12-04T00:00:00Z");
  const kept = point => checkFormAnswer(JSON.stringify({ summary: "", points: [{ file: "", file_quote: "", ...point }] }), sheet, fileSheet([]), today).points.length;

  test("a bare Yes or No is not a placeholder", () => {
    assert.equal(kept({ answer_label: "affiliations", answer_quote: "No", problem: "The answer is meaningless and a placeholder." }), 0);
  });

  test("a past date is not called a future one", () => {
    assert.equal(kept({ answer_label: "audit date", answer_quote: "30 April 2026", problem: "The audit date is in the future." }), 0);
    assert.equal(kept({ answer_label: "next audit", answer_quote: "5 May 2027", problem: "The audit date is in the future." }), 1);
  });
});

describe("executive summary counts", () => {
  test("items without an upload in the form are not counted as supplied", () => {
    const rows = [
      { document: "A", file: "a.pdf", status: "Complete", finding: "Supplied. Nothing to correct." },
      { document: "B", file: "", status: "", finding: "The application form has no upload for this document." },
      { document: "C", file: "", status: "Not met", finding: "No file was uploaded for this document." },
    ];
    const { summary } = buildExecutiveSummary(rows, [], {}, 0);
    assert.match(summary, /^1 of the 3 required items has a corresponding file in the folder; 1 has no file at all; 1 has no upload in the application form and is to be checked by hand\./);
  });
});
