// หน้าที่ของไฟล์นี้ ตรวจการแบ่งกลุ่ม กรอง และเรียงรายการของคิวงาน
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bucketOf, countBuckets, queueRows } from "../src/lib/workQueue.js";

const stageOf = appointment => ({ tone: appointment?.tone ?? "wait" });
const app = (id, status, submittedAt, extra = {}) => ({ id, status, submittedAt, ref: `FHCB-${id}`, org: `Org ${id}`, country: "Italy", contact: "", ...extra });
const apps = [
  app(1, "review", 30),
  app(2, "pending", 10),
  app(3, "correction", 20),
  app(4, "onsite", 40, { appointment: { tone: "action" } }),
  app(5, "onsite", 50),
  app(6, "approved", 60),
  app(7, "rejected", 70),
];
const ids = filter => queueRows(apps, filter, stageOf).map(item => item.id);

describe("work queue", () => {
  test("splits applications by who has to act", () => {
    assert.deepEqual(apps.map(item => bucketOf(item, stageOf)), ["action", "action", "waiting", "action", "waiting", "finished", "finished"]);
    assert.deepEqual(countBuckets(apps, stageOf), { action: 3, waiting: 2, finished: 2, all: 7 });
  });

  test("lists unfinished work longest waiting first, the rest newest first", () => {
    assert.deepEqual(ids({ bucket: "action" }), [2, 1, 4]);
    assert.deepEqual(ids({ bucket: "finished" }), [7, 6]);
    assert.equal(ids({ bucket: "all" })[0], 7);
  });

  test("filters by status and by search", () => {
    assert.deepEqual(ids({ bucket: "all", status: "pending" }), [1, 2]);
    assert.deepEqual(ids({ bucket: "all", status: "onsite" }), [5, 4]);
    assert.deepEqual(ids({ bucket: "all", search: " org 3 " }), [3]);
  });
});
