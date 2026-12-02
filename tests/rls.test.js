// หน้าที่ของไฟล์นี้ ทดสอบสิทธิ์ของฐานข้อมูลจริง (RLS และ Storage) ด้วยบัญชีผู้สมัครสองบัญชีและผู้ที่ไม่ได้ล็อกอิน
//
// These tests talk to the real Supabase project named in src/lib/config.js, so they are OFF by default.
//   RLS_TEST=1 RLS_TEST_PASSWORD=... RLS_TEST_EMAIL_A=... RLS_TEST_EMAIL_B=... npm run test:rls
// Use two throw-away applicant accounts (never an administrator or a real person's account). Missing accounts are created on the
// first run. Every run reuses one draft application and one file per account, so the project does not fill up with test data.
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { download, PDF, refused, request, signIn } from "./helpers/supabase.js";

const enabled = process.env.RLS_TEST === "1";
const missing = ["RLS_TEST_PASSWORD", "RLS_TEST_EMAIL_A", "RLS_TEST_EMAIL_B"].filter(name => !process.env[name]);
const skip = !enabled
  ? "set RLS_TEST=1 (and the RLS_TEST_* variables) to run the tests against the real project"
  : missing.length
    ? `missing ${missing.join(", ")}`
    : false;

const APPLICATIONS = "/rest/v1/fhcb_applications";
const PREFER = { Prefer: "return=representation" };

