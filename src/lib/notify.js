// หน้าที่ของไฟล์นี้ รวมกล่องแจ้งผลการทำงานที่ใช้ร่วมกันในหน้าเว็บ
import Swal from "sweetalert2";

const BRAND_GREEN = "#0b6b3a";

const show = (icon, text, title) =>
  Swal.fire({ icon, title, text, confirmButtonText: "OK", confirmButtonColor: BRAND_GREEN });

export const notifySuccess = text => show("success", text);
export const notifyWarning = text => show("warning", text);
export const notifyError = text => show("error", text);

// A yes/no question inside the page (the browser's own confirm() is blocked in some browsers). Resolves true only when the user agrees.
export const confirmAction = async ({ title, text, confirmText = "Yes", danger = false }) => {
  const result = await Swal.fire({
    icon: "warning",
    title,
    text,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: "Cancel",
    confirmButtonColor: danger ? "#b42318" : BRAND_GREEN,
    focusCancel: danger,
  });
  return result.isConfirmed;
};

export const showProgress =(title, text) =>
  Swal.fire({
    title,
    text,
    allowOutsideClick: false,
    allowEscapeKey: false,
    showConfirmButton: false,
    didOpen: () => Swal.showLoading(),
  });
