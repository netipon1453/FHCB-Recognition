// หน้าที่ของไฟล์นี้ รวมกฎกรองและจัดสถานะรายชื่อผู้ใช้ (ไม่ติดต่อฐานข้อมูล จึงทดสอบได้ตรง ๆ)
export const USER_FILTERS = [
  ["all", "Everyone"],
  ["applicants", "Applicants"],
  ["admins", "Administrators"],
  ["unconfirmed", "Email not confirmed"],
];

const KEEP = {
  all: () => true,
  applicants: user => !user.is_admin,
  admins: user => user.is_admin,
  unconfirmed: user => !user.email_confirmed_at,
};

export function filterUsers(users, filter, search = "") {
  const text = search.trim().toLowerCase();
  return users.filter(
    user =>
      (KEEP[filter] ?? KEEP.all)(user) &&
      (!text || [user.display_name, user.email, user.org_name, ...(user.applications ?? []).map(app => app.code)].some(value => value?.toLowerCase().includes(text))),
  );
}

export const countUsers = users => Object.fromEntries(USER_FILTERS.map(([key]) => [key, users.filter(KEEP[key]).length]));

// Why an account cannot be made an administrator (the database refuses these too), or null when it can.
export function adminBlocker(user) {
  if (user.is_admin) return "Already an administrator";
  if (!user.email_confirmed_at) return "Email not confirmed";
  if (user.applications?.length) return "Has applications";
  return null;
}
