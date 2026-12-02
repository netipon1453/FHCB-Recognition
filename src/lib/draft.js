// หน้าที่ของไฟล์นี้ เก็บตัวอ้างอิงใบสมัครที่กำลังทำเพื่อให้เปลี่ยนหน้าฟอร์มแล้วกลับมาทำต่อได้
const DRAFT_KEYS = ["application_id", "application_code", "form1_data", "paymentData"];

export const draft = {
  get id() {
    return localStorage.getItem("application_id");
  },
  get owner() {
    return localStorage.getItem("application_owner");
  },
  set(application) {
    localStorage.setItem("application_id", application.id);
    localStorage.setItem("application_code", application.application_code);
  },
  setOwner(userId) {
    localStorage.setItem("application_owner", userId);
  },
  clear() {
    DRAFT_KEYS.forEach(key => localStorage.removeItem(key));
  },
  clearAll() {
    this.clear();
    localStorage.removeItem("application_owner");
  },
  readJson(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  },
};
