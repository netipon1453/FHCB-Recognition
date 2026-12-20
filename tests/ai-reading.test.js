// หน้าที่ของไฟล์นี้ ตรวจการเตรียมข้อความ/ภาพก่อนส่งให้ AI และคิวตรวจหลายไฟล์
// Run with: npm test   (no network, no database, no model)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { budgetFor, compactPages, runPool, scanPlan, selectText, shrinkImage } from "../supabase/functions/_shared/aiReading.js";

const filler = (word, length) => `${word} `.repeat(Math.ceil(length / (word.length + 1))).slice(0, length);
const pagesOf = (...texts) => texts.map((text, index) => ({ number: index + 1, text }));

describe("compactPages", () => {
  const page = n => `Halal Certification Services\nDocument No.: HCS IT/041\nPage ${n} of 4\nClause ${n} of the procedure ........................ text`;
  const result = compactPages([1, 2, 3, 4].map(page));

  test("sends a repeated header once, on the first page that has it", () => {
    assert.match(result[0], /Document No\.: HCS IT\/041/);
    assert.equal(result.join("\n").match(/HCS IT\/041/g).length, 1);
    assert.equal(result.join("\n").match(/Page \d of 4/g).length, 1);
  });

  test("keeps what differs from page to page and shortens dot leaders", () => {
    assert.equal(result[2], "Clause 3 of the procedure ... text");
  });

  test("takes nothing out of a short document", () => {
    assert.deepEqual(compactPages(["Name\nA", "Name\nB"]), ["Name\nA", "Name\nB"]);
  });
});

describe("selectText", () => {
  test("sends everything that fits", () => {
    const { text, truncated } = selectText(pagesOf("first", "second"), "registration", 1000);
    assert.equal(text, "Page 1:\nfirst\n\nPage 2:\nsecond");
    assert.equal(truncated, false);
  });

  test("keeps the first page, the last page and the page that records findings", () => {
    const pages = pagesOf(`COVER ${filler("intro", 1500)}`, ...Array.from({ length: 8 }, () => filler("lorem", 1500)), `Non-conformity found in storage ${filler("detail", 1000)}`, ...Array.from({ length: 8 }, () => filler("ipsum", 1500)), `${filler("end", 1500)} SIGNED BY AUDITOR`);
    const { text, truncated } = selectText(pages, "auditReport", 8000);
    assert.ok(text.length <= 8000, String(text.length));
    assert.equal(truncated, true);
    for (const wanted of ["COVER", "Non-conformity found", "SIGNED BY AUDITOR", "some pages are not shown"]) assert.ok(text.includes(wanted), wanted);
    assert.ok(text.indexOf("COVER") < text.indexOf("Non-conformity") && text.indexOf("Non-conformity") < text.indexOf("SIGNED BY"));
  });

  test("a title needs only the first pages, and that is not a partial reading", () => {
    const { text, truncated } = selectText(pagesOf(`Client Application Form ${filler("a", 2000)}`, filler("b", 5000), filler("c", 5000)), "clientForm", 3500);
    assert.ok(text.startsWith("Page 1:\nClient Application Form"));
    assert.ok(text.length <= 3500);
    assert.equal(truncated, false);
  });

  test("one very long page is read from both ends", () => {
    const { text, truncated } = selectText(pagesOf(`START ${filler("x", 9000)} FINISH`), "registration", 3000);
    assert.ok(text.includes("START") && text.includes("FINISH") && text.length <= 3000);
    assert.equal(truncated, true);
  });

  test("the ceiling of the settings still applies", () => {
    assert.equal(budgetFor("procedure", 8000), 8000);
    assert.equal(budgetFor("personnel", 16000), 5000);
    assert.equal(budgetFor("organisationDocument", 16000), 16000);
  });
});

describe("scanPlan", () => {
  test("a scan with no text tries the first and the last page first", () => {
    assert.deepEqual(scanPlan([1, 2, 3, 4, 5], 5, 0), { order: [1, 5, 2, 3, 4], limit: 3 });
    assert.deepEqual(scanPlan([2], 3, 100), { order: [2], limit: 3 });
  });

  test("a long text document only reads pictures near its two ends", () => {
    assert.deepEqual(scanPlan([1, 9, 10, 11, 30], 30, 40000), { order: [1, 30], limit: 2 });
    assert.deepEqual(scanPlan([12], 30, 40000), { order: [], limit: 0 });
  });
});

describe("shrinkImage", () => {
  test("brings a large scan down and averages the pixels", () => {
    const data = new Uint8Array(4000 * 2000).map((_, index) => (index % 2 ? 200 : 100));
    const small = shrinkImage({ data, width: 4000, height: 2000, channels: 1 }, 1000);
    assert.deepEqual([small.width, small.height, small.data.length], [1000, 500, 1000 * 500 * 4]);
    assert.deepEqual([...small.data.slice(0, 4)], [150, 150, 150, 255]);
  });

  test("leaves a small picture as it is, in colour, with transparency as white", () => {
    const small = shrinkImage({ data: new Uint8Array([10, 20, 30, 255, 0, 0, 0, 0]), width: 2, height: 1, channels: 4 });
    assert.deepEqual([...small.data], [10, 20, 30, 255, 255, 255, 255, 255]);
  });
});

describe("runPool", () => {
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  test("a long job does not hold back the others", async () => {
    const done = [];
    let running = 0;
    let most = 0;
    await runPool([150, 5, 5, 5], 2, async ms => {
      most = Math.max(most, ++running);
      await sleep(ms);
      running--;
      done.push(ms);
    });
    assert.deepEqual(done, [5, 5, 5, 150]);
    assert.equal(most, 2);
  });

  test("starts nothing new after a job says stop or when it may not start", async () => {
    const seen = [];
    await runPool([1, 2, 3, 4], 1, async item => { seen.push(item); return item < 2; });
    assert.deepEqual(seen, [1, 2]);
    await runPool([1, 2], 2, async () => assert.fail("must not start"), async () => false);
  });

  test("an error is thrown once the running jobs have finished", async () => {
    let finished = false;
    await assert.rejects(runPool([1, 2, 3], 2, async item => {
      if (item === 1) throw new Error("unreachable");
      await sleep(10);
      finished = true;
    }), /unreachable/);
    assert.equal(finished, true);
  });
});
