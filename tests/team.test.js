// หน้าที่ของไฟล์นี้ ทดสอบกฎการมอบหมายใบสมัครให้แอดมิน
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { byOwner, isSomeoneElses, withOwners } from "../src/lib/team.js";

const apps = [{ id: "a" }, { id: "b" }, { id: "c" }];
const admins = [{ user_id: "me", email: "me@example.test" }, { user_id: "you", email: "you@example.test" }];
const owned = withOwners(apps, { a: "me", b: "you" }, admins);
const ids = list => list.map(app => app.id);

describe("application owners", () => {
  it("adds the owner and their address", () => {
    assert.deepEqual(owned.map(app => app.ownerEmail), ["me@example.test", "you@example.test", null]);
  });

  it("still marks an owner who is not in the list", () => {
    assert.equal(withOwners(apps, { a: "gone" }, admins)[0].ownerEmail, "Another administrator");
  });

  it("filters by mine, unassigned and everyone", () => {
    assert.deepEqual(ids(byOwner(owned, "mine", "me")), ["a"]);
    assert.deepEqual(ids(byOwner(owned, "none", "me")), ["c"]);
    assert.deepEqual(ids(byOwner(owned, "", "me")), ["a", "b", "c"]);
  });

  it("warns only for another person's application", () => {
    assert.equal(isSomeoneElses("you", "me"), true);
    assert.equal(isSomeoneElses("me", "me"), false);
    assert.equal(isSomeoneElses(null, "me"), false);
  });
});
