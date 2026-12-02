// หน้าที่ของไฟล์นี้ ตรวจไฟล์ public/_headers (security headers) ว่ายังครบและยังตรงกับโค้ดของแอป
// Run with: npm test   (no network, no database)
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const headersFile = read("public/_headers");
const lines = headersFile.split("\n").filter(line => line.trim() && !line.trim().startsWith("#"));
assert.equal(lines[0].trim(), "/*", "the first rule must apply to every path");
const headers = Object.fromEntries(lines.slice(1).map(line => {
  const [name, ...rest] = line.trim().split(":");
  return [name.trim(), rest.join(":").trim()];
}));

const csp = Object.fromEntries(
  headers["Content-Security-Policy"].split(";").map(part => {
    const [name, ...sources] = part.trim().split(/\s+/);
    return [name, sources];
  }),
);

// The exact text of the inline <script> in a document template, hashed the way the browser does it.
const inlineScriptHash = path => {
  const text = read(path).match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(text, `no inline <script> found in ${path}`);
  assert.ok(!/\$\{|`|\\/.test(text), `the script in ${path} has a placeholder or an escape, so its text changes at run time: hash it from the built page instead`);
  return `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;
};

describe("public/_headers", () => {
  test("sets the protective headers on every page", () => {
    assert.equal(headers["X-Frame-Options"], "DENY");
    assert.equal(headers["X-Content-Type-Options"], "nosniff");
    assert.match(headers["Referrer-Policy"], /strict-origin/);
    assert.match(headers["Permissions-Policy"], /camera=\(\)/);
  });

  test("the policy forbids framing, plug-ins and <base> tricks", () => {
    assert.deepEqual(csp["frame-ancestors"], ["'none'"]);
    assert.deepEqual(csp["object-src"], ["'none'"]);
    assert.deepEqual(csp["base-uri"], ["'self'"]);
    assert.deepEqual(csp["form-action"], ["'self'"]);
    assert.deepEqual(csp["default-src"], ["'self'"]);
  });

  test("scripts can never be inline-by-default or eval'd", () => {
    const sources = csp["script-src"];
    assert.ok(!sources.includes("'unsafe-inline'"), "script-src must not allow 'unsafe-inline'");
    assert.ok(!sources.includes("'unsafe-eval'"), "script-src must not allow 'unsafe-eval'");
    assert.ok(!sources.includes("*") && !sources.includes("https:"), "script-src must name its hosts");
  });

  test("no directive is wide open", () => {
    for (const [name, sources] of Object.entries(csp)) {
      assert.ok(!sources.includes("*"), `${name} allows every host`);
      assert.ok(!sources.some(source => source === "http:" || source === "https:"), `${name} allows every https site`);
    }
  });

  test("the hashes match the inline scripts of the certificate and the appointment letter", () => {
    for (const path of ["src/lib/certificateDocument.js", "src/lib/appointmentDocument.js"]) {
      const hash = inlineScriptHash(path);
      assert.ok(csp["script-src"].includes(hash), `script-src has no ${hash} for ${path}: edit public/_headers`);
    }
    const hashes = csp["script-src"].filter(source => source.startsWith("'sha256-"));
    assert.equal(hashes.length, 2, "script-src lists a hash that no document uses any more");
  });

  test("no other document template contains an inline script that would be blocked", () => {
    for (const path of ["src/lib/reportDocument.js", "src/lib/certificateDocument.js", "src/lib/appointmentDocument.js"]) {
      const count = (read(path).match(/<script[\s>]/g) || []).length;
      assert.ok(count <= 1, `${path} has ${count} <script> tags`);
    }
  });

  test("every host the page loads from is allowed by the matching directive", () => {
    const page = read("index.html");
    const hostOf = url => new URL(url).origin;

    const script = page.match(/<script src="(https:[^"]+)"/)?.[1];
    assert.ok(csp["script-src"].includes(hostOf(script)), `script-src misses ${hostOf(script)}`);

    const stylesheets = [...page.matchAll(/<link[^>]*href="(https:[^"]+)"[^>]*rel="stylesheet"/g)].map(match => hostOf(match[1]));
    for (const origin of stylesheets) assert.ok(csp["style-src"].includes(origin), `style-src misses ${origin}`);
    assert.ok(csp["font-src"].includes("https://fonts.gstatic.com"), "the Google font files come from fonts.gstatic.com");

    const config = read("src/lib/config.js");
    const supabase = config.match(/SUPABASE_URL\s*=\s*"([^"]+)"/)[1];
    const host = new URL(supabase).host;
    assert.ok(csp["connect-src"].includes(`https://${host}`), "connect-src misses the Supabase API");
    assert.ok(csp["connect-src"].includes(`wss://${host}`), "connect-src misses Supabase Realtime");
    assert.ok(csp["img-src"].includes(`https://${host}`), "img-src misses Supabase Storage");
    assert.ok(csp["frame-src"].includes(`https://${host}`), "frame-src misses Supabase Storage (the document viewer)");
    assert.ok(csp["connect-src"].includes("https://vault.omise.co"), "card tokens are created at vault.omise.co");
  });
});
