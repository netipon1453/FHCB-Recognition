// หน้าที่ของไฟล์นี้ ส่วนคำนวณของหน้ารายชื่อผู้ประเมิน: นับ กรอง ค้นหา เพิ่มหลายคนพร้อมกัน และส่งออก CSV (ไม่แตะฐานข้อมูล)
const NEWLINE = String.fromCharCode(10);


export const VIEWS = [
  ["all", "All"],
  ["active", "Active"],
  ["inactive", "Inactive"],
];

export function countViews(assessors) {
  const active = assessors.filter(assessor => assessor.active).length;
  return { all: assessors.length, active, inactive: assessors.length - active };
}

// The rows to show: one view (all, active, inactive), narrowed by a search over name and role.
export function filterAssessors(assessors, { view = "all", query = "" } = {}) {
  const words = query.toLowerCase().split(" ").filter(Boolean);
  return assessors.filter(assessor => {
    if (view === "active" && !assessor.active) return false;
    if (view === "inactive" && assessor.active) return false;
    const text = `${assessor.name} ${assessor.role}`.toLowerCase();
    return words.every(word => text.includes(word));
  });
}

const csvCell = value => `"${String(value ?? "").split('"').join('""')}"`;
export const assessorsCsv = assessors =>
  ["Name,Role,Active", ...assessors.map(assessor => [csvCell(assessor.name), csvCell(assessor.role), assessor.active ? "yes" : "no"].join(","))].join(NEWLINE);

export const ASSESSOR_COLUMNS = [
  { header: "Name", width: 34, value: assessor => assessor.name },
  { header: "Role", width: 34, value: assessor => assessor.role },
  { header: "Status", width: 14, value: assessor => (assessor.active ? "Active" : "Inactive"), tone: assessor => (assessor.active ? "good" : "off") },
];
