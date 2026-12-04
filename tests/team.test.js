// หน้าที่ของไฟล์นี้ ทดสอบกฎการมอบหมายใบสมัครให้แอดมิน
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adminLabel, byOwner, isSomeoneElses, removalWarning, withOwners } from "../src/lib/team.js";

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

describe("removing an administrator", () => {
  it("mentions assigned applications only when there are some", () => {
    assert.match(removalWarning("you@example.test", 2), /2 application\(s\) assigned to them/);
    assert.doesNotMatch(removalWarning("you@example.test", 0), /assigned/);
  });
});

describe("administrator names", () => {
  it("uses the name when there is one, otherwise the address", () => {
    assert.equal(adminLabel({ email: "a@example.test", display_name: "Surin" }), "Surin");
    assert.equal(adminLabel({ email: "a@example.test", display_name: "  " }), "a@example.test");
    assert.equal(adminLabel(undefined), "");
  });

  it("names the owner of an application", () => {
    const [first, , third] = withOwners(apps, { a: "me" }, [{ user_id: "me", email: "me@example.test", display_name: "Surin" }]);
    assert.deepEqual([first.ownerName, first.ownerEmail, third.ownerName], ["Surin", "me@example.test", null]);
  });
});
