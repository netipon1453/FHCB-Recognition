// หน้าที่ของไฟล์นี้ จัดการข้อมูลลายเซ็นที่ใช้ประกอบเอกสารและรายงาน
import { supabase } from "./supabase";

// The people who sign documents are kept in one shared list (the "signatories" table), and one of them is the default for each
// kind of document. The signature is copied into the document when it is issued (see supabase-schema.sql).

export const DOC_TYPES = [
  { key: "certificate", label: "Certificates", hint: "Provisional and full recognition certificates" },
  { key: "report", label: "Review reports", hint: "Review reports and correction reports sent to the applicant" },
  { key: "appointment", label: "Appointment letters", hint: "On-site assessment appointment letters" },
  { key: "receipt", label: "Receipts", hint: "Payment receipts (issued automatically)" },
];

const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_FILE_BYTES = 3 * 1024 * 1024;
const MAX_WIDTH = 500;
const MAX_HEIGHT = 200;
const MAX_STORED_LENGTH = 300000;

export async function listSignatories() {
  const [people, defaults] = await Promise.all([
    supabase.from("signatories").select("id, prefix, prefix_beside, name, title, image, updated_at").order("created_at"),
    supabase.from("signature_defaults").select("doc_type, signatory_id"),
  ]);
  if (people.error || defaults.error) {
    console.warn("Signatories unavailable:", (people.error || defaults.error).message);
    return { signatories: [], defaults: {}, unavailable: true };
  }
  return {
    signatories: people.data,
    defaults: Object.fromEntries(defaults.data.map(row => [row.doc_type, row.signatory_id])),
    unavailable: false,
  };
}

export async function saveSignatory({ id, prefix, prefixBeside, name, title, image }) {
  const row = {
    prefix: (prefix ?? "").trim(),
    prefix_beside: Boolean(prefixBeside) && Boolean((prefix ?? "").trim()),
    name: name.trim(),
    title: title.trim(),
    image,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = id
    ? await supabase.from("signatories").update(row).eq("id", id).select("id").maybeSingle()
    : await supabase.from("signatories").insert(row).select("id").maybeSingle();
  if (error) console.error(error);
  return error ? null : data?.id ?? null;
}

export async function removeSignatory(id) {
  const { error } = await supabase.from("signatories").delete().eq("id", id);
  if (error) console.error(error);
  return !error;
}

export async function setDefaultSignatory(docType, signatoryId) {
  const { error } = await supabase
    .from("signature_defaults")
    .upsert({ doc_type: docType, signatory_id: signatoryId || null, updated_at: new Date().toISOString() }, { onConflict: "doc_type" });
  if (error) console.error(error);
  return !error;
}

// The signatory that signs this kind of document, in the shape signatureSnapshot() expects.
export async function fetchDefaultSignature(docType) {
  const { data, error } = await supabase
    .from("signature_defaults")
    .select("signatories(prefix, prefix_beside, name, title, image)")
    .eq("doc_type", docType)
    .maybeSingle();
  if (error) {
    console.warn("Signatories unavailable:", error.message);
    return { signature: null, unavailable: true };
  }
  const person = data?.signatories;
  return {
    signature: person
      ? { image: person.image, signer_prefix: person.prefix, signer_beside: person.prefix_beside, signer_name: person.name, signer_title: person.title }
      : null,
    unavailable: false,
  };
}

// What a report or certificate keeps: the image plus the name and title printed under it.
export const signatureSnapshot = signature =>
  signature
    ? { image: signature.image, prefix: signature.signer_prefix ?? "", beside: Boolean(signature.signer_beside), name: signature.signer_name, title: signature.signer_title }
    : null;

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The file could not be read as an image."));
    };
    image.src = url;
  });
}

// Scales the picture down to a signature-sized PNG (transparent background is kept) and keeps it small enough to store.
export async function prepareSignature(file) {
  if (!ACCEPTED_TYPES.includes(file.type)) throw new Error("Please choose a PNG, JPEG or WebP image.");
  if (file.size > MAX_FILE_BYTES) throw new Error("The image is larger than 3 MB.");

  const image = await loadImage(file);
  let scale = Math.min(1, MAX_WIDTH / image.width, MAX_HEIGHT / image.height);

  for (let attempt = 0; attempt < 6; attempt++) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const result = canvas.toDataURL("image/png");
    if (result.length <= MAX_STORED_LENGTH) return result;
    scale *= 0.7;
  }
  throw new Error("The image is too detailed. Please use a simpler or smaller picture.");
}

// A short HTML note for the confirmation dialogs that issue a certificate, report or appointment letter, or an empty string when a
// default signatory is set for that kind of document. The document copies the signature when it is issued, so one added later
// does not fill in a blank line afterwards.
export async function signatureReminder(docType) {
  const { signature, unavailable } = await fetchDefaultSignature(docType);
  if (unavailable || signature?.image) return "";
  const which = DOC_TYPES.find(type => type.key === docType)?.label.toLowerCase() ?? "this document";
  return `<div style="text-align:left;margin:12px 0 0;padding:8px 12px;background:#fff7ed;border-left:4px solid #d97706;font-size:.85rem"><b>No signatory is set for ${which}.</b> The document issued now will have a blank signature line, and adding one later does not change it. Choose one under Signatories first if you want it printed.</div>`;
}
