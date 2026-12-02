// หน้าที่ของไฟล์นี้ เลือกว่าเว็บจะต่อโปรเจกต์ Supabase ใด จากค่าตั้งของสภาพแวดล้อม และปรับ security header ให้ตรงกัน
// Used by the web app (config.js) and by vite.config.js, so it stays free of browser or Node features.

// env: { VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY } from .env.local or the host's build settings. With neither, the
// defaults are used. One without the other is refused: a URL with another project's key only fails later and confusingly.
export function resolveProject(env, defaults) {
  const url = (env?.VITE_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const key = (env?.VITE_SUPABASE_PUBLISHABLE_KEY ?? "").trim();
  if (!url && !key) return defaults;
  if (!url || !key) throw new Error("Set both VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, or neither.");
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(url)) throw new Error("VITE_SUPABASE_URL must look like https://<project-ref>.supabase.co");
  // a secret key in the web app would give every visitor full access to the database
  if (/^sb_secret_/i.test(key) || serviceRoleJwt(key)) throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY holds a secret key. Use the publishable (anon) key.");
  return { url, key };
}

function serviceRoleJwt(key) {
  try {
    return JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role";
  } catch {
    return false;
  }
}

// public/_headers names the default project's host in the Content-Security-Policy; a build for another project names its own.
export function headersFor(text, url, defaultUrl) {
  return text.split(new URL(defaultUrl).host).join(new URL(url).host);
}
