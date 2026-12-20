// หน้าที่ของไฟล์นี้ รวมกฎการมอบหมายใบสมัครและข้อความจัดการแอดมิน (ไม่ติดต่อฐานข้อมูล จึงทดสอบได้ตรง ๆ)
export const ADD_RESULT = {
  added: "Added. They are an administrator from their next page load.",
  already: "This account is already an administrator.",
  not_found: "No account uses this address. Ask the person to register first, then add them here.",
  unconfirmed: "This account has not confirmed its email address yet. Ask the person to open the confirmation email first.",
  has_applications: "This account has applications as an applicant, so it cannot become an administrator. Use a separate account.",
};

export const REMOVE_RESULT = {
  removed: "Administrator rights removed. The account itself still exists.",
  self: "You cannot remove yourself. Ask another administrator.",
  not_found: "This account is no longer an administrator.",
};

// What the administrator is told before rights are removed. theirs: how many applications that person looks after.
export const removalWarning = (email, theirs) =>
  `${email} can no longer use the admin pages.${theirs ? ` ${theirs} application(s) assigned to them become unassigned.` : ""} The account itself is not deleted.`;

export const NAME_LIMIT = 80;

export const NAME_RESULT = {
  saved: "Name saved.",
  too_long: `The name is too long (at most ${NAME_LIMIT} characters).`,
  not_found: "This account is no longer an administrator.",
};

// How an administrator is called on the pages: the name when there is one, otherwise the address.
export const adminLabel = admin => admin?.display_name?.trim() || admin?.email || "";

export const OWNER_FILTERS = [
  ["", "Everyone's"],
  ["mine", "Assigned to me"],
  ["none", "Not assigned"],
];

// The applications with the name of the person looking after each. assignments is { applicationId: adminId }.
export function withOwners(apps, assignments, admins) {
  const known = new Map(admins.map(admin => [admin.user_id, admin]));
  return apps.map(app => {
    const ownerId = assignments[app.id] ?? null;
    const owner = known.get(ownerId);
    return { ...app, ownerId, ownerEmail: ownerId ? owner?.email ?? "Another administrator" : null, ownerName: ownerId ? adminLabel(owner) || "Another administrator" : null };
  });
}

export function byOwner(apps, owner, myId) {
  if (owner === "mine") return apps.filter(app => app.ownerId === myId);
  if (owner === "none") return apps.filter(app => !app.ownerId);
  return apps;
}

export const isSomeoneElses = (ownerId, myId) => Boolean(ownerId) && ownerId !== myId;
