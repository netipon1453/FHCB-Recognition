// หน้าที่ของไฟล์นี้ สร้าง Supabase client และเลือก URL เรียก Edge Functions สำหรับแอป
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config";

// While developing, the Edge Functions are reached through the dev server's proxy (see vite.config.js); in the build they are
// called directly.
export const FUNCTIONS_URL = import.meta.env.DEV ? "/functions/v1" : `${SUPABASE_URL}/functions/v1`;
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
