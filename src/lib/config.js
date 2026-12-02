// หน้าที่ของไฟล์นี้ รวมค่าตั้งต้นของหน้าเว็บที่หลายส่วนต้องใช้ร่วมกัน
import { resolveProject } from "./projectConfig.js";

// The test project, used when nothing else is set. Another project: copy .env.example to .env.local (or set the two values in the
// host's build settings). Both values are public by design.
export const DEFAULT_SUPABASE_URL = "https://ngqhytrozkblkfrkxwja.supabase.co";
export const DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_uyzgf1IK5DKxIWYv11HJEA_J9SDMWjg";
const project = resolveProject(import.meta.env, { url: DEFAULT_SUPABASE_URL, key: DEFAULT_SUPABASE_ANON_KEY });
export const SUPABASE_URL = project.url;
export const SUPABASE_ANON_KEY = project.key;
// Shown at the top of payment receipts. Fill in address and taxId with the details the accounting team gives you.
export const RECEIPT_ISSUER = {
  name: "The Central Islamic Council of Thailand (CICOT)",
  address: "",
  taxId: "",
};
// Going live: set VITE_OMISE_PUBLIC_KEY (pkey_live_...) on Netlify and redeploy.
// Supabase Edge Function secrets: OMISE_SECRET_KEY (skey_live_...), APP_URL and ALLOWED_ORIGIN
export const OMISE_PUBLIC_KEY =import.meta.env.VITE_OMISE_PUBLIC_KEY || "pkey_test_66covbshds1h4uitiez";
// export const OMISE_PUBLIC_KEY = "pkey_live_xxxxxxxxxxxxxxxxxxx"; // live: uncomment, paste the real key, delete the line below
