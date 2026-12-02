// หน้าที่ของไฟล์นี้ ตัวช่วยเรียก Supabase REST, Auth และ Storage สำหรับเทสต์ที่ต่อฐานข้อมูลจริง
import { readFileSync } from "node:fs";

// The project URL and the publishable key are the ones the web app itself uses (they are public by design).
const config = readFileSync(new URL("../../src/lib/config.js", import.meta.url), "utf8");
const fromConfig = name => config.match(new RegExp(`export const ${name}\\s*=\\s*"([^"]+)"`))?.[1];

export const SUPABASE_URL = process.env.SUPABASE_URL || fromConfig("DEFAULT_SUPABASE_URL");
export const ANON_KEY = process.env.SUPABASE_ANON_KEY || fromConfig("DEFAULT_SUPABASE_ANON_KEY");

export async function request(method, path, { token, body, headers = {}, raw } = {}) {
  const sent = { apikey: ANON_KEY, ...headers };
  if (token) sent.Authorization = `Bearer ${token}`;
  let payload = raw;
  if (body !== undefined) {
    sent["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await fetch(SUPABASE_URL + path, { method, headers: sent, body: payload });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, ok: response.ok, data, text };
}

export async function download(path, token) {
  const sent = { apikey: ANON_KEY };
  if (token) sent.Authorization = `Bearer ${token}`;
  const response = await fetch(SUPABASE_URL + path, { headers: sent });
  return { status: response.status, ok: response.ok, bytes: Buffer.from(await response.arrayBuffer()) };
}

// Signs in, or creates the account the first time. Throws a clear message when the project asks for email confirmation.
export async function signIn(email, password) {
  let result = await request("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  if (!result.ok) {
    result = await request("POST", "/auth/v1/signup", { body: { email, password } });
    if (!result.ok || !result.data?.access_token) {
      throw new Error(
        `Could not sign in or create ${email}: ${result.status} ${result.text}. If "Confirm email" is turned on, use accounts that were confirmed beforehand.`,
      );
    }
  }
  return { token: result.data.access_token, id: result.data.user.id, email };
}

// True when a write that must NOT happen was refused: an error status, or no row touched.
export const refused = result =>
  result.status >= 400 || (Array.isArray(result.data) && result.data.length === 0) || result.data === null;

// Smallest valid PDF, for the upload checks.
export const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 0/Kids[]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
