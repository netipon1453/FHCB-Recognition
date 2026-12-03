// หน้าที่ของไฟล์นี้ ทดสอบกติกาขอบข่ายการรับรองของทางลัด Europe-wide
import test from "node:test";
import assert from "node:assert/strict";
import { calculateFeeUsd } from "../src/lib/fees.js";
import { applicationScopes, europeScopeProblems } from "../src/lib/scopes.js";

test("Form 6 chooses the scopes; without it the Europe-wide choice on Form 1 does", () => {
  const form1 = { europeWideRecognition: true, europeScopes: ["Food", "Others"], europeOtherScope: "Logistics" };
  assert.deepEqual(applicationScopes(form1, { scopeOfActivities: ["Cosmetics"] }).scopes, ["Cosmetics"]);
  assert.deepEqual(applicationScopes(form1, null), { scopes: ["Food", "Others"], otherScope: "Logistics" });
  assert.deepEqual(applicationScopes({ europeScopes: ["Food"] }, null).scopes, []);
});

test("the shortcut needs a scope, and a name for the other one", () => {
  assert.equal(europeScopeProblems({}).length, 1);
  assert.equal(europeScopeProblems({ europeScopes: ["Others"], europeOtherScope: " " }).length, 1);
  assert.deepEqual(europeScopeProblems({ europeScopes: ["Food"] }), []);
});

test("every scope chosen on the shortcut is charged; an old application without any counts as one", () => {
  const form1 = { europeWideRecognition: true };
  assert.equal(calculateFeeUsd(form1, null).total, 4500);
  assert.equal(calculateFeeUsd({ ...form1, europeScopes: ["Food", "Beverages", "Cosmetics"] }, null).total, 4900);
});
