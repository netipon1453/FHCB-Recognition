// หน้าที่ของไฟล์นี้ ตรวจส่วนคำนวณของสคริปต์ทำสำเนาโปรเจกต์
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checkSettings, disarmEmails, insertSql, orderTables, projectRef, readEnv } from "../scripts/clone-lib.mjs";

const OLD = "aaaaaaaaaaaaaaaaaaaa";
const NEW = "bbbbbbbbbbbbbbbbbbbb";
const env = {
  OLD_SUPABASE_URL: `https://${OLD}.supabase.co`,
  OLD_DB_URL: `postgresql://postgres.${OLD}:pw@aws-0-x.pooler.supabase.com:5432/postgres`,
  OLD_SERVICE_KEY: "k",
  NEW_SUPABASE_URL: `https://${NEW}.supabase.co`,
  NEW_DB_URL: `postgresql://postgres:pw@db.${NEW}.supabase.co:5432/postgres`,
  NEW_SERVICE_KEY: "k",
};

describe("clone settings", () => {
  test("reads the file and the project references", () => {
    assert.deepEqual(readEnv('# note\r\nA_B="x y"\nEMPTY=\nC=1 '), { A_B: "x y", C: "1" });
    assert.equal(projectRef(env.OLD_DB_URL), OLD);
    assert.equal(projectRef(env.NEW_DB_URL), NEW);
  });

  test("starts only when old and new are clear and different", () => {
    assert.deepEqual(checkSettings(env), { oldRef: OLD, newRef: NEW });
    assert.throws(() => checkSettings({ ...env, NEW_DB_URL: "" }), /NEW_DB_URL/);
    assert.throws(() => checkSettings({ ...env, NEW_DB_URL: env.OLD_DB_URL }), /different projects/);
    assert.throws(() => checkSettings({ ...env, NEW_DB_URL: env.OLD_DB_URL, NEW_SUPABASE_URL: env.OLD_SUPABASE_URL }), /same/);
  });
});

describe("clone rows", () => {
  test("copies accounts and parents before what points to them", () => {
    assert.deepEqual(orderTables(["public.zzz", "public.payments", "public.fhcb_applications", "auth.users"]), ["auth.users", "public.fhcb_applications", "public.payments", "public.zzz"]);
  });

  test("never overwrites what the new project holds", () => {
    const sql = insertSql("public.payments", ["id", 'odd"name']);
    assert.match(sql, /^insert into "public"\."payments" \("id", "odd""name"\) overriding system value select/);
    assert.match(sql, /on conflict do nothing$/);
    assert.doesNotMatch(sql, /update|delete|truncate/i);
  });

  test("an unsent e-mail is not sent again by the new project", () => {
    const rows = disarmEmails([{ id: 1, sent_at: null, next_attempt_at: "2026-01-01" }, { id: 2, sent_at: "2026-01-01", next_attempt_at: null }]);
    assert.equal(rows[0].next_attempt_at, null);
    assert.equal(rows[1].sent_at, "2026-01-01");
  });
});
