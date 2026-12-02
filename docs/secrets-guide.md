# ที่มาของคีย์และค่าตั้งค่าทั้งหมดของระบบ FHCB Recognition (ใช้สอนได้)

เอกสารนี้อธิบายว่า **ค่าแต่ละตัวมาจากไหน ใครเป็นคนออกให้ และเอาไปใส่ที่ไหน** ไม่มีค่าจริงของคีย์อยู่ในไฟล์นี้

## หลักคิด 3 ข้อก่อนสอน

1. **คีย์สาธารณะกับคีย์ลับต่างกัน** คีย์สาธารณะ (publishable/anon, `pkey_`) ใส่ในโค้ดเว็บได้ เพราะมีสิทธิ์จำกัดและมีกฎฐานข้อมูลกั้นอีกชั้น คีย์ลับ (`skey_`, service role) **ห้ามอยู่ในโค้ดหน้าเว็บหรือใน git** ต้องอยู่ใน Secrets ของ Supabase เท่านั้น
2. **Secrets ของ Supabase อ่านค่ากลับไม่ได้** หน้าจอโชว์แค่ลายนิ้วมือ (SHA-256) จึงต้องเก็บค่าต้นฉบับไว้ในที่ปลอดภัย (password manager) แล้วค่อยไปวางทับเมื่อต้องแก้
3. **แยกคีย์ทดสอบกับคีย์จริง** Omise มี `test` และ `live` คนละชุด ทดสอบด้วยบัตร 4242 4242 4242 4242 เท่านั้นจนกว่าจะเปิดระบบจริง

## แผนผังว่าค่าอะไรอยู่ตรงไหน

```
เบราว์เซอร์ (หน้าเว็บ)                     Supabase                              ผู้ให้บริการภายนอก
─────────────────────                     ────────                              ─────────────────
SUPABASE_URL (สาธารณะ)         ──────▶   ฐานข้อมูล + Auth + Storage
SUPABASE_ANON_KEY (สาธารณะ)
VITE_OMISE_PUBLIC_KEY (pkey_)  ──────────────────────────────────────────────▶  Omise: สร้าง token บัตร
                                          Edge Function create-charge  ◀─ Secrets: OMISE_SECRET_KEY (skey_)
                                          Edge Function payment-webhook ◀─ Omise เรียกกลับเมื่อจ่ายเสร็จ
                                          Edge Function ai-review ◀─ Secrets: OLLAMA_URL / OLLAMA_AUTHORIZATION
                                                                                    └──▶ ngrok ──▶ Ollama ในเครื่อง
```

## ตารางที่มาของค่าทั้งหมด

### กลุ่ม A: ค่าฝั่งหน้าเว็บ (ไม่ใช่ความลับ)
| ค่า | ใครออกให้ | หาได้ที่ไหน | ใส่ที่ไหน |
|---|---|---|---|
| `SUPABASE_URL` | Supabase | Project Settings → API (ส่วน Project URL) | `src/lib/config.js` |
| `SUPABASE_ANON_KEY` (publishable) | Supabase | Project Settings → API Keys (คีย์ที่ขึ้นต้น `sb_publishable_` หรือ `anon`) | `src/lib/config.js` |
| `VITE_OMISE_PUBLIC_KEY` (`pkey_test_…` หรือ `pkey_live_…`) | Omise | Omise Dashboard → Keys (public key) | ตัวแปร Environment ของ Netlify ตอน deploy ถ้าไม่ตั้ง โค้ดใช้คีย์ทดสอบสำรองใน `src/lib/config.js` |

### กลุ่ม B: Secrets ของ Supabase Edge Functions (เป็นความลับ)
ใส่ที่ Supabase → Project → Edge Functions → **Secrets** หรือคำสั่ง `supabase secrets set ชื่อ=ค่า`

