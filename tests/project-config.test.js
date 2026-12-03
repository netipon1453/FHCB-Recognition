// หน้าที่ของไฟล์นี้ ตรวจการเลือกโปรเจกต์ Supabase และว่าไฟล์ SQL ไม่ฝังที่อยู่ของโปรเจกต์ใด
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { headersFor, resolveProject } from "../src/lib/projectConfig.js";

const defaults = { url: "https://aaa.supabase.co", key: "sb_publishable_default" };
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const jwt = role => `x.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.y`;

describe("which Supabase project", () => {
  test("uses the defaults, or both values of another project", () => {
    assert.deepEqual(resolveProject({}, defaults), defaults);
    assert.deepEqual(resolveProject(undefined, defaults), defaults);
    assert.deepEqual(
      resolveProject({ VITE_SUPABASE_URL: "https://bbb.supabase.co/", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_b" }, defaults),
      { url: "https://bbb.supabase.co", key: "sb_publishable_b" },
    );
    assert.equal(resolveProject({ VITE_SUPABASE_URL: "https://bbb.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: jwt("anon") }, defaults).url, "https://bbb.supabase.co");
  });

  test("refuses half a setting, a bad address and a secret key", () => {
    const url = "https://bbb.supabase.co";
    assert.throws(() => resolveProject({ VITE_SUPABASE_URL: url }, defaults), /both/);
    assert.throws(() => resolveProject({ VITE_SUPABASE_PUBLISHABLE_KEY: "k" }, defaults), /both/);
    assert.throws(() => resolveProject({ VITE_SUPABASE_URL: "bbb", VITE_SUPABASE_PUBLISHABLE_KEY: "k" }, defaults), /look like/);
    for (const key of ["sb_secret_abc", jwt("service_role")]) {
      assert.throws(() => resolveProject({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: key }, defaults), /secret key/);
    }
  });

  test("puts the project's own host into every directive of the security headers", () => {
    const headers = headersFor(read("public/_headers"), "https://bbb.supabase.co", "https://ngqhytrozkblkfrkxwja.supabase.co");
    assert.ok(!headers.includes("ngqhytrozkblkfrkxwja"));
    assert.ok(headers.includes("wss://bbb.supabase.co"));
  });
});

describe("supabase-schema.sql", () => {
  const sql = read("supabase-schema.sql");

  test("lets a clean AI check stand in for the six form reviews, and nothing weaker", () => {
    const guard = sql.slice(sql.indexOf("function public.guard_application_write()"), sql.indexOf("create trigger guard_application_write"));
    assert.match(guard, /application_form_reviews where application_id = old\.id\) <> 6/);
    assert.match(guard, /not \(public\.ai_check_passed\(old\.id\)/);
    assert.match(guard, /new\.status = 'needs_correction' and public\.ai_check_current\(old\.id\)/);
    assert.match(sql, /revoke all on function public\.ai_check_passed\(uuid\) from public, anon, authenticated;/);
    assert.ok(sql.indexOf("function public.ai_check_passed") < sql.indexOf("function public.guard_application_write()"));
  });

  test("names no particular project and refuses to run until one is set", () => {
    assert.deepEqual(sql.match(/https:\/\/[a-z]{20}\.supabase\.co/g), null);
    assert.match(sql, /https:\/\/YOUR-PROJECT-REF\.supabase\.co\/functions\/v1/);
    assert.match(sql, /raise exception 'Set your project reference/);
    assert.equal(sql.match(/url := public\.edge_functions_url\(\) \|\| '\/send-email'/g)?.length, 3);
  });
});
