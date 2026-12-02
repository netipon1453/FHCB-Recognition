// หน้าที่ของไฟล์นี้ ทดสอบสูตรค่าธรรมเนียมและเงื่อนไขความครบของ Form 6 ใน src/lib/fees.js
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { calculateFeeUsd, form6Problems, isCompletePerson, PERSON_FIELDS, REQUIRED_SECTIONS } from "../src/lib/fees.js";

// One person with every answer and document filled in, as Form 6 requires.
const person = (overrides = {}) => ({
  photo: "photo.jpg",
  fullName: "A. Person",
  position: "Auditor",
  appointmentLetter: "appointment.pdf",
  jobDescription: "job.pdf",
  educationQualification: "BSc",
  educationCertificates: ["degree.pdf"],
  workExperience: "10 years",
  trainingHistory: "Halal course",
  trainingCertificates: ["training.pdf"],
  tasCertificate: "tas.pdf",
  ...overrides,
});
const people = count => Array.from({ length: count }, () => person());

// A Form 6 that is complete: one person in every required section, one scope, a signature.
const completeForm6 = (overrides = {}) => ({
  president: people(1),
  overallInCharge: people(1),
  shariahAdvisoryBoard: people(1),
  technicalAuditors: people(1),
  halalAuditors: people(1),
  shariahAuditors: [],
  scopeOfActivities: ["Food"],
  signature: "signature.png",
  ...overrides,
});

const scopes = count => Array.from({ length: count }, (_, i) => `Scope ${i + 1}`);

describe("calculateFeeUsd: scope fee", () => {
  test("no scope and no Europe-wide recognition costs nothing", () => {
    const fee = calculateFeeUsd({}, { scopeOfActivities: [] });
    assert.equal(fee.total, 0);
    assert.equal(fee.scopeCount, 0);
  });

  test("the first scope is 1,500", () => {
    assert.equal(calculateFeeUsd({}, { scopeOfActivities: scopes(1) }).scopeFee, 1500);
  });

  test("every further scope adds 200", () => {
    assert.equal(calculateFeeUsd({}, { scopeOfActivities: scopes(2) }).scopeFee, 1700);
    assert.equal(calculateFeeUsd({}, { scopeOfActivities: scopes(3) }).scopeFee, 1900);
    assert.equal(calculateFeeUsd({}, { scopeOfActivities: scopes(10) }).scopeFee, 1500 + 9 * 200);
  });

  test("scopes that are not an array count as none", () => {
    assert.equal(calculateFeeUsd({}, { scopeOfActivities: "Food" }).scopeCount, 0);
    assert.equal(calculateFeeUsd({}, { scopeOfActivities: null }).scopeCount, 0);
  });
});

describe("calculateFeeUsd: Europe-wide recognition", () => {
  test("adds 3,000", () => {
    const fee = calculateFeeUsd({ europeWideRecognition: true }, { scopeOfActivities: scopes(1) });
    assert.equal(fee.europeFee, 3000);
    assert.equal(fee.total, 1500 + 3000);
  });

  test("without Form 6 it counts as one scope: 1,500 + 3,000", () => {
    const fee = calculateFeeUsd({ europeWideRecognition: true }, null);
    assert.equal(fee.scopeCount, 1);
    assert.equal(fee.total, 4500);
  });

  test("with an empty Form 6 it also counts as one scope", () => {
    assert.equal(calculateFeeUsd({ europeWideRecognition: true }, {}).total, 4500);
  });

  test("scopes chosen in Form 6 replace the single scope it would otherwise count", () => {
    assert.equal(calculateFeeUsd({ europeWideRecognition: true }, { scopeOfActivities: scopes(3) }).total, 1900 + 3000);
  });

  test("only the boolean true switches it on (the string \"true\" does not)", () => {
    assert.equal(calculateFeeUsd({ europeWideRecognition: "true" }, null).total, 0);
    assert.equal(calculateFeeUsd({ europeWideRecognition: 1 }, null).total, 0);
    assert.equal(calculateFeeUsd({ europeWideRecognition: false }, null).total, 0);
  });
});

