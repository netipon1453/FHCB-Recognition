// หน้าที่ของไฟล์นี้ ตรวจการข้ามภาพพื้นหลังเปล่าของไฟล์สแกน การนับหน้าที่อ่าน และคะแนนใบรับรองที่ไม่ใช่เอกสารตามชนิด
// Run with: npm test   (no network, no database, no model)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isBlankImage, pageCoverage, selectText } from "../supabase/functions/_shared/aiReading.js";
import { buildPartA, buildScore } from "../supabase/functions/_shared/reportCicot.js";

const picture = (inked, channels = 1) => {
  const width = 400, height = 500;
  const data = new Uint8Array(width * height * channels).fill(250);
  const pixels = Math.round(width * height * inked);
  for (let index = 0; index < pixels; index++) data.fill(20, Math.floor((index * width * height) / pixels) * channels, Math.floor((index * width * height) / pixels) * channels + channels);
  return { data, width, height, channels };
};

describe("isBlankImage", () => {
  test("a faint background is blank, a page with print is not", () => {
    assert.equal(isBlankImage(picture(0)), true);
    assert.equal(isBlankImage(picture(0.001)), true);
    assert.equal(isBlankImage(picture(0.01)), false);
    assert.equal(isBlankImage(picture(0.06, 3)), false);
  });

  test("a dark picture with writing in a light colour is not blank", () => {
    const dark = picture(0.05);
    dark.data.forEach((value, index) => (dark.data[index] = 255 - value));
    assert.equal(isBlankImage(dark), false);
  });
});

describe("pageCoverage", () => {
  test("counts the pages that are in the text sent to the model", () => {
    const pages = Array.from({ length: 30 }, (_, index) => ({ number: index + 1, text: `Clause ${index + 1}. `.repeat(60) }));
    const { text } = selectText(pages, "procedure", 3000);
    const coverage = pageCoverage(30, text);
    assert.equal(coverage.pages, 30);
    assert.ok(coverage.pagesRead > 0 && coverage.pagesRead < 30);
    assert.ok(coverage.pagesNotRead.length > 0);
  });

  test("writes the pages not read as ranges", () => {
    assert.deepEqual(pageCoverage(6, "Page 1:\nabc\n\nPage 5 (image transcription):\nPage 3 of 6"), { pages: 6, pagesRead: 2, pagesNotRead: "2-4, 6" });
  });
});

describe("certificate scores", () => {
  const field = "halalAuditors.a.educationCertificates";
  const app = { docs: [{ field, name: "degree.pdf" }], data: { f6: { halalAuditors: [{ uid: "a", fullName: "TEST Person" }] } } };
  const education = result => {
    const review = result && { status: "done", result: { documents: [{ field, file: "degree.pdf", readable: true, issues: [], ...result }] } };
    return buildScore(app, buildPartA(app, review), review).criteria[1].score;
  };

  test("another kind of document scores nothing, an unconfirmed one half", () => {
    assert.equal(education(null), 100);
    assert.equal(education({ kind: "yes" }), 100);
    assert.equal(education({ kind: "no" }), 0);
    assert.equal(education({ kind: "unclear" }), 50);
    assert.equal(education({ readable: false }), 50);
  });

  test("checks saved before the kind was kept are understood from their wording", () => {
    assert.equal(education({ issues: ['The document is "restaurant menu", not a educational certificate'] }), 0);
    assert.equal(education({ issues: ["Could not confirm that this is a educational certificate"] }), 50);
  });
});
