// หน้าที่ของไฟล์นี้ เทียบสูตรค่าธรรมเนียมในหน้าเว็บ (src/lib/fees.js) กับสูตรที่เซิร์ฟเวอร์ใช้ตัดเงินจริง (create-charge)
// Run with: npm test   (no network, no database)
//
// The fee and the completeness rules exist twice: in the browser (what the customer sees) and in the Edge Function (what is charged).
// This test loads the functions straight from supabase/functions/create-charge/index.ts and checks that both give the same answer
// for thousands of generated applications, so the two can never drift apart without a test failing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { describe, test } from "node:test";
import vm from "node:vm";
import { calculateFeeUsd as clientFee, form6Problems as clientProblems } from "../src/lib/fees.js";

const source = readFileSync(new URL("../supabase/functions/create-charge/index.ts", import.meta.url), "utf8");
const start = source.indexOf("const PERSON_FIELDS");
const end = source.indexOf("Deno.serve(");
assert.ok(start > 0 && end > start, "could not find the fee code in create-charge/index.ts: the file layout changed, update this test");

// The slice holds only plain functions and constants (the imports and the request handler are left out).
const javascript = stripTypeScriptTypes(source.slice(start, end), { mode: "strip" });
const server = vm.runInNewContext(`${javascript}\n;({ calculateFeeUsd, form6Problems, hasContent })`, {});

// A small seeded random generator so a failure can be reproduced.
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIELDS = [
  "photo", "fullName", "position", "appointmentLetter", "jobDescription", "educationQualification",
  "educationCertificates", "workExperience", "trainingHistory", "trainingCertificates", "tasCertificate",
];

function makeApplication(rand) {
  const pick = list => list[Math.floor(rand() * list.length)];
  const int = (min, max) => min + Math.floor(rand() * (max - min + 1));

  const person = () => {
    const entry = {};
    for (const field of FIELDS) {
      const kind = rand();
      // mostly filled, sometimes empty, whitespace, null, missing or an empty list
      entry[field] = kind < 0.82 ? (field.endsWith("Certificates") ? ["file.pdf"] : "value")
        : pick(["", "   ", null, undefined, [], 0, false]);
      if (entry[field] === undefined) delete entry[field];
    }
    return entry;
  };
  const list = max => (rand() < 0.1 ? pick([undefined, null, "x", {}]) : Array.from({ length: int(0, max) }, () => (rand() < 0.05 ? pick([null, "x", 3]) : person())));

  const form1 = rand() < 0.05 ? pick([null, undefined, "x"]) : { europeWideRecognition: pick([true, true, false, "true", 1, undefined]) };
  if (rand() < 0.15) return { form1, form6: pick([null, undefined, {}]) };

  const form6 = {
    president: list(2),
    overallInCharge: list(2),
    shariahAdvisoryBoard: list(2),
    technicalAuditors: list(4),
    halalAuditors: list(4),
    shariahAuditors: list(2),
    scopeOfActivities: rand() < 0.1 ? pick([undefined, null, "Food", {}]) : Array.from({ length: int(0, 7) }, (_, i) => `Scope ${i}`),
    signature: pick(["signature.png", "signature.png", "", "  ", null, undefined]),
  };
  return { form1, form6 };
}

describe("the server charges the same fee that the browser shows", () => {
  test("the server code could be loaded", () => {
    assert.equal(typeof server.calculateFeeUsd, "function");
    assert.equal(typeof server.form6Problems, "function");
  });

  test("fee: 5,000 generated applications give identical results", () => {
    const rand = random(20261121);
    for (let n = 0; n < 5000; n++) {
      const { form1, form6 } = makeApplication(rand);
      const a = clientFee(form1, form6);
      const b = server.calculateFeeUsd(form1, form6);
      const context = JSON.stringify({ n, form1, form6 });
      assert.equal(b.total, a.total, `total differs: ${context}`);
      assert.equal(b.scopeFee, a.scopeFee, `scope fee differs: ${context}`);
      assert.equal(b.auditorFee, a.auditorFee, `auditor fee differs: ${context}`);
      assert.equal(b.europeFee, a.europeFee, `Europe-wide fee differs: ${context}`);
      assert.equal(b.scopeCount, a.scopeCount, `scope count differs: ${context}`);
    }
  });

  test("completeness: the browser and the server agree on what is missing", () => {
    const rand = random(7211126);
    for (let n = 0; n < 5000; n++) {
      const { form6 } = makeApplication(rand);
      const a = clientProblems(form6);
      const b = server.form6Problems(form6 ?? null);
      const context = JSON.stringify({ n, form6 });
      assert.equal(b.length === 0, a.length === 0, `one side says complete: ${context}`);
      assert.equal(b.length, a.length, `different number of gaps (${a.length} vs ${b.length}): ${context}`);
    }
  });

  test("the fixed price points match", () => {
    const person = Object.fromEntries(FIELDS.map(field => [field, field.endsWith("Certificates") ? ["f.pdf"] : "v"]));
    const cases = [
      [{}, { scopeOfActivities: ["a"] }, 1500],
      [{}, { scopeOfActivities: ["a", "b", "c"] }, 1900],
      [{ europeWideRecognition: true }, null, 4500],
      [{}, { scopeOfActivities: ["a"], halalAuditors: [person], technicalAuditors: [person] }, 2200],
      [{}, { scopeOfActivities: ["a"], halalAuditors: [person, person, person], technicalAuditors: [person, person, person] }, 2000],
    ];
    for (const [form1, form6, total] of cases) {
      assert.equal(clientFee(form1, form6).total, total);
      assert.equal(server.calculateFeeUsd(form1, form6).total, total);
    }
  });
});
