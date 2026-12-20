// หน้าที่ของไฟล์นี้ ตรวจการอ่านคำตอบทั้งฟอร์มคู่กับไฟล์ การคัดข้อที่อ้างอิงได้จริง การใส่ข้อความในรายงาน และแจ้งเตือนเมื่อตรวจจบ
// Run with: npm test   (no network, no database, no model)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { EXCERPT_CHARS, buildFormMessages, checkFormAnswer, excerptOf, fileSheet, formReadFindings, formSheet } from "../supabase/functions/_shared/formReading.js";
import { applyNarrative } from "../supabase/functions/_shared/reportDrafts.js";
import { aiProgress, aiStage } from "../src/lib/aiProgress.js";
import { aiFindingsByForm } from "../src/lib/aiFindings.js";

const form = {
  registered_name: "Alpha Halal Trust",
  registration_number: "A-100238",
  date_of_registration: "",
  affiliations: null,
  uploads: [{ name: "reg.pdf", path: "x/y" }],
  president: [{ uid: "abc", fullName: "TEST Person", educationCertificates: ["a.pdf", "b.pdf"] }],
  drawn: "data:image/png;base64,AAAA",
};
const documents = [
  { file: "reg.pdf", label: "Business registration certificate", readable: true, issues: [], facts: { registration_number: "A-999999" }, excerpt: "Certificate of incorporation. Company number A-999999." },
  { file: "reg.pdf", label: "Certificate registration", readable: true, issues: [] },
];

describe("formSheet", () => {
  const sheet = formSheet(form);
  const text = sheet.map(line => `${line.label}: ${line.value}`).join("\n");

  test("holds every written answer, empty ones included, also those inside lists", () => {
    assert.match(text, /registered name: Alpha Halal Trust/);
    assert.match(text, /date of registration: \(empty\)/);
    assert.match(text, /president 1 > fullName: TEST Person/);
    assert.match(text, /president 1 > educationCertificates: a\.pdf; b\.pdf/);
  });

  test("leaves out upload records, internal ids and drawn pictures", () => {
    assert.doesNotMatch(text, /x\/y|abc|base64/);
  });
});

describe("fileSheet", () => {
  test("describes a file used twice once, with both places and what was read", () => {
    const files = fileSheet(documents);
    assert.equal(files.length, 1);
    assert.match(files[0].text, /Business registration certificate; Certificate registration/);
    assert.match(files[0].text, /registration number = A-999999/);
    assert.match(files[0].text, /Certificate of incorporation/);
  });

  test("stays short with many files", () => {
    const many = Array.from({ length: 31 }, (_, n) => ({ file: `f${n}.pdf`, label: "L", readable: true, excerpt: "x".repeat(900) }));
    assert.ok(fileSheet(many).reduce((sum, item) => sum + item.text.length, 0) <= 10500);
  });

  test("an excerpt is short and without page marks", () => {
    const excerpt = excerptOf(`Page 1:\n${"word ".repeat(600)}`);
    assert.ok(excerpt.length <= EXCERPT_CHARS + 1);
    assert.ok(excerpt.startsWith("word"));
  });

  test("both go to the model as data", () => {
    const user = buildFormMessages("Form 2 - Registration", formSheet(form), fileSheet(documents))[1].content;
    assert.ok(user.includes("<answers>") && user.includes("A-100238") && user.includes("A-999999"));
  });
});

