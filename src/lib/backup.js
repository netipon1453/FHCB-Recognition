// หน้าที่ของไฟล์นี้ รวมข้อมูลฐานข้อมูลและไฟล์แนบเป็น ZIP แล้วนำเข้ากลับผ่าน RPC และ Storage
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { supabase } from "./supabase";

// Admin > Database management > Backup. A backup is ONE .zip file:
//   backup.json     every table (the export_backup function) and the list of the files
//   files/<path>    each uploaded document, under the same path it has in storage
// Restoring puts the rows back with the restore_backup function and uploads the files again. Rows with the same key are replaced and
// nothing is deleted, so a restore can be run on a system that still holds the data, or on one that was emptied.

const BUCKET = "documents";
const FORMAT = "fhcb-backup";

export const TABLE_LABELS = {
  fhcb_applications: "Applications",
  payments: "Payments",
  application_events: "Status history",
  application_form_reviews: "Form review marks",
  ai_reviews: "AI checks",
  application_reports: "Reports",
  application_certificates: "Certificates",
  onsite_appointments: "On-site appointments",
  application_note_entries: "Officer notes",
  signatories: "Signatories",
  signature_defaults: "Who signs which document",
  assessors: "Assessors",
};

async function listFiles(prefix) {
  const files = [];
  const limit = 100;
  const bucket = supabase.storage.from(BUCKET);
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await bucket.list(prefix, { limit, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    const entries = data ?? [];
    for (const entry of entries) {
      const path = prefix ? prefix + "/" + entry.name : entry.name;
      if (entry.id) files.push(path);
      else files.push(...(await listFiles(path)));
    }
    if (entries.length < limit) break;
  }
  return files;
}

// Runs the jobs a few at a time so a few hundred files do not open a few hundred connections at once.
async function inGroups(items, size, job) {
  const results = [];
  for (let start = 0; start < items.length; start += size) {
    results.push(...(await Promise.all(items.slice(start, start + size).map(job))));
  }
  return results;
}

export function fileName(date = new Date()) {
  const pad = number => String(number).padStart(2, "0");
  return `fhcb-backup-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.zip`;
}

// Builds the backup in memory. onProgress(text) says what is happening. Returns { blob, counts, files, failed }.
export async function makeBackup(onProgress = () => {}) {
  onProgress("Reading the data…");
  const { data, error } = await supabase.rpc("export_backup");
  if (error) {
    if (error.code === "PGRST202") throw new Error("The database has no backup function yet. Run supabase-schema.sql in the Supabase SQL Editor.");
    throw new Error(error.message);
  }

  onProgress("Listing the uploaded files…");
  const paths = await listFiles("");
  const entries = {};
  const manifest = [];
  let done = 0;
  const failed = [];
  await inGroups(paths, 4, async path => {
    const { data: blob, error: downloadError } = await supabase.storage.from(BUCKET).download(path);
    done++;
    onProgress(`Downloading the files… ${done} of ${paths.length}`);
    if (downloadError || !blob) {
      failed.push(path);
      return;
    }
    entries[`files/${path}`] = new Uint8Array(await blob.arrayBuffer());
    manifest.push({ path, type: blob.type || "", size: blob.size });
  });

  const document = { ...data, files: manifest.sort((a, b) => a.path.localeCompare(b.path)), failedFiles: failed };
  entries["backup.json"] = strToU8(JSON.stringify(document));
  onProgress("Packing the backup…");
  // documents are mostly PDFs and images that are already compressed, so only the JSON is worth compressing
  const zipped = zipSync(entries, { level: 0 });
  const counts = Object.fromEntries(Object.entries(data.tables ?? {}).map(([key, rows]) => [key, rows.length]));
  return { blob: new Blob([zipped], { type: "application/zip" }), counts, files: manifest.length, failed };
}

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Opens a backup file and checks it. Returns { document, files, counts, createdAt } or throws a message the page can show.
export async function readBackup(file) {
  let entries;
  try {
    entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  } catch {
    throw new Error("This is not a backup file (it is not a .zip made by the system).");
  }
  if (!entries["backup.json"]) throw new Error("This is not a backup file (backup.json is missing).");
  let document;
  try {
    document = JSON.parse(strFromU8(entries["backup.json"]));
  } catch {
    throw new Error("The backup could not be read (backup.json is damaged).");
  }
  if (document.format !== FORMAT || !document.tables) throw new Error("This is not a backup made by this system.");
  if (Array.isArray(document.failedFiles) && document.failedFiles.length) {
    throw new Error("This backup was created with missing files and cannot be restored. Create a complete backup first.");
  }
  const missing = (document.files ?? []).filter(item => !entries[`files/${item.path}`]);
  if (missing.length) throw new Error(`The backup is incomplete: ${missing.length} file(s) listed in it are not in the .zip.`);
  const counts = Object.fromEntries(Object.entries(document.tables).map(([key, rows]) => [key, rows.length]));
  return { document, entries, counts, files: document.files?.length ?? 0, createdAt: document.created_at };
}

// Puts a backup back. Returns { counts, uploaded, failed } or { error }.
// กู้ข้อมูลตารางผ่าน RPC ก่อน จากนั้นอัปโหลดไฟล์กลับตาม path เดิม
// รายชื่อไฟล์ที่อัปโหลดล้มเหลวถูกส่งกลับให้หน้าแอดมินแสดง เพราะสองขั้นตอนนี้อาจสำเร็จต่างกัน
export async function restoreBackup(backup, password, onProgress = () => {}) {
  onProgress("Restoring the data…");
  const { data, error } = await supabase.rpc("restore_backup", { p_password: password, p_tables: backup.document.tables });
  if (error) {
    if (error.code === "PGRST202") return { error: "The database has no restore function yet. Run supabase-schema.sql in the Supabase SQL Editor." };
    return { error: error.message };
  }

  const files = backup.document.files ?? [];
  let done = 0;
  const failed = [];
  await inGroups(files, 4, async item => {
    const bytes = backup.entries[`files/${item.path}`];
    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(item.path, new Blob([bytes], { type: item.type || "application/octet-stream" }), {
      upsert: true,
      contentType: item.type || undefined,
    });
    done++;
    onProgress(`Uploading the files… ${done} of ${files.length}`);
    if (uploadError) failed.push(item.path);
  });
  return { counts: data, uploaded: files.length - failed.length, failed };
}
