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

export const OWNER_FILTERS = [
  ["", "Everyone's"],
  ["mine", "Assigned to me"],
  ["none", "Not assigned"],
];

// The applications with the name of the person looking after each. assignments is { applicationId: adminId }.
export function withOwners(apps, assignments, admins) {
  const emails = new Map(admins.map(admin => [admin.user_id, admin.email]));
  return apps.map(app => {
    const ownerId = assignments[app.id] ?? null;
    return { ...app, ownerId, ownerEmail: ownerId ? emails.get(ownerId) ?? "Another administrator" : null };
  });
}

export function byOwner(apps, owner, myId) {
  if (owner === "mine") return apps.filter(app => app.ownerId === myId);
  if (owner === "none") return apps.filter(app => !app.ownerId);
  return apps;
}

export const isSomeoneElses = (ownerId, myId) => Boolean(ownerId) && ownerId !== myId;
