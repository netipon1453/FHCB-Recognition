// หน้าที่ของไฟล์นี้ ตรวจการรวมและกรองรายการ Activity log
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildActivity, filterActivity } from "../src/lib/activityLog.js";

const list = buildActivity({
  events: [{ id: 1, application_id: "a", from_status: "submitted", to_status: "under_review", actor_email: "admin@x", created_at: "2026-01-02" }],
  emails: [{ id: 2, application_id: "a", subject: "Receipt", to_email: "c@x", error: "timeout", created_at: "2026-01-03" }],
  payments: [{ id: 3, application_id: "b", status: "successful", amount_satang: 50000, currency: "usd", method: "card", created_at: "2026-01-01" }],
  appointments: [{ id: 4, application_id: "a", round: 1, created_at: "2026-01-04", completed_at: "2026-01-05", result: "fail" }],
  resets: [{ id: 5, reset_at: "not a date" }],
});
const apps = [{ id: "a", org: "Alpha Council", ref: "FHCB-1" }];

describe("activity log", () => {
  test("merges the tables, newest first, and skips records without a time", () => {
    assert.deepEqual(list.map(item => item.type), ["onsite", "onsite", "email", "status", "payment"]);
    assert.equal(list[3].title, "Submitted → Under review");
    assert.equal(list[4].title, "Payment successful · USD 500.00");
  });

  test("marks what went wrong", () => {
    assert.equal(list[0].tone, "bad");
    assert.match(list[2].title, /not delivered/);
    assert.equal(list[2].tone, "bad");
  });

  test("filters by kind and searches the application too", () => {
    assert.equal(filterActivity(list, apps, { type: "payment" }).length, 1);
    assert.equal(filterActivity(list, apps, { search: "alpha" }).length, 4);
    assert.equal(filterActivity(list, apps, { search: "admin@x" }).length, 1);
    assert.equal(filterActivity(list, apps)[4].app, null);
  });
});
