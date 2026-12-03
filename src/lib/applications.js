// หน้าที่ของไฟล์นี้ สร้างและอัปเดตร่างโดยแยกการบันทึกข้อมูลฟอร์มออกจากการอัปโหลดไฟล์
import { supabase } from "./supabase";
import { draft } from "./draft";
import { markFormCorrected } from "./corrections";
import { notifyError, notifyWarning } from "./notify";

const BUCKET = "documents";
const safeName = name => name.replace(/[^\w.-]+/g, "_");

async function uploadFiles(applicationId, formKey, files) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw new Error("Not signed in");

  const uploads = [];
  for (const [index, { field, file }] of files.entries()) {
    const path = `${session.user.id}/${applicationId}/${formKey}/${safeName(field)}/${crypto.randomUUID()}-${index}-${safeName(file.name)}`;
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, file, { upsert: false, contentType: file.type || undefined });
    if (error) throw error;
    uploads.push({ field, name: file.name, path });
  }
  return uploads;
}

// สร้างร่างได้จากขั้นแรกเมื่อเปิดใช้ createIfMissing ขั้นถัดไปอ้างอิง ID เดิม
// ไฟล์ที่ยังใช้ต่อจะอยู่ใน keepUploads ส่วนช่องที่อัปโหลดใหม่แทนรายการเดิมของช่องนั้น
export async function saveFormStep({ formKey, step, data, files = [], keepUploads = [], createIfMissing = false }) {
  let applicationId = draft.id;
  let correcting = false;

  const withKept = keepUploads.length ? { ...data, uploads: keepUploads } : data;

  if (!applicationId) {
    if (!createIfMissing) {
      notifyWarning("Draft not found. Please start from Form 1.");
      return { ok: false, missingDraft: true };
    }
    const { data: created, error } = await supabase
      .from("fhcb_applications")
      .insert({
        application_code: "FHCB-" + Date.now(),
        [formKey]: withKept,
        status: "draft",
        current_step: step,
      })
      .select()
      .single();
    if (error) {
      notifyError("Unable to save draft");
      console.error(error);
      return { ok: false };
    }
    draft.set(created);
    applicationId = created.id;
  } else {
    const { data: current, error: readError } = await supabase
      .from("fhcb_applications")
      .select("current_step, status")
      .eq("id", applicationId)
      .maybeSingle();
    if (readError || !current) {
      notifyError("Unable to load the current application. Your changes were not saved.");
      return { ok: false };
    }
    correcting = current.status === "needs_correction";
    if (current.status !== "draft" && !correcting) {
      draft.clear();
      notifyWarning("This application can no longer be edited. Your changes were not saved.");
      return { ok: false, locked: true };
    }
    const { data: updated, error } = await supabase
      .from("fhcb_applications")
      .update({
        [formKey]: withKept,
        ...(current?.status === "needs_correction" ? {} : { status: "draft" }),
        current_step: Math.max(step, current?.current_step ?? 0),
        updated_at: new Date().toISOString(),
      })
      .eq("id", applicationId)
      .eq("status", current.status)
      .select("id");
    if (error) {
      notifyError("Unable to save draft");
      console.error(error);
      return { ok: false };
    }
    // The database only lets an applicant change a draft or an application returned for correction. When the application has
    // moved on (for example it was submitted in another tab) the update changes no row and raises no error, so the form would
    // look saved when it was not.
    if (!updated?.length) {
      draft.clear();
      notifyWarning("This application has already been submitted and can no longer be edited. Your changes were not saved.");
      return { ok: false, locked: true };
    }
  }

  if (files.length) {
    try {
      const uploaded = await uploadFiles(applicationId, formKey, files);
      const replaced = new Set(uploaded.map(upload => upload.field));
      const uploads = [...keepUploads.filter(upload => !replaced.has(upload.field)), ...uploaded];
      const { data: attached, error } = await supabase
        .from("fhcb_applications")
        .update({ [formKey]: { ...data, uploads }, updated_at: new Date().toISOString() })
        .eq("id", applicationId)
        .eq("status", correcting ? "needs_correction" : "draft")
        .select("id");
      if (error) throw error;
      if (!attached?.length) {
        notifyWarning("The application changed before the files could be attached. Reload the dashboard before trying again.");
        return { ok: false, locked: true };
      }
      if (correcting) markFormCorrected(applicationId, formKey);
      return { ok: true, uploads };
    } catch (uploadError) {
      notifyError("Draft saved, but a file could not be uploaded. Please try again.");
      console.error(uploadError);
      return { ok: false };
    }
  }

  if (correcting) markFormCorrected(applicationId, formKey);
  return { ok: true, uploads: keepUploads };
}