| Secret | ใครออกให้ | หาได้ที่ไหน | ใช้ทำอะไร |
|---|---|---|---|
| `OMISE_SECRET_KEY` (`skey_test_…` / `skey_live_…`) | Omise | Omise Dashboard → Keys (secret key ต้องล็อกอินเจ้าของบัญชี) | ให้ฟังก์ชัน `create-charge` ตัดบัตร และ `payment-webhook` ตรวจว่าการจ่ายเงินเป็นจริง |
| `APP_URL` | เราตั้งเอง | ที่อยู่เว็บจริง เช่น `https://ชื่อเว็บ.netlify.app` (ทดสอบ: `http://localhost:5501`) | ที่อยู่ที่ผู้สมัครถูกส่งกลับหลังยืนยัน 3-D Secure กับธนาคาร |
| `ALLOWED_ORIGIN` | เราตั้งเอง | ที่อยู่เว็บที่อนุญาต คั่นด้วยจุลภาค เช่น `http://localhost:5501,https://ชื่อเว็บ.netlify.app` | CORS: ถ้าที่อยู่ไม่อยู่ในรายการ เบราว์เซอร์จะบล็อก (อาการ "Could not reach the AI service") |
| `PAYMENT_CURRENCY`, `USD_RATE` | เราตั้งเอง | สกุลเงินที่เก็บ (ค่าเริ่มต้น `usd`) และอัตราแลกถ้าไม่ใช่ usd | คำนวณยอดตัดบัตร |
| `OLLAMA_URL` | **ngrok** (หรือ tunnel อื่น) | ที่อยู่ `https://….ngrok-free.dev` ที่ได้ตอนรัน `node scripts/start-ollama-tunnel.mjs` | ที่อยู่ที่ฟังก์ชัน AI ใช้เรียกโมเดลในเครื่องเรา |
| `OLLAMA_AUTHORIZATION` | **เราสร้างเอง** (สคริปต์สุ่มรหัสให้) | ไฟล์ `ollama-tunnel.local.txt` ที่สคริปต์สร้าง ค่าขึ้นต้น `Basic …` | รหัสผ่านที่ฟังก์ชันส่งไป เพราะ Ollama ไม่มีรหัสผ่านในตัว ต้องมี tunnel กั้น |
| `OLLAMA_MODEL` | Ollama | คำสั่ง `ollama list` (ตัวอย่าง `qwen3.5:4b`) ดาวน์โหลดโมเดลด้วย `ollama pull ชื่อโมเดล` | โมเดลที่ใช้ตรวจเอกสาร |
| `AI_FILE_CONCURRENCY` | เราตั้งเอง | ค่าเริ่มต้น `2` ตั้งเป็น `1` ได้ | จำนวนไฟล์ต่อใบสมัครที่ Edge Function ส่งตรวจพร้อมกัน |
| `OLLAMA_VISION_MODEL`, `REPLY_LANGUAGE`, `MAX_DOC_CHARS`, `MODEL_TIMEOUT_SECONDS`, `OLLAMA_DISABLE_THINKING` | เราตั้งเอง | ไม่ตั้งก็ได้ ใช้ค่าเริ่มต้นในโค้ด | ปรับพฤติกรรม AI |
| `RESEND_API_KEY` | Resend | Resend Dashboard → API Keys | ให้ `send-email` ส่งอีเมลแจ้งเตือน |
| `SMTP_HOST` | ผู้ให้บริการอีเมล | หน้าตั้งค่า SMTP ของผู้ให้บริการ (ค่าเดียวกับที่ใส่ใน Authentication → SMTP Settings) | ถ้าตั้งค่านี้ `send-email` จะส่งผ่าน SMTP แทน Resend |
| `SMTP_PORT` | ผู้ให้บริการอีเมล | `465` (เข้ารหัสทันที) หรือ `587` (STARTTLS) | ค่าเริ่มต้น 465 |
| `SMTP_SECURE` | เราตั้งเอง | `true` หรือ `false` (ไม่ต้องตั้งถ้าใช้ 465 หรือ 587) | บังคับโหมดเข้ารหัส |
| `SMTP_USER` | ผู้ให้บริการอีเมล | ชื่อผู้ใช้ SMTP | ล็อกอินเซิร์ฟเวอร์ส่งอีเมล |
| `SMTP_PASS` | ผู้ให้บริการอีเมล | รหัสผ่านหรือ app password ของ SMTP | ใส่เองใน Secrets ห้ามวางในแชต |
| `EMAIL_FROM` | เราตั้งเอง | ที่อยู่ผู้ส่งบนโดเมนที่ยืนยันใน Resend | ชื่อและที่อยู่ผู้ส่ง เช่น `CICOT FHCB <notifications@example.com>` |

