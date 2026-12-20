// หน้าที่ของไฟล์นี้ ทดสอบการคำนวณตัวเลขของหน้า Reports & Analytics
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { duration, monthOf, ranking, summarize, yearsOf } from "../src/lib/analytics.js";

const at = text => new Date(text).getTime();
const paid = value => ({ paid: true, currency: "USD", value });
const apps = [
  { submittedAt: at("2026-01-10T05:00:00Z"), reviewedAt: at("2026-01-12T05:00:00Z"), status: "approved", country: "Japan", payment: paid(100), inspection: { rounds: 1, last: { result: "pass" } }, ownerId: "a" },
  { submittedAt: at("2026-02-10T05:00:00Z"), reviewedAt: at("2026-03-12T05:00:00Z"), status: "rejected", country: "Japan", payment: paid(200), inspection: { rounds: 0, last: null } },
  { submittedAt: at("2026-03-10T05:00:00Z"), reviewedAt: null, status: "review", country: "", payment: { paid: false }, ownerId: "a" },
  { submittedAt: at("2025-12-20T05:00:00Z"), reviewedAt: at("2026-01-02T05:00:00Z"), status: "approved", country: "Japan", payment: paid(50) },
];

describe("report calendar", () => {
  it("uses the date in Thailand", () => {
    assert.deepEqual(monthOf(at("2025-12-31T18:00:00Z")), { year: 2026, month: 0 });
    assert.equal(monthOf(null), null);
    assert.deepEqual(yearsOf(apps, 2027), [2027, 2026, 2025]);
  });
});

describe("report summary", () => {
  const report = summarize(apps, { year: 2026, admins: [{ user_id: "a" }] });

  it("counts the year by submission and compares with the year before", () => {
    assert.deepEqual([report.total, report.previous, report.paid], [3, 1, 2]);
    assert.deepEqual(report.fees, [{ currency: "USD", value: 300 }]);
    assert.deepEqual([report.approved, report.decided, report.approvalRate], [1, 2, 50]);
    assert.equal(report.status.find(row => row.key === "pending").count, 1);
  });

  it("counts decisions in the month they were made, whenever the application came in", () => {
    assert.deepEqual(report.months[0], { received: 1, decided: 2 });
    assert.deepEqual(report.months[2], { received: 1, decided: 1 });
  });

  it("groups countries, on-site outcomes and owners", () => {
    assert.deepEqual(report.countries, [{ label: "Japan", count: 2 }, { label: "Not stated", count: 1 }]);
    assert.deepEqual(report.onsite, { entered: 1, passed: 1, failed: 0, open: 0, closed: 0 });
    assert.deepEqual(report.workload, [{ id: "a", open: 1, finished: 1 }, { id: null, open: 0, finished: 1 }]);
  });

  it("narrows to one country", () => {
    assert.equal(summarize(apps, { year: 2026, country: "Japan" }).total, 2);
    assert.equal(summarize(apps, { year: 2026, country: "Japan" }).workload.length, 0);
  });
});

describe("report wording", () => {
  it("adds up the small groups", () => {
    assert.deepEqual(ranking(["a", "a", "b", "c", "d"], 3), [{ label: "a", count: 2 }, { label: "b", count: 1 }, { label: "Other (2)", count: 2 }]);
  });

  it("does not call a quick decision zero days", () => {
    assert.deepEqual([duration(null), duration(5 * 60000), duration(5 * 3600000), duration(3 * 86400000)], ["—", "5 min", "5 h", "3 days"]);
  });
});