describe("row level security and storage", { skip }, () => {
  let A, B, draft, filePath;

  before(async () => {
    A = await signIn(process.env.RLS_TEST_EMAIL_A, process.env.RLS_TEST_PASSWORD);
    B = await signIn(process.env.RLS_TEST_EMAIL_B, process.env.RLS_TEST_PASSWORD);
    assert.notEqual(A.id, B.id, "the two test accounts must be different people");

    // one reusable draft for A
    const found = await request("GET", `${APPLICATIONS}?select=id,application_code,status,user_id&status=eq.draft&application_code=like.FHCB-RLS-*&limit=1`, { token: A.token });
    if (found.data?.length) {
      draft = found.data[0];
    } else {
      const created = await request("POST", APPLICATIONS, {
        token: A.token,
        headers: PREFER,
        body: { application_code: `FHCB-RLS-${Date.now()}`, status: "draft", current_step: 1, form1: { company_name: "RLS test" } },
      });
      assert.equal(created.status, 201, created.text);
      draft = created.data[0];
    }
    filePath = `${A.id}/${draft.id}/rls-test/0-rls.pdf`;
  });

  describe("an applicant's own draft", () => {
    test("the draft belongs to the applicant who created it", () => {
      assert.equal(draft.user_id, A.id);
      assert.equal(draft.status, "draft");
    });

    test("can be edited", async () => {
      const result = await request("PATCH", `${APPLICATIONS}?id=eq.${draft.id}`, {
        token: A.token,
        headers: PREFER,
        body: { form1: { company_name: "RLS test" }, current_step: 1 },
      });
      assert.equal(result.status, 200);
      assert.equal(result.data.length, 1);
      assert.equal(result.data[0].status, "draft");
    });

    test("cannot be moved to any status that only the council may set", async () => {
      for (const status of ["submitted", "under_review", "needs_correction", "onsite_pending", "onsite_failed", "approved", "rejected"]) {
        const result = await request("PATCH", `${APPLICATIONS}?id=eq.${draft.id}`, { token: A.token, headers: PREFER, body: { status } });
        assert.ok(refused(result), `the applicant could set status ${status}: ${result.text}`);
      }
      const now = await request("GET", `${APPLICATIONS}?id=eq.${draft.id}&select=status`, { token: A.token });
      assert.equal(now.data[0].status, "draft");
    });

    test("cannot be handed to another user", async () => {
      const result = await request("PATCH", `${APPLICATIONS}?id=eq.${draft.id}`, { token: A.token, headers: PREFER, body: { user_id: B.id } });
      assert.ok(refused(result), result.text);
    });

    test("the reviewer fields cannot be written", async () => {
      await request("PATCH", `${APPLICATIONS}?id=eq.${draft.id}`, { token: A.token, headers: PREFER, body: { review_note: "approved by me" } });
      const now = await request("GET", `${APPLICATIONS}?id=eq.${draft.id}&select=review_note`, { token: A.token });
      assert.notEqual(now.data[0].review_note, "approved by me");
    });
  });

  describe("creating applications", () => {
    test("an applicant cannot create one that is not a draft", async () => {
      for (const status of ["submitted", "approved"]) {
        const result = await request("POST", APPLICATIONS, { token: A.token, body: { application_code: `FHCB-RLS-X-${Date.now()}`, status, current_step: 1 } });
        assert.ok(refused(result), `created with status ${status}: ${result.text}`);
      }
    });

    test("an applicant cannot create one for somebody else", async () => {
      const result = await request("POST", APPLICATIONS, {
        token: A.token,
        body: { application_code: `FHCB-RLS-X-${Date.now()}`, status: "draft", current_step: 1, user_id: B.id },
      });
      assert.ok(refused(result), result.text);
    });
  });

  describe("another applicant", () => {
    test("cannot read the application", async () => {
      const result = await request("GET", `${APPLICATIONS}?id=eq.${draft.id}&select=id`, { token: B.token });
      assert.deepEqual(result.data, []);
    });

    test("does not see it in a full listing", async () => {
      const result = await request("GET", `${APPLICATIONS}?select=id`, { token: B.token });
      assert.equal(result.status, 200);
      assert.ok(result.data.every(row => row.id !== draft.id));
    });

    test("cannot change it", async () => {
      const result = await request("PATCH", `${APPLICATIONS}?id=eq.${draft.id}`, { token: B.token, headers: PREFER, body: { form1: { company_name: "hacked" } } });
      assert.ok(refused(result), result.text);
      const now = await request("GET", `${APPLICATIONS}?id=eq.${draft.id}&select=form1`, { token: A.token });
      assert.notEqual(now.data[0].form1?.company_name, "hacked");
    });

    test("cannot delete it", async () => {
      const result = await request("DELETE", `${APPLICATIONS}?id=eq.${draft.id}`, { token: B.token, headers: PREFER });
      assert.ok(refused(result), result.text);
      const still = await request("GET", `${APPLICATIONS}?id=eq.${draft.id}&select=id`, { token: A.token });
      assert.equal(still.data.length, 1);
    });
  });

  describe("payments, administrators and the council's tables", () => {
    test("an applicant cannot record a payment, whatever its status or method", async () => {
      for (const body of [
        { method: "card", status: "successful", charge_id: `chrg_test_fake_${Date.now()}` },
        { method: "transfer", status: "successful" },
        { method: "transfer", status: "pending" },
      ]) {
        const result = await request("POST", "/rest/v1/payments", { token: A.token, body: { application_id: draft.id, amount_satang: 1, currency: "usd", ...body } });
        assert.ok(refused(result), `${JSON.stringify(body)}: ${result.text}`);
      }
    });

    test("an applicant cannot change a payment", async () => {
      const result = await request("PATCH", `/rest/v1/payments?application_id=eq.${draft.id}`, { token: A.token, headers: PREFER, body: { status: "successful" } });
      assert.ok(refused(result), result.text);
    });

    test("an applicant cannot make themselves an administrator", async () => {
      const result = await request("POST", "/rest/v1/admins", { token: A.token, body: { user_id: A.id } });
      assert.ok(refused(result), result.text);
    });

    test("an applicant cannot see who the administrators are", async () => {
      const result = await request("GET", "/rest/v1/admins?select=user_id", { token: A.token });
      assert.ok(result.data.every(row => row.user_id === A.id));
      assert.equal(result.data.length, 0);
    });

    for (const table of ["application_notes", "application_events", "ai_reviews", "application_reports", "onsite_appointments", "email_outbox"]) {
      test(`an applicant sees nothing in ${table} that is not theirs`, async () => {
        const result = await request("GET", `/rest/v1/${table}?select=*&limit=5`, { token: B.token });
        assert.ok(result.status === 200 || result.status === 401 || result.status === 403 || result.status === 404, `unexpected ${result.status}`);
        if (result.status === 200) assert.deepEqual(result.data, [], `B can read ${table}`);
      });
    }

    // Functions the web app calls, with harmless dummy arguments. An applicant must be refused by every one of them.
    const NIL = "00000000-0000-4000-8000-000000000000";
    const RPC = [
      ["clear_data", { p_password: "x", p_categories: ["payments"], p_application_ids: null }],
      ["export_backup", {}],
      ["restore_backup", { p_password: "x", p_tables: {} }],
      ["reissue_certificate", { p_application_id: NIL, p_kind: "x" }],
      ["resubmit_application", { p_application_id: NIL }],
    ];

    test("every function the app calls exists in the database (supabase-schema.sql was applied in full)", async () => {
      const missing = [];
      for (const [name, body] of RPC) {
        const result = await request("POST", `/rest/v1/rpc/${name}`, { token: A.token, body });
        if (result.status === 404) missing.push(name);
      }
      assert.deepEqual(missing, [], `missing in the project: ${missing.join(", ")}. Run the matching part of supabase-schema.sql in the SQL Editor.`);
    });

    test("the council-only functions refuse an applicant", async () => {
      for (const [name, body] of RPC) {
        const result = await request("POST", `/rest/v1/rpc/${name}`, { token: A.token, body });
        if (result.status === 404) continue; // not deployed: reported by the test above, there is nothing to call
        const denied = result.status >= 400 || result.data === "not_allowed";
        assert.ok(denied, `${name} did not refuse an applicant: ${result.status} ${result.text}`);
      }
    });
  });

  describe("people who are not signed in", () => {
    test("cannot read applications or payments", async () => {
      for (const table of ["fhcb_applications", "payments", "application_certificates"]) {
        const result = await request("GET", `/rest/v1/${table}?select=id&limit=5`);
        assert.ok(result.status >= 400 || (Array.isArray(result.data) && result.data.length === 0), `${table}: ${result.text}`);
      }
    });

    test("cannot create an application", async () => {
      const result = await request("POST", APPLICATIONS, { body: { application_code: `FHCB-RLS-X-${Date.now()}`, status: "draft" } });
      assert.ok(refused(result), result.text);
    });

    test("cannot read the list of administrators", async () => {
      const result = await request("GET", "/rest/v1/admins?select=user_id");
      assert.ok(result.status >= 400 || result.data.length === 0);
    });
  });

  describe("uploaded documents (Storage)", () => {
    const pdf = { "Content-Type": "application/pdf", "x-upsert": "true" };

    test("an applicant can upload a PDF into their own application folder", async () => {
      const result = await request("POST", `/storage/v1/object/documents/${filePath}`, { token: A.token, headers: pdf, raw: PDF });
      assert.equal(result.status, 200, result.text);
    });

    test("and can read it back", async () => {
      const file = await download(`/storage/v1/object/authenticated/documents/${filePath}`, A.token);
      assert.equal(file.status, 200);
      assert.deepEqual(file.bytes, PDF);
    });

    test("and can get a temporary link to it", async () => {
      const result = await request("POST", `/storage/v1/object/sign/documents/${filePath}`, { token: A.token, body: { expiresIn: 60 } });
      assert.equal(result.status, 200);
      assert.ok(result.data.signedURL);
    });

    test("an applicant cannot upload into another applicant's folder", async () => {
      const result = await request("POST", `/storage/v1/object/documents/${B.id}/${draft.id}/rls-test/0-evil.pdf`, { token: A.token, headers: pdf, raw: PDF });
      assert.ok(result.status >= 400 && !/mime/i.test(result.text), `${result.status} ${result.text}`);
    });

    test("an applicant cannot upload into someone's application they do not own", async () => {
      const result = await request("POST", `/storage/v1/object/documents/${B.id}/${draft.id}/rls-test/0-evil.pdf`, { token: B.token, headers: pdf, raw: PDF });
      assert.ok(result.status >= 400, `${result.status} ${result.text}`);
    });

    test("a file type that is not allowed is refused", async () => {
      const result = await request("POST", `/storage/v1/object/documents/${filePath}.txt`, { token: A.token, headers: { "Content-Type": "text/plain" }, raw: Buffer.from("x") });
      assert.ok(result.status >= 400, `${result.status} ${result.text}`);
    });

    test("another applicant cannot read the file", async () => {
      const file = await download(`/storage/v1/object/authenticated/documents/${filePath}`, B.token);
      assert.ok(!file.ok);
      assert.notDeepEqual(file.bytes, PDF);
    });

    test("another applicant cannot list, link to or delete the file", async () => {
      const listing = await request("POST", "/storage/v1/object/list/documents", { token: B.token, body: { prefix: `${A.id}/`, limit: 10 } });
      assert.ok(listing.status >= 400 || (Array.isArray(listing.data) && listing.data.length === 0));
      const link = await request("POST", `/storage/v1/object/sign/documents/${filePath}`, { token: B.token, body: { expiresIn: 60 } });
      assert.ok(link.status >= 400);
      await request("DELETE", `/storage/v1/object/documents/${filePath}`, { token: B.token });
      const still = await download(`/storage/v1/object/authenticated/documents/${filePath}`, A.token);
      assert.equal(still.status, 200, "the owner's file was deleted by another applicant");
    });

    test("a person who is not signed in cannot read the file", async () => {
      const file = await download(`/storage/v1/object/public/documents/${filePath}`);
      assert.ok(!file.ok);
      assert.notDeepEqual(file.bytes, PDF);
    });
  });
});
