// หน้าที่ของไฟล์นี้ เตือนเมื่อมีข้อมูลที่ยังไม่ได้บันทึกและผู้ใช้กำลังออกจากหน้า
// Tracks whether the form on screen has changes that were not saved yet, so leaving the page can be confirmed.
let dirty = false;

export const unsaved = {
  mark() {
    dirty = true;
  },
  clear() {
    dirty = false;
  },
  get dirty() {
    return dirty;
  },
};

window.addEventListener("beforeunload", event => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = "";
});