describe("checkFormAnswer", () => {
  const sheet = formSheet(form);
  const files = fileSheet(documents);
  const good = { answer_label: "registration number", answer_quote: "A-100238", file: "reg.pdf", file_quote: "Company number A-999999", problem: "The registration number differs from the one on the certificate." };
  const reply = points => JSON.stringify({ summary: "Registration answers.", points });

  test("keeps a point whose quotes are really there", () => {
    const { points } = checkFormAnswer(reply([good]), sheet, files);
    assert.equal(points.length, 1);
    assert.equal(points[0].file, "reg.pdf");
  });

  test("drops invented quotes, unknown files and decisions", () => {
    const answer = checkFormAnswer(reply([
      { ...good, answer_quote: "B-1" },
      { ...good, file: "other.pdf" },
      { ...good, file_quote: "not in the file" },
      { ...good, problem: "The application should be rejected because of this." },
    ]), sheet, files);
    assert.deepEqual([answer.points.length, answer.dropped], [0, 4]);
  });

  test("drops a point that only repeats what was found when the file was read", () => {
    const flagged = fileSheet([{ ...documents[0], issues: ["The name was not found in the document"] }]);
    const answer = checkFormAnswer(reply([{ ...good, file_quote: "The name was not found in the document" }]), sheet, flagged);
    assert.equal(answer.points.length, 0);
  });

  test("an answer that is not JSON is not understood", () => {
    assert.equal(checkFormAnswer("sorry", sheet, files), null);
  });

  test("points reach the lists of findings of their form", () => {
    const { points } = checkFormAnswer(reply([good]), sheet, files);
    const forms = formReadFindings([{ form: 2, points }], { 2: "Form 2 - Registration" });
    const byForm = aiFindingsByForm({ status: "done", result: { forms, documents: [] } }, [], () => 0);
    assert.match(byForm[2][0].reason, /A-100238.*reg\.pdf/);
  });
});

describe("report wording", () => {
  const written = { executive_summary: "The submission was reviewed.", conclusion: "Please correct the documents.", key_points: ["One file is wrong."] };

  test("goes into the draft", () => {
    const draft = { summary: "standard", verification: { review: [] } };
    assert.equal(applyNarrative(draft, written), true);
    assert.equal(draft.verification.conclusion, "Please correct the documents.");
    assert.equal(draft.verification.narrative, "written");
    // the summary carries counts, so it stays as built from the tables
    assert.equal(draft.summary, "standard");
  });

  test("is refused when it says how the review was done", () => {
    const draft = { summary: "standard", verification: {} };
    assert.equal(applyNarrative(draft, { ...written, conclusion: "These points were found by AI." }), false);
    assert.equal(draft.summary, "standard");
  });
});

describe("progress while the forms are read", () => {
  const review = { status: "running", started_at: "2026-12-04T07:00:00Z", result: { total: 2, documents: [{}, {}], formReads: { 1: { form: 1 } } } };

  test("counts the forms read and names the next one", () => {
    assert.deepEqual([aiProgress(review).formsRead, aiProgress(review).readingForms], [1, true]);
    assert.equal(aiStage(review, [1, 1, 0, 0, 0, 0]).form, 2);
  });
});

describe("an answer that cannot be understood", () => {
  // the function runs on Deno, so it is taken out of the source and run here with a stand-in for the model
  const source = readFileSync(new URL("../supabase/functions/ai-review/index.ts", import.meta.url), "utf8");
  const body = source.match(/async function readForm\([\s\S]*?\r?\n}\r?\n/)[0];
  const good = JSON.stringify({ summary: "Read.", points: [] });

  async function read(replies, { times = [60000, 60000], secondTry = false } = {}) {
    const asked = [];
    const chat = async (settings, options) => {
      asked.push(options.maxTokens);
      return replies[asked.length - 1];
    };
    const deps = { formSheet, fileSheet, buildFormMessages, checkFormAnswer, chat, FORM_TITLES: {}, FORM_READ_SCHEMA: {}, ANSWER_TOKENS: { form: 100 }, OllamaConnectionError: class extends Error {}, console: { log() {} } };
    const readForm = new Function(...Object.keys(deps), `${body}; return readForm;`)(...Object.values(deps));
    let call = 0;
    const result = await readForm({ timeoutMs: 60000 }, { form2: form }, 2, documents, () => times[call++], secondTry);
    return { result, asked };
  }

  test("is asked for once more, with room for a longer one", async () => {
    const { result, asked } = await read(["{ cut off", good]);
    assert.deepEqual([result.summary, result.failed, asked], ["Read.", undefined, [100, 200]]);
  });

  test("is given up after the second try", async () => {
    const { result, asked } = await read(["no", "no", good]);
    assert.deepEqual([result.failed, asked.length], [true, 2]);
  });

  test("leaves the second try to the next round when little time is left, and that one is the last", async () => {
    const first = await read(["no"], { times: [60000, 5000] });
    assert.deepEqual([first.result, first.asked.length], [{ retry: true }, 1]);
    const next = await read(["no", good], { secondTry: true });
    assert.deepEqual([next.result.failed, next.asked], [true, [200]]);
  });
});
