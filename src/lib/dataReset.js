// หน้าที่ของไฟล์นี้ ลบไฟล์ที่อัปโหลดไว้ของใบสมัครออกจาก storage
import { supabase } from "./supabase";

const BUCKET = "documents";

const PAGE = 1000;

async function listFiles(prefix) {
  const entries = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase.storage.from(BUCKET).list(prefix, { limit: PAGE, offset });
    if (error) throw error;
    entries.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  const files = [];
  for (const entry of entries) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.id) files.push(path);
    else files.push(...(await listFiles(path)));
  }
  return files;
}

// Removes uploaded files: all of them (targets = null) or only those of the given applications ({ userId, applicationId }).
export async function removeFiles(targets = null) {
  try {
    const prefixes = targets ? targets.map(target => `${target.userId}/${target.applicationId}`) : [""];
    const files = (await Promise.all(prefixes.map(prefix => listFiles(prefix)))).flat();
    let removed = 0;
    for (let start = 0; start < files.length; start += 100) {
      const { data, error } = await supabase.storage.from(BUCKET).remove(files.slice(start, start + 100));
      if (error) throw error;
      removed += data?.length ?? 0;
    }
    return { removed, found: files.length, failed: removed < files.length };
  } catch (error) {
    console.error(error);
    return { removed: 0, found: 0, failed: true, message: error.message };
  }
}
