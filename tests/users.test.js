// หน้าที่ของไฟล์นี้ ทดสอบการกรองรายชื่อผู้ใช้และเงื่อนไขการตั้งเป็นแอดมิน
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adminBlocker, countUsers, filterUsers } from "../src/lib/users.js";

const users = [
  { email: "boss@example.test", is_admin: true, email_confirmed_at: "x", applications: [] },
  { email: "body@example.test", org_name: "Halal Body", is_admin: false, email_confirmed_at: "x", applications: [{ code: "FHCB-1" }] },
  { email: "new@example.test", is_admin: false, email_confirmed_at: null, applications: [] },
  { email: "free@example.test", org_name: null, is_admin: false, email_confirmed_at: "x", applications: [] },
];
const emails = list => list.map(user => user.email.split("@")[0]);

describe("user list", () => {
  it("counts each group", () => {
    assert.deepEqual(countUsers(users), { all: 4, applicants: 3, admins: 1, unconfirmed: 1 });
  });

  it("searches email, organisation and reference", () => {
    assert.deepEqual(emails(filterUsers(users, "all", "halal b")), ["body"]);
    assert.deepEqual(emails(filterUsers(users, "all", " fhcb-1 ")), ["body"]);
    assert.deepEqual(emails(filterUsers(users, "applicants", "boss")), []);
  });

  it("says why an account cannot become an administrator", () => {
    assert.deepEqual(users.map(adminBlocker), ["Already an administrator", "Has applications", "Email not confirmed", null]);
  });
});
