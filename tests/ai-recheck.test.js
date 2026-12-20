// หน้าที่ของไฟล์นี้ ตรวจกฎว่าใบสมัครใดตรวจด้วย AI ได้ รวมถึงการตรวจซ้ำที่ Admin ยืนยัน
// Run with: npm test   (no network, no database, no model)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

// the function runs on Deno, so it is taken out of the source and run here with a stand-in for the database
const source = readFileSync(new URL("../supabase/functions/ai-review/index.ts", import.meta.url), "utf8");
const body = source.match(/async function reviewEligibility\([\s\S]*?\r?\n}\r?\n/)[0];
const reviewEligibility = new Function(`${body}; return reviewEligibility;`)();
const cacheBody = source.match(/async function loadCache\([\s\S]*?\r?\n}\r?\n/)[0];
const loadCache = new Function(`${body}; ${cacheBody}; return loadCache;`)();

// reviews are listed oldest first
function database(reviews, status = "submitted") {
  return {
    from(table) {
      let rows = table === "fhcb_applications" ? [{ status }] : table === "application_events" ? [] : [...reviews];
      const query = {
        select: () => query,
        eq: (key, value) => (rows = rows.filter(row => !(key in row) || row[key] === value), query),
        in: (key, values) => (rows = rows.filter(row => values.includes(row[key])), query),
        neq: (key, value) => (rows = rows.filter(row => row[key] !== value), query),
        gt: (key, value) => (rows = rows.filter(row => row[key] > value), query),
        gte: () => query,
        then: resolve => resolve({ data: rows }),
        order: () => (rows.reverse(), query),
        limit: () => query,
        single: async () => ({ data: rows[0] ?? null }),
        maybeSingle: async () => ({ data: rows[0] ?? null }),
      };
      return query;
    },
  };
}
const may = async (reviews, after, status) => (await reviewEligibility(database(reviews, status), "a", after)).eligible;
const done = { id: "1", status: "done" };

describe("who may be checked", () => {
  test("a new submission, but not a second time on its own", async () => {
    assert.equal(await may([]), true);
    assert.equal(await may([done]), false);
  });

  test("again when an administrator confirmed it for the latest check", async () => {
    assert.equal(await may([done], "1"), true);
    assert.equal(await may([done], "0"), false);
  });

  test("a repeat under way goes on without being asked again", async () => {
    assert.equal(await may([done, { id: "2", status: "running" }]), true);
  });

  test("a repeated call does not start a third check, and a stopped repeat stays stopped", async () => {
    assert.equal(await may([done, { id: "2", status: "done" }], "1"), false);
    assert.equal(await may([done, { id: "2", status: "failed" }], "1"), false);
    assert.equal(await may([done, { id: "2", status: "failed" }]), false);
    assert.equal(await may([done, { id: "2", status: "failed" }], "2"), true);
  });

  test("never an application that was already decided", async () => {
    assert.equal(await may([done], "1", "approved"), false);
  });
});

describe("results taken over from earlier checks", () => {
  const read = fp => ({ documents: [{ fp, at: Date.now() }] });
  const review = id => ({ id, application_id: "a" });
  const kept = async (reviews, id) => [...(await loadCache(database(reviews), review(id))).keys()];

  test("a first check goes on from an attempt that was stopped", async () => {
    assert.deepEqual(await kept([{ id: "1", status: "failed", created_at: 1, result: read("x") }, { id: "2", status: "running", created_at: 2 }], "2"), ["x"]);
  });

  test("a repeat of a completed check reads everything again", async () => {
    assert.deepEqual(await kept([{ id: "1", status: "done", created_at: 1, result: read("x") }, { id: "2", status: "running", created_at: 2 }], "2"), []);
  });

  test("a repeat that broke off keeps what it had read itself", async () => {
    const reviews = [
      { id: "1", status: "done", created_at: 1, result: read("old") },
      { id: "2", status: "failed", created_at: 2, result: read("new") },
      { id: "3", status: "running", created_at: 3 },
    ];
    assert.deepEqual(await kept(reviews, "3"), ["new"]);
  });
});