describe("calculateFeeUsd: auditor fee", () => {
  const auditors = (halal, technical) => ({ scopeOfActivities: scopes(1), halalAuditors: people(halal), technicalAuditors: people(technical) });
  const auditorFee = (halal, technical) => calculateFeeUsd({}, auditors(halal, technical)).auditorFee;

  test("exactly one auditor in total costs 800, whichever kind", () => {
    assert.equal(auditorFee(1, 0), 800);
    assert.equal(auditorFee(0, 1), 800);
  });

  test("at least one of each kind costs 700", () => {
    assert.equal(auditorFee(1, 1), 700);
    assert.equal(auditorFee(2, 1), 700);
    assert.equal(auditorFee(1, 4), 700);
  });

  test("at least two of each kind costs 600", () => {
    assert.equal(auditorFee(2, 2), 600);
    assert.equal(auditorFee(3, 2), 600);
  });

  test("at least three of each kind costs 500", () => {
    assert.equal(auditorFee(3, 3), 500);
    assert.equal(auditorFee(5, 4), 500);
  });

  test("no auditors costs nothing", () => {
    assert.equal(auditorFee(0, 0), 0);
  });

  // Current behaviour, pinned so that a change is noticed. It looks odd: a second auditor of one kind only makes the fee 0,
  // cheaper than a single auditor (800). Confirm with the council whether this is the intended rule.
  test("two or more auditors of one kind only (none of the other kind) cost nothing", () => {
    assert.equal(auditorFee(2, 0), 0);
    assert.equal(auditorFee(0, 3), 0);
    assert.equal(auditorFee(5, 0), 0);
  });

  test("Shariah auditors are counted but never priced", () => {
    const fee = calculateFeeUsd({}, { ...auditors(1, 1), shariahAuditors: people(3) });
    assert.equal(fee.shariah, 3);
    assert.equal(fee.auditorFee, 700);
  });

  test("a person with a missing answer or document is not counted", () => {
    for (const field of PERSON_FIELDS) {
      const fee = calculateFeeUsd({}, { scopeOfActivities: scopes(1), halalAuditors: [person({ [field]: "" })], technicalAuditors: [] });
      assert.equal(fee.halal, 0, `${field} left empty`);
      assert.equal(fee.auditorFee, 0, `${field} left empty`);
    }
  });

  test("text of only spaces and empty lists count as missing", () => {
    assert.equal(isCompletePerson(person({ fullName: "   " })), false);
    assert.equal(isCompletePerson(person({ educationCertificates: [] })), false);
    assert.equal(isCompletePerson(person({ photo: null })), false);
    assert.equal(isCompletePerson(person({ trainingCertificates: undefined })), false);
  });

  test("entries that are not objects never count", () => {
    const fee = calculateFeeUsd({}, { scopeOfActivities: scopes(1), halalAuditors: [null, "x", 7, person()], technicalAuditors: [] });
    assert.equal(fee.halal, 1);
    assert.equal(fee.auditorFee, 800);
  });
});

describe("calculateFeeUsd: totals and bad input", () => {
  test("adds up scope, auditor and Europe-wide fees", () => {
    const fee = calculateFeeUsd(
      { europeWideRecognition: true },
      { scopeOfActivities: scopes(3), halalAuditors: people(3), technicalAuditors: people(3) },
    );
    assert.deepEqual(
      { scopeFee: fee.scopeFee, auditorFee: fee.auditorFee, europeFee: fee.europeFee, total: fee.total },
      { scopeFee: 1900, auditorFee: 500, europeFee: 3000, total: 5400 },
    );
  });

  test("never throws on missing or odd input", () => {
    for (const [form1, form6] of [[null, null], [undefined, undefined], [{}, {}], ["x", 5], [[], []]]) {
      assert.doesNotThrow(() => calculateFeeUsd(form1, form6));
      assert.equal(typeof calculateFeeUsd(form1, form6).total, "number");
    }
  });

  test("the total is never negative or fractional", () => {
    for (let n = 0; n < 12; n++) {
      const { total } = calculateFeeUsd({}, { scopeOfActivities: scopes(n), halalAuditors: people(n % 4), technicalAuditors: people(n % 3) });
      assert.ok(total >= 0 && Number.isInteger(total), `total ${total} for ${n} scopes`);
    }
  });
});

describe("form6Problems: what stops an application being paid for", () => {
  test("a complete Form 6 has no problems", () => {
    assert.deepEqual(form6Problems(completeForm6()), []);
  });

  test("a Form 6 that was never saved is reported", () => {
    assert.deepEqual(form6Problems(null), ["Form 6 is not saved yet."]);
    assert.deepEqual(form6Problems(undefined), ["Form 6 is not saved yet."]);
    assert.deepEqual(form6Problems("x"), ["Form 6 is not saved yet."]);
  });

  test("each required section needs at least one person", () => {
    for (const [key] of REQUIRED_SECTIONS) {
      const problems = form6Problems(completeForm6({ [key]: [] }));
      assert.equal(problems.length, 1, `${key} empty`);
      assert.match(problems[0], /add at least one person/);
    }
  });

  test("a section that is not a list counts as empty", () => {
    assert.equal(form6Problems(completeForm6({ halalAuditors: undefined })).length, 1);
  });

  // Found by tests/fees-parity.test.js: this used to throw "filter is not a function" in the browser, while the server coped.
  test("a section holding something that is not a list is reported, never a crash", () => {
    for (const value of ["x", {}, 7, true]) {
      let problems;
      assert.doesNotThrow(() => (problems = form6Problems(completeForm6({ halalAuditors: value, shariahAuditors: value }))));
      assert.ok(problems.length >= 1, `halalAuditors = ${JSON.stringify(value)}`);
    }
  });

  test("an incomplete person is reported in the section it belongs to", () => {
    const problems = form6Problems(completeForm6({ president: [person({ tasCertificate: "" })] }));
    assert.equal(problems.length, 1);
    assert.match(problems[0], /President/);
    assert.match(problems[0], /1 person/);
  });

  test("Shariah auditors are optional, but one that is started must be complete", () => {
    assert.deepEqual(form6Problems(completeForm6({ shariahAuditors: [] })), []);
    assert.equal(form6Problems(completeForm6({ shariahAuditors: [person({ photo: "" })] })).length, 1);
  });

  test("a scope and a signature are required", () => {
    assert.equal(form6Problems(completeForm6({ scopeOfActivities: [] })).length, 1);
    assert.equal(form6Problems(completeForm6({ signature: "" })).length, 1);
    assert.equal(form6Problems(completeForm6({ signature: undefined })).length, 1);
  });

  test("several gaps are all reported", () => {
    const problems = form6Problems(completeForm6({ president: [], halalAuditors: [], scopeOfActivities: [], signature: "" }));
    assert.equal(problems.length, 4);
  });
});