### กลุ่ม C: Supabase ใส่ให้เองในทุกฟังก์ชัน (ไม่ต้องตั้ง)
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` ดูค่าได้ที่ Project Settings → API (service role คือคีย์ที่ข้ามกฎความปลอดภัยทั้งหมด **ห้ามเปิดเผย**)

### กลุ่ม D: ค่าที่เกี่ยวกับ tunnel บนเครื่องเรา
| ค่า | ใครออกให้ | หาได้ที่ไหน |
|---|---|---|
| ngrok authtoken | ngrok | dashboard.ngrok.com → Your Authtoken แล้วตั้งในเครื่องด้วย `ngrok config add-authtoken …` (ทำครั้งเดียว) |
| รหัสผ่านของ tunnel | สคริปต์ `scripts/start-ollama-tunnel.mjs` สุ่มให้ทุกครั้งที่รัน | ไฟล์ `ollama-tunnel.local.txt` (ถูก git ละเว้น) |

## ลำดับสอนตั้งแต่ศูนย์ (แนะนำ)

1. **Supabase:** สร้างโปรเจกต์ → ตั้งค่าเว็บให้ชี้โปรเจกต์นั้น (ดู "ต่อแอปเข้าโปรเจกต์อื่น" ด้านล่าง) → ใส่รหัสโปรเจกต์ใน `edge_functions_url()` ที่ต้นไฟล์ `supabase-schema.sql` → รันใน SQL Editor
2. **Omise:** สมัครบัญชี (โหมดทดสอบ) → เอา `pkey_test_` ไปใส่ฝั่งเว็บ, `skey_test_` ไปใส่ใน Secrets ของ Supabase → ตั้ง Webhook ที่ Omise Dashboard ชี้ไป `https://<project>.supabase.co/functions/v1/payment-webhook` รับ event `charge.complete`
3. **ตั้งค่าเว็บ:** ใส่ `APP_URL` และ `ALLOWED_ORIGIN` ให้ตรงกับที่อยู่เว็บที่ใช้จริง
4. **AI (ไม่บังคับ):** ติดตั้ง Ollama → `ollama pull` โมเดล → ติดตั้ง ngrok + authtoken → รันสคริปต์ tunnel → เอาค่า `OLLAMA_URL` และ `OLLAMA_AUTHORIZATION` ไปใส่ Secrets
5. **Deploy ฟังก์ชัน** (`create-charge`, `payment-webhook`, `ai-review`, `send-email`) ด้วย Supabase CLI แล้วตั้งค่าอีเมลแจ้งเตือนตามขั้นตอนด้านล่าง
6. **ทดสอบ:** จ่ายเงินด้วยบัตรทดสอบ 4242 → ตรวจว่าสถานะใบสมัครเป็น Submitted

## ต่อแอปเข้าโปรเจกต์อื่น

1. คัดลอก `.env.example` เป็น `.env.local` (git ไม่เก็บ) ใส่ `VITE_SUPABASE_URL` และ `VITE_SUPABASE_PUBLISHABLE_KEY` ของโปรเจกต์ใหม่ ต้องใส่ทั้งคู่ และห้ามใส่ secret key
2. บน Netlify ตั้งตัวแปรชื่อเดียวกันในหน้า Environment variables แล้ว build ใหม่ (header ความปลอดภัยจะเปลี่ยนตามเอง)
3. แก้บรรทัด `https://YOUR-PROJECT-REF.supabase.co/functions/v1` ที่ต้นไฟล์ `supabase-schema.sql` ก่อนรัน ถ้าไม่แก้ สคริปต์จะหยุดโดยไม่เปลี่ยนอะไร
4. รันสคริปต์กับโปรเจกต์ทดสอบเดิมอีกครั้ง ต้องใส่รหัสของโปรเจกต์ทดสอบในบรรทัดเดียวกัน และอย่า commit ค่านั้น
5. ย้อนกลับ: ลบหรือเปลี่ยนชื่อ `.env.local` แล้วเปิด dev server ใหม่ แอปจะกลับไปใช้โปรเจกต์ทดสอบ

กฎก่อนตัดสินใบสมัคร (บังคับในฐานข้อมูล): ต้องตรวจครบ 6 ฟอร์ม **หรือ** ผลตรวจ AI ล่าสุดผ่านสะอาด คือตรวจจบหลังการส่งครั้งล่าสุด ไม่มีข้อสังเกต และอ่านได้ครบทุกไฟล์ ฟอร์มที่ติด Needs fix ยังกันการอนุมัติผ่านทาง AI ส่วนการส่งกลับแก้ไขใช้ผลตรวจ AI ที่จบแล้วได้แม้มีข้อสังเกต

## เปิดอีเมลแจ้งเตือนผู้สมัคร

1. ยืนยันโดเมนผู้ส่งใน Resend แล้วตั้ง `RESEND_API_KEY`, `EMAIL_FROM` และ `APP_URL` ใน Edge Function Secrets ของโปรเจกต์
2. รัน `supabase-schema.sql` และ deploy ด้วย `supabase functions deploy send-email --no-verify-jwt`
3. ใน Supabase → Database → Webhooks สร้าง webhook สำหรับ `INSERT` บน `public.email_outbox` ให้ส่ง `POST` ไปที่ `https://<project>.supabase.co/functions/v1/send-email` ตั้ง header `Content-Type: application/json` (ฟังก์ชันรับเฉพาะคำขอส่งอีเมลของแถวเดียวตามรหัสแถว ไม่ต้องใช้ secret)
4. ส่งรายงานให้บัญชีทดสอบแล้วตรวจอีเมลและแถวใน `email_outbox` ช่อง `sent_at` ระบุเวลาที่ผู้ให้บริการรับคำขอส่ง หากคำขอล้มเหลวให้ดูช่อง `error` และ Logs ของ Edge Function

อีเมลแจ้งเตือนใช้บัญชีอีเมลของผู้สมัครใน Supabase Auth เป็นผู้รับ ส่วนอีเมลยืนยันบัญชีและรีเซ็ตรหัสผ่านตั้งค่าที่ Authentication → SMTP Settings

## ก่อนเปิดระบบจริง (checklist)
- เปลี่ยนเป็นคีย์ `live` ของ Omise ทั้งคู่ (`pkey_live_` ที่ Netlify, `skey_live_` ที่ Supabase)
- ตั้ง `APP_URL` และ `ALLOWED_ORIGIN` เป็นที่อยู่จริง ลบรายการ localhost
- ตรวจ Redirect URLs ของ Supabase Auth และ Site URL
- ย้ายเซิร์ฟเวอร์ AI ไปที่ที่เปิดตลอดเวลา (tunnel ที่เปิดจากเครื่องส่วนตัวปิดเมื่อไรก็ใช้ไม่ได้)
- ไม่ commit ไฟล์ `.env`, `*.local.txt` (ตั้งใน `.gitignore` แล้ว)
