# FHCB Recognition — คู่มือติดตั้งระบบตั้งแต่เครื่องเปล่า

คู่มือนี้พาตั้งระบบให้ใช้งานได้ **จากเครื่อง Windows ที่ยังไม่มีอะไรเลย** ทำตามทีละข้อ ข้อที่มีกล่องคำสั่งให้ **คัดลอกไปวางใน PowerShell** ได้เลย

ใช้เวลาประมาณ 1–2 ชั่วโมง (ไม่รวมรอ Omise/อีเมลยืนยัน)

> **กฎความปลอดภัย 3 ข้อ**
> 1. คีย์ที่ขึ้นต้น `skey_`, `sb_secret_`, รหัสผ่าน SMTP และไฟล์ `.env*` / `*.local.txt` **ห้ามส่งในแชต ห้ามอัปโหลดขึ้น GitHub**
> 2. Secrets ของ Supabase อ่านค่ากลับไม่ได้ เก็บค่าต้นฉบับไว้ใน password manager
> 3. ทดสอบด้วยคีย์ Omise แบบ **test** เท่านั้น จนกว่าจะเปิดใช้จริง

---

## ภาพรวม: ระบบมีอะไรบ้าง

| ส่วน | ทำหน้าที่ | อยู่ที่ไหน |
|---|---|---|
| หน้าเว็บ (React) | ผู้สมัครและ Admin ใช้งาน | Netlify |
| ฐานข้อมูล + ล็อกอิน + ไฟล์ | เก็บใบสมัคร เอกสาร ผู้ใช้ | Supabase |
| Edge Functions 4 ตัว | `create-charge` (ตัดบัตร), `payment-webhook` (รับผลจ่าย), `send-email` (ส่งเมลแจ้ง), `ai-review` (ตรวจเอกสารด้วย AI) | Supabase |
| จ่ายเงิน | รับบัตรเครดิต | Omise |
| อีเมล | ส่งเมลยืนยันบัญชีและเมลแจ้งสถานะ | SMTP ขององค์กร หรือ Resend |
| AI (ไม่บังคับ) | ตรวจเอกสารล่วงหน้า | Ollama ในเครื่อง หรือ OpenAI |

**ไม่มี AI ก็ใช้ระบบได้** ข้ามข้อ 10 ไปได้ Admin ตรวจเองครบ 6 ฟอร์มแทน

---

## ข้อ 1 ติดตั้งโปรแกรมที่จำเป็น

เปิด **PowerShell** (กดปุ่ม Windows พิมพ์ `PowerShell` กด Enter) แล้ววางทีละบล็อก

Node.js (ใช้ build หน้าเว็บ):

```powershell
winget install OpenJS.NodeJS.LTS
```

ปิด PowerShell แล้วเปิดใหม่ จากนั้นตรวจว่าได้:

```powershell
node -v
npm -v
```

ต้องขึ้นเลขเวอร์ชัน ถ้าขึ้นว่า "not recognized" ให้ปิดแล้วเปิด PowerShell ใหม่อีกครั้ง

ไม่ต้องติดตั้ง Git ถ้าได้โปรเจกต์มาเป็นไฟล์ zip

---

## ข้อ 2 เตรียมโปรเจกต์

1. แตกไฟล์ zip ของโปรเจกต์ไว้ที่ `C:\FHCB-Recognition` (ตั้งชื่อโฟลเดอร์ให้ไม่มีภาษาไทยและเว้นวรรค)
2. ติดตั้งแพ็กเกจของเว็บ (ใช้เวลาไม่กี่นาที):

```powershell
cd C:\FHCB-Recognition
npm install
```

---

## ข้อ 3 สร้างโปรเจกต์ Supabase และฐานข้อมูล

**3.1 สร้างโปรเจกต์**
1. สมัคร/ล็อกอิน https://supabase.com → **New project**
2. ตั้งชื่อ เช่น `FHCB Recognition` ตั้งรหัสผ่านฐานข้อมูล (เก็บไว้) เลือก Region ใกล้ผู้ใช้ → Create

**3.2 จดค่า 3 อย่างของโปรเจกต์** (ไม่ใช่ความลับ ยกเว้นข้อ ค.)

| ค่า | หาได้ที่ | ใช้ในข้อ |
|---|---|---|
| ก. **Project ref** (ตัวอักษร 20 ตัว เช่น `abcdefghijklmnopqrst`) | Project Settings → General → Project ID | 3.3, 5, 8 |
| ข. **Project URL** `https://<ref>.supabase.co` และ **Publishable key** `sb_publishable_…` | Project Settings → API Keys | 6 |
| ค. Secret key `sb_secret_…` | Project Settings → API Keys | **ไม่ต้องใช้ในคู่มือนี้** อย่าแจกใคร |

**3.3 ติดตั้งโครงสร้างฐานข้อมูล**
1. เปิดไฟล์ `supabase-schema.sql` ด้วย Notepad:

```powershell
notepad C:\FHCB-Recognition\supabase-schema.sql
```

2. ใกล้ต้นไฟล์ หาบรรทัด `select 'https://YOUR-PROJECT-REF.supabase.co/functions/v1'` แล้วแทน `YOUR-PROJECT-REF` ด้วย **Project ref (ค่า ก.)** กด Save
3. คัดลอกเนื้อไฟล์ทั้งหมด (Ctrl+A, Ctrl+C)
4. Supabase → **SQL Editor** → New query → วาง (Ctrl+V) → กด **Run**
5. ต้องขึ้น Success ถ้า error ว่าตั้งรหัสโปรเจกต์ไม่ถูก ให้กลับไปแก้บรรทัดในข้อ 2 แล้วรันใหม่ (รันซ้ำได้ ปลอดภัย)

---

## ข้อ 4 สร้างบัญชี Admin

1. Supabase → **Authentication → Users → Add user → Create new user**
2. ใส่อีเมลจริงของผู้ดูแล + ตั้งรหัสผ่านที่ยาวและไม่ซ้ำที่อื่น และ **ติ๊ก Auto Confirm User** → Create
3. ให้สิทธิ์ Admin: SQL Editor → New query → วาง (**แก้อีเมลเป็นของคุณ**) → Run

```sql
insert into public.admins (user_id)
select id from auth.users where email = 'admin@your-organisation.org'
on conflict do nothing;
```

4. ตรวจ (ต้องขึ้น 1 แถว):

```sql
select u.email from public.admins a join auth.users u on u.id = a.user_id;
```

---

## ข้อ 5 ติดตั้ง Edge Functions ทั้ง 4 ตัว

ทำผ่านหน้าเว็บ Supabase ไม่ต้องลงโปรแกรมเพิ่ม ทำซ้ำ 4 ครั้ง

ต่อฟังก์ชัน: Supabase → **Edge Functions → Deploy a new function → Via Editor** → ตั้งชื่อ → ลบโค้ดตัวอย่างทิ้ง → วางโค้ดจากไฟล์ → **Deploy**

| ชื่อฟังก์ชัน (พิมพ์ให้ตรง) | ไฟล์โค้ดที่วาง | หลัง deploy ไปที่ Settings ของฟังก์ชัน |
|---|---|---|
| `create-charge` | `supabase\functions\create-charge\index.ts` | **Verify JWT = เปิด** (ค่าเริ่มต้น) |
| `payment-webhook` | `supabase\functions\payment-webhook\index.ts` | **Verify JWT = ปิด** (Omise เรียกเข้ามา ไม่มีล็อกอิน) |
| `send-email` | `supabase\functions\send-email\index.ts` | **Verify JWT = ปิด** (ฐานข้อมูลเรียกเข้ามา) |
| `ai-review` | `supabase\dashboard-paste\ai-review\index.ts` และเพิ่มไฟล์ที่สอง-สามใน editor ชื่อ `reportCicot.js`, `reportDrafts.js` จากโฟลเดอร์เดียวกัน | **Verify JWT = เปิด** |

ช่วยเปิดไฟล์ให้คัดลอกง่าย (เปลี่ยนชื่อไฟล์ตามตาราง):

```powershell
notepad C:\FHCB-Recognition\supabase\functions\create-charge\index.ts
```

> ถ้าไม่ใช้ AI จะข้าม `ai-review` ก็ได้ ระบบที่เหลือทำงานปกติ

---

## ข้อ 6 สร้างหน้าเว็บและขึ้นออนไลน์ (Netlify)

**6.1 บอกเว็บว่าจะต่อ Supabase โปรเจกต์ไหน**

```powershell
cd C:\FHCB-Recognition
Copy-Item .env.example .env.local
notepad .env.local
```

แก้ 2 บรรทัดเป็นค่า **ข.** ของข้อ 3.2 (ต้องใส่ทั้งคู่ ห้ามใส่ `sb_secret_`) แล้ว Save:

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxxxxxxxxxxxxxxx
```

บรรทัดคีย์สาธารณะของ Omise (`VITE_OMISE_PUBLIC_KEY`) ใส่ในข้อ 8

**6.2 สร้างหน้าเว็บ**

```powershell
npm run build
```

ได้โฟลเดอร์ `dist`

**6.3 ขึ้นออนไลน์ครั้งแรก (Netlify Drop)**
1. สมัครหรือล็อกอินที่ https://app.netlify.com (สมัครด้วยอีเมลหรือบัญชี GitHub/Google ก็ได้ ฟรี)
2. เปิดหน้า https://app.netlify.com/drop
3. เปิด File Explorer ไปที่ `C:\FHCB-Recognition` แล้ว **ลากโฟลเดอร์ `dist` ทั้งโฟลเดอร์** ไปวางในกรอบที่เขียนว่า "Drag and drop your project folder"
   - ถ้าลากไม่ได้ ให้กด **browse to upload** หรือ **choose a folder** แล้วเลือกโฟลเดอร์ `dist`
   - **อย่าปิดหรือเปลี่ยนหน้า** จนกว่าจะขึ้นว่าเสร็จ (ถ้าเปลี่ยนหน้าระหว่างอัปโหลด จะขึ้น "Deploy canceled" ให้ทำใหม่)
4. รอประมาณครึ่งนาที จะได้ที่อยู่ เช่น `https://ชื่อสุ่ม.netlify.app`
5. เปลี่ยนชื่อให้อ่านง่าย: เลือกเว็บ → **Project configuration** → **General → Project details → Change project name** → ตั้งชื่อภาษาอังกฤษตัวพิมพ์เล็ก ที่อยู่จะเป็น `https://ชื่อที่ตั้ง.netlify.app`
6. **จดที่อยู่นี้** เรียกว่า **ที่อยู่เว็บ** ใช้ในข้อ 7

> ถ้ายังไม่ล็อกอิน Netlify Drop จะให้เว็บชั่วคราวที่ถูกลบใน 1 ชั่วโมง ต้องล็อกอินก่อนลากไฟล์ เพื่อให้เว็บอยู่ถาวรในบัญชีของคุณ

**6.4 อัปเดตเว็บที่ขึ้นแล้ว (ทุกครั้งที่แก้โค้ดหรือค่าตั้ง)**
1. สร้างหน้าเว็บใหม่:

```powershell
cd C:\FHCB-Recognition
npm run build
```

2. Netlify → เลือกเว็บเดิม → เมนูซ้าย **Deploys**
3. เลื่อนลงล่างสุดของหน้า จะเห็นกรอบ "Drag and drop your project folder" → ลากโฟลเดอร์ `dist` ใหม่ไปวาง **(ต้องวางในหน้า Deploys ของเว็บเดิม ไม่ใช่หน้า Drop เพราะจะสร้างเว็บใหม่ที่อยู่ใหม่)**
4. รอจนสถานะเป็น **Published** แล้วกด Ctrl+F5 ที่หน้าเว็บเพื่อล้างแคช
5. **ย้อนกลับถ้ามีปัญหา:** Deploys → คลิกรายการ deploy เก่าที่ใช้ได้ → **Publish deploy**

ค่าต่อไปนี้ฝังอยู่ในหน้าเว็บตอน build จึงต้อง build และขึ้นใหม่ทุกครั้งที่แก้: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_OMISE_PUBLIC_KEY` ส่วน Secrets ใน Supabase ไม่ต้อง build ใหม่

**6.5 จดโดเมนและผูกกับเว็บ (เช่น `fhcb.example.org`)**

โดเมนมีค่าใช้จ่ายรายปี ราคาขึ้นกับนามสกุล และต้องชำระด้วยบัตรของเจ้าของบัญชีเอง เลือกทางเดียว

*ทาง ก: ซื้อโดเมนกับ Netlify (ง่ายสุด Netlify ตั้ง DNS และ HTTPS ให้เอง)*
1. Netlify → เลือกเว็บ → เมนูซ้าย **Domain management** (หรือกดปุ่ม **Go to Domain management** ที่การ์ด "Custom domain" ในหน้า Project overview)
2. กด **Add a domain** (หรือ **Register new domain**)
3. พิมพ์ชื่อโดเมนที่ต้องการ → กดค้นหา → ดูว่าชื่อว่างและราคาเท่าไร
4. เลือกชื่อที่ต้องการ → ทำตามขั้นตอนชำระเงิน → ยืนยัน
5. เมื่อซื้อเสร็จ Netlify ผูกโดเมนกับเว็บนี้ให้ (ถ้าถามให้เลือกเว็บ ให้เลือกเว็บของระบบนี้) รอสักครู่ถึงหลายชั่วโมงให้ DNS ทำงาน

*ทาง ข: ซื้อโดเมนจากที่อื่นก่อน (Namecheap, GoDaddy, Cloudflare, ผู้ให้บริการไทย ฯลฯ) แล้วนำมาผูก*
1. ซื้อโดเมนจากผู้ให้บริการที่ต้องการ
2. Netlify → เลือกเว็บ → **Domain management** → **Add a domain** → พิมพ์ชื่อโดเมนที่ซื้อมา → ยืนยัน (ถ้าถามว่าเป็นเจ้าของหรือไม่ ให้ตอบว่าใช่)
3. Netlify จะแสดงวิธีตั้ง DNS 2 แบบ ให้เลือกแบบเดียว
   - **Netlify DNS (แนะนำ):** Netlify แสดงรายชื่อ nameserver 4 ตัว (หน้าตาเหมือน `dns1.p01.nsone.net`) → ไปที่หน้าตั้งค่า **Nameservers** ของผู้ให้บริการโดเมน เปลี่ยนเป็นค่าเหล่านี้แทนค่าเดิม
   - **ตั้ง DNS เอง:** เพิ่มเรคอร์ดตามที่ Netlify แสดงบนหน้าจอเท่านั้น (โดยทั่วไปคือ A หรือ ALIAS สำหรับโดเมนหลัก และ CNAME ชี้ไปที่ `ชื่อเว็บ.netlify.app` สำหรับ `www`) **ห้ามเดาค่าเอง ให้คัดลอกจากหน้า Netlify**
4. รอให้ DNS อัปเดต (นาทีถึงไม่เกิน 24–48 ชั่วโมง) ตรวจที่หน้า Domain management จนสถานะขึ้นว่าตั้งค่าถูกต้อง

*ขั้นตอนที่ต้องทำเหมือนกันทั้งสองทาง*
1. Netlify → Domain management → ส่วน **HTTPS** → กด **Verify DNS configuration** แล้ว **Provision certificate** (หรือ Netlify ออกใบรับรองให้เองอัตโนมัติ) รอจนขึ้นว่า HTTPS ใช้งานได้
2. ตั้งโดเมนที่ต้องการเป็นหลัก: ที่รายการโดเมน กดเมนู **Options** ของโดเมนนั้น → **Set as primary domain**
3. เปิดโดเมนใหม่ในเบราว์เซอร์ ต้องเห็นหน้า Login และมีรูปกุญแจ
4. **แก้ค่าที่ผูกกับที่อยู่เว็บ 2 ที่ (ถ้าลืม สมัคร อีเมลยืนยัน และจ่ายเงินจะพัง)**
   - Supabase → Authentication → URL Configuration: เปลี่ยน **Site URL** เป็น `https://โดเมนใหม่` และเพิ่ม Redirect URL `https://โดเมนใหม่/login` (เก็บอันเก่าไว้ได้)
   - Supabase → Edge Functions → Secrets: แก้ `APP_URL=https://โดเมนใหม่` และ `ALLOWED_ORIGIN=https://โดเมนใหม่` (ถ้ายังเปิดที่อยู่ `.netlify.app` เดิมไว้ ให้คั่นด้วยจุลภาค เช่น `https://โดเมนใหม่,https://ชื่อเว็บ.netlify.app`)
5. ไม่ต้อง build ใหม่ เพราะที่อยู่เว็บไม่ได้ฝังอยู่ในโค้ด
6. ถ้าจะส่งอีเมลจากชื่อโดเมนเดียวกัน (เช่น `noreply@โดเมนใหม่`) ให้ตั้ง SPF/DKIM/DMARC ตามที่ผู้ให้บริการอีเมลหรือ Resend แจ้ง ที่หน้า DNS เดียวกันนี้ (ดูข้อ 9) ไม่เช่นนั้นอีเมลจะเข้า Spam

---

## ข้อ 7 ตั้งค่า Auth และ Secrets

**7.1 Authentication → URL Configuration**
- **Site URL** = ที่อยู่เว็บ (ข้อ 6.3)
- **Redirect URLs** → Add URL: `https://<ที่อยู่เว็บ>/login` (และ `http://localhost:5501/login` ถ้าจะทดสอบในเครื่อง)

**7.2 Authentication → Providers → Email**: เปิด **Confirm email** ไว้ (ผู้สมัครต้องกดลิงก์ยืนยันก่อนล็อกอิน)

**7.3 Edge Functions → Secrets → Add new secrets** — วางทีละกลุ่ม (ช่อง Secrets รับหลายบรรทัดแบบ `ชื่อ=ค่า` ในครั้งเดียว) กลุ่มแรกคือค่าหลัก:

```
APP_URL=https://<ที่อยู่เว็บ>
ALLOWED_ORIGIN=https://<ที่อยู่เว็บ>
PAYMENT_CURRENCY=usd
```

แก้ `<ที่อยู่เว็บ>` ให้เป็นของจริง **ไม่มีเครื่องหมาย / ท้ายที่อยู่** ถ้าจะทดสอบในเครื่องด้วย ให้ `ALLOWED_ORIGIN` ต่อท้ายด้วย `,http://localhost:5501`

กลุ่มอื่นมาจากข้อ 8, 9, 10 ตามลำดับ

---

## ข้อ 8 Omise (รับบัตรเครดิต)

**ได้คีย์มาอย่างไร**
1. สมัคร https://dashboard.omise.co แล้วสลับเป็นโหมด **Test** (สวิตช์มุมซ้ายบน)
2. **Settings → Keys** จะเห็น 2 คีย์

| คีย์ | หน้าตา | ความลับ? | เอาไปใส่ที่ไหน |
|---|---|---|---|
| Public key | `pkey_test_…` | ไม่ | ไฟล์ `.env.local` บรรทัด `VITE_OMISE_PUBLIC_KEY=` (เอา `#` ข้างหน้าออก) แล้ว `npm run build` ใหม่ + ลาก `dist` ขึ้น Netlify |
| Secret key | `skey_test_…` | **ใช่** | Supabase → Edge Functions → Secrets ชื่อ **`OMISE_SECRET_KEY`** |

> **สำคัญ:** ต้องตั้ง `VITE_OMISE_PUBLIC_KEY` เป็นคีย์ของบัญชี Omise ของคุณเอง ถ้าเว้นว่าง เว็บจะใช้คีย์ทดสอบสำรองของผู้พัฒนา ซึ่งอยู่คนละบัญชีกับ `OMISE_SECRET_KEY` ของคุณ การจ่ายเงินจะล้มเหลว

**วางคีย์ลับให้ถูก:** สลับคีย์บอร์ดเป็นภาษาอังกฤษก่อนวาง และไม่ให้มีช่องว่างหน้าหลัง (ถ้ามีตัวอักษรแปลก การตัดบัตรจะ error "InvalidCharacterError")

**ตั้ง Webhook** (ให้ Omise แจ้งผลการจ่าย): Omise Dashboard → **Webhooks → Add endpoint**
- URL: `https://<project-ref>.supabase.co/functions/v1/payment-webhook`
- Event: `charge.complete`

**ทดสอบ:** ใช้บัตรทดสอบ `4242 4242 4242 4242` วันหมดอายุอนาคตใดก็ได้ CVV `123` ค่าธรรมเนียมคิดเป็น USD

### เปลี่ยนเป็นคีย์ Live (ตัดเงินจริง)

ทำเมื่อทดสอบด้วยคีย์ test ผ่านครบแล้วเท่านั้น คีย์ test กับ live **ต้องเปลี่ยนพร้อมกันทั้ง 3 ที่** ถ้าปนกัน การจ่ายเงินจะล้มเหลว

**ก่อนเริ่ม:** บัญชี Omise ต้องผ่านการยืนยันตัวตนจนเปิดโหมด Live ได้ (ถ้ายังไม่ผ่าน จะไม่เห็นคีย์ live ติดต่อ Omise)

**ขั้นที่ 1: คีย์ลับ `skey_live_…` → Supabase Secrets**
1. Omise Dashboard → สลับสวิตช์เป็นโหมด **Live** → Settings → **Keys** → คัดลอก **Secret key** (ขึ้นต้น `skey_live_`)
2. Supabase → Edge Functions → **Secrets** → ลบ `OMISE_SECRET_KEY` เดิม แล้วเพิ่มใหม่ ชื่อเดิม ค่าเป็นคีย์ live (สลับคีย์บอร์ดเป็นอังกฤษก่อนวาง ไม่เว้นวรรคหน้าหลัง)
3. ไม่ต้อง deploy ฟังก์ชันใหม่ มีผลทันที ทั้ง `create-charge` และ `payment-webhook` ใช้ค่าเดียวกัน

**ขั้นที่ 2: คีย์สาธารณะ `pkey_live_…` → ไฟล์ `.env.local` แล้ว build ใหม่**
1. Omise (โหมด Live) → Settings → Keys → คัดลอก **Public key** (ขึ้นต้น `pkey_live_`)
2. แก้ไฟล์ แล้วแทนค่าบรรทัดเดิม:

```powershell
cd C:\FHCB-Recognition
notepad .env.local
```

```
VITE_OMISE_PUBLIC_KEY=pkey_live_xxxxxxxxxxxxxxxx
```

3. สร้างหน้าเว็บใหม่ แล้วนำขึ้น Netlify (ลากโฟลเดอร์ `dist` ไปวางที่ Deploys ของเว็บเดิม ตามข้อ 6.4):

```powershell
npm run build
```

> ค่านี้ฝังตอน build ถ้าไม่ build และขึ้นใหม่ เว็บจะยังใช้คีย์ test เดิม

**ขั้นที่ 3: Webhook ของโหมด Live**
Omise Dashboard (โหมด **Live**) → **Webhooks** → Add endpoint
- URL: `https://<project-ref>.supabase.co/functions/v1/payment-webhook`
- Event: `charge.complete`

Webhook ของโหมด test กับ live แยกกัน ต้องตั้งในโหมด Live อีกครั้ง

**ตรวจหลังเปลี่ยน**
- [ ] ทดสอบจ่ายด้วยบัตรจริงยอดเล็กหนึ่งครั้ง (บัตร `4242…` ใช้ไม่ได้ในโหมด live) แล้วตรวจว่าสถานะเป็น **Submitted** และยอดเงินเข้าใน Omise Dashboard (Live)
- [ ] ถ้าจ่ายแล้วสถานะไม่เปลี่ยน ให้ตรวจ Webhook ของโหมด Live และดู Logs ของ `payment-webhook`
- [ ] **กลับไปทดสอบด้วย test:** ใส่ `pkey_test_` / `skey_test_` และ Webhook โหมด Test ตามเดิมแล้ว build ใหม่

**ข้อห้าม:** คีย์ที่ขึ้นต้น `skey_` ห้ามอยู่ในไฟล์ `.env.local`, โค้ด, GitHub หรือตัวแปรของ Netlify ต้องอยู่ใน Supabase Secrets เท่านั้น

---

## ข้อ 9 อีเมล (SMTP)

อีเมลมี **2 งาน ต้องตั้ง 2 ที่ด้วยข้อมูลชุดเดียวกัน**
- (ก) **อีเมลยืนยันบัญชี/รีเซ็ตรหัส** → ตั้งที่ Authentication → SMTP Settings
- (ข) **อีเมลแจ้งสถานะใบสมัคร** → ตั้งที่ Edge Functions Secrets

ถ้าไม่ตั้ง (ก) ผู้สมัครจะไม่ได้อีเมลยืนยัน และสมัครแล้วล็อกอินไม่ได้ (ตัวส่งอีเมลเริ่มต้นของ Supabase ส่งได้น้อยมาก)

**ได้ค่ามาอย่างไร: เลือกทางเดียว**

| ทาง | ข้อมูลที่ต้องขอ | หมายเหตุ |
|---|---|---|
| **อีเมลองค์กร** (แนะนำ) | จากฝ่าย IT: อีเมลผู้ส่ง เช่น `noreply@โดเมน`, SMTP host, พอร์ต (465 หรือ 587), ชื่อผู้ใช้, รหัสผ่าน/App password และขอให้ **เปิด SMTP AUTH** ให้กล่องนั้น | Microsoft 365 ปิด SMTP AUTH เป็นค่าเริ่มต้น และอาจต้องใช้ App password |
| **Gmail ส่วนตัว** (ชั่วคราวเท่านั้น) | เปิดการยืนยัน 2 ขั้นตอน แล้วสร้าง App password ที่ https://myaccount.google.com/apppasswords | host `smtp.gmail.com` พอร์ต `465` ส่งได้ราว 500 ฉบับ/วัน ผู้รับเห็นชื่อ Gmail |
| **Resend** (ไม่ใช้ SMTP) | สมัคร resend.com ยืนยันโดเมน แล้วสร้าง API key | ใส่ `RESEND_API_KEY` และ **ไม่ต้องตั้ง `SMTP_HOST`** |

### ได้ `SMTP_PASS` (รหัสผ่านส่งอีเมล) มาอย่างไร

`SMTP_PASS` **ไม่ใช่รหัสผ่านล็อกอินปกติเสมอไป** หลายผู้ให้บริการบังคับให้ใช้ "รหัสผ่านเฉพาะแอป" (App password) ที่สร้างแยกต่างหาก เลือกตามที่ใช้:

**ลิงก์ตรงไปเอารหัส** (ล็อกอินด้วยบัญชีที่จะใช้ส่งอีเมลก่อนกดลิงก์)

| ใช้อีเมลของ | ลิงก์ | ได้อะไร |
|---|---|---|
| Gmail / Google Workspace | https://myaccount.google.com/apppasswords | สร้าง App password 16 ตัว (ใช้เป็น `SMTP_PASS`) |
| Gmail / Google Workspace (ถ้าลิงก์ข้างบนไม่ขึ้น ต้องเปิด 2-Step ก่อน) | https://myaccount.google.com/signinoptions/twosv | เปิดการยืนยัน 2 ขั้นตอน |
| Google Workspace (สำหรับผู้ดูแล) | https://admin.google.com | อนุญาตให้ผู้ใช้สร้าง App password |
| Microsoft 365 / Outlook องค์กร | https://mysignins.microsoft.com/security-info | สร้าง App password (ถ้าเปิด MFA) |
| Microsoft 365 (สำหรับผู้ดูแล) | https://admin.microsoft.com | เปิด Authenticated SMTP ให้กล่องจดหมาย |
| Resend | https://resend.com/api-keys | สร้าง API key (ใช้เป็น `RESEND_API_KEY` หรือรหัสผ่าน SMTP) |
| Resend (ยืนยันโดเมนผู้ส่ง) | https://resend.com/domains | เพิ่มและยืนยันโดเมน |
| cPanel / ผู้ให้บริการโฮสติ้ง | ไม่มีลิงก์กลาง ล็อกอินหน้า cPanel ของผู้ให้บริการ → **Email Accounts** | สร้างกล่อง `noreply@` และตั้งรหัสผ่านเอง |
| Zoho Mail | https://accounts.zoho.com/home#security/app_password | สร้าง App password |

ถ้าลิงก์ไม่ขึ้นหรือหน้าตาไม่ตรง ให้ค้นหาคำว่า "App passwords" ในหน้าบัญชีของผู้ให้บริการนั้น

**ก. Gmail ส่วนตัว (ชั่วคราว)**
1. ล็อกอิน Gmail ที่จะใช้ส่ง → https://myaccount.google.com/security → เปิด **การยืนยันแบบ 2 ขั้นตอน (2-Step Verification)** ถ้ายังไม่เปิด
2. เปิด https://myaccount.google.com/apppasswords
3. ตั้งชื่อแอป เช่น `FHCB` → กด **Create** → ได้รหัส 16 ตัว (มีช่องว่างเป็นกลุ่มๆ)
4. คัดลอกรหัส **ลบช่องว่างออกทั้งหมด** แล้วใช้เป็น `SMTP_PASS` (รหัสนี้แสดงครั้งเดียว ถ้าหายให้สร้างใหม่)
5. ค่าอื่น: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` = อีเมล Gmail นั้น

**ข. Google Workspace (อีเมลองค์กรบน Google)**
1. ผู้ดูแล Workspace เปิด 2-Step Verification ให้บัญชีที่จะใช้ส่ง (เช่น `noreply@โดเมน`)
2. ล็อกอินบัญชีนั้น → สร้าง App password ที่ https://myaccount.google.com/apppasswords (ถ้าไม่เห็นเมนู ผู้ดูแลต้องอนุญาตใน Admin Console → Security)
3. ใช้ `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` = อีเมลองค์กรนั้น, `SMTP_PASS` = App password

**ค. Microsoft 365 (Outlook องค์กร)**
1. ผู้ดูแลเปิด **SMTP AUTH** ให้กล่องจดหมายนั้น: Microsoft 365 admin center → Users → Active users → เลือกผู้ใช้ → Mail → Manage email apps → ติ๊ก **Authenticated SMTP** → Save
2. ถ้าบัญชีเปิด MFA ให้สร้าง App password ที่ https://mysignins.microsoft.com/security-info (ถ้าองค์กรปิดตัวเลือกนี้ ให้ขอ IT เปิด หรือใช้ Resend แทน)
3. ใช้ `SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`, `SMTP_USER` = อีเมลเต็ม, `SMTP_PASS` = รหัสผ่านหรือ App password

**ง. อีเมลองค์กรที่โฮสต์เอง หรือผู้ให้บริการอื่น (cPanel, Zoho, ผู้ให้บริการไทย ฯลฯ)**
1. สร้างกล่องจดหมายใหม่สำหรับส่งอัตโนมัติ เช่น `noreply@โดเมน` (หน้าจัดการอีเมลของผู้ให้บริการ → Email Accounts → Create)
2. ตั้งรหัสผ่านของกล่องนั้นเอง (ยาว ไม่ซ้ำที่อื่น) รหัสนี้คือ `SMTP_PASS`
3. ขอ host และพอร์ต SMTP จากผู้ให้บริการ (มักเป็น `mail.โดเมน` หรือ `smtp.โดเมน` พอร์ต 465 หรือ 587)
4. ถ้าไม่แน่ใจ ส่งข้อความนี้ให้ฝ่าย IT: "ขอข้อมูล SMTP สำหรับกล่อง noreply@... : host, port, ชื่อผู้ใช้, รหัสผ่าน และเปิด SMTP AUTH ให้แล้ว"

**จ. Resend (ไม่ใช้ SMTP เลย)** ได้ **API key** แทนรหัสผ่าน: resend.com → ยืนยันโดเมน → API Keys → Create → ใส่เป็น `RESEND_API_KEY` ใน Secrets และไม่ต้องตั้ง `SMTP_*` (ยังต้องตั้ง Custom SMTP ใน Authentication ของ Supabase ถ้าต้องการอีเมลยืนยันบัญชีผ่าน Resend: ใช้ host `smtp.resend.com`, พอร์ต 465, Username `resend`, Password = API key เดียวกัน)

**กฎของ `SMTP_PASS`**
- **พิมพ์หรือวางเองในหน้า Supabase เท่านั้น** ห้ามส่งในแชต อีเมล หรือเก็บในไฟล์ที่อัปโหลด GitHub
- เก็บค่าต้นฉบับใน password manager เพราะ Supabase อ่านค่ากลับไม่ได้
- ไม่มีช่องว่างหน้า-หลัง และสลับคีย์บอร์ดเป็นภาษาอังกฤษก่อนวาง
- ถ้ารหัสรั่วหรือเปลี่ยนคนดูแล ให้สร้างรหัสใหม่ที่ผู้ให้บริการ (ลบอันเก่า) แล้ววางทับใน **ทั้ง 2 ที่** ด้านล่าง
- เปลี่ยนรหัสผ่านบัญชีอีเมล หรือปิด 2-Step Verification ของ Gmail จะทำให้ App password เดิมใช้ไม่ได้ ระบบส่งอีเมลจะหยุด

**(ข) วางใน Edge Functions → Secrets** (แก้ค่าให้ตรง):

```
SMTP_HOST=smtp.example.org
SMTP_PORT=465
SMTP_USER=noreply@example.org
SMTP_PASS=<รหัสผ่านหรือ app password>
EMAIL_FROM=FHCB Recognition <noreply@example.org>
```

`EMAIL_FROM` ควรเป็นอีเมลเดียวกับ `SMTP_USER` (Gmail จะบังคับเป็นบัญชีที่ล็อกอิน)

**(ก) Authentication → SMTP Settings** → เปิด **Enable Custom SMTP** แล้วกรอก Sender email (= `EMAIL_FROM`), Sender name `FHCB Recognition`, Host, Port, Username, Password ชุดเดียวกับด้านบน → Save

**ทดสอบ:** สมัครบัญชีใหม่บนหน้าเว็บ ต้องได้อีเมลยืนยัน (ดูโฟลเดอร์ Spam ด้วย)

---

## ข้อ 10 AI ตรวจเอกสาร (ไม่บังคับ)

เลือกทางเดียว

### ทาง A: Ollama ในเครื่องลูกค้า (ข้อมูลไม่ออกไปบริการภายนอก)

เครื่องที่จะรัน AI ควรมีการ์ดจอ VRAM ≥ 6 GB และ RAM ≥ 16 GB และต้อง **เปิดเครื่องทิ้งไว้** ตลอดที่ใช้ AI

**A1 ติดตั้งโปรแกรม**

```powershell
winget install Ollama.Ollama
winget install Ngrok.Ngrok
```

ปิดแล้วเปิด PowerShell ใหม่ แล้วโหลดโมเดล (ไฟล์ใหญ่ ~3 GB):

```powershell
ollama pull qwen3.5:4b
ollama list
```

**A2 ได้คีย์ ngrok มาอย่างไร** (ngrok คือตัวเปิดทางให้ Supabase เรียกเข้าเครื่องเรา)
1. สมัครฟรีที่ https://dashboard.ngrok.com
2. หน้า **Your Authtoken** คัดลอก token แล้วรัน (ครั้งเดียว):

```powershell
ngrok config add-authtoken <TOKEN_ของคุณ>
```

**A3 เปิดทางและสร้างไฟล์ค่า** (ทำทุกครั้งที่เปิดเครื่องใหม่):

```powershell
cd C:\FHCB-Recognition
node scripts\start-ollama-tunnel.mjs
```

สคริปต์สุ่มรหัสผ่านให้เอง แล้วสร้างไฟล์ **`ollama-secrets.local.txt`** ในโฟลเดอร์โปรเจกต์ (ไม่ถูกเผยแพร่) ที่มีค่า `OLLAMA_URL`, `OLLAMA_AUTHORIZATION`, `OLLAMA_MODEL` และค่าปรับความเร็วครบ

**A4 วางลง Supabase**

```powershell
notepad C:\FHCB-Recognition\ollama-secrets.local.txt
```

คัดลอกทั้งไฟล์ → Supabase → Edge Functions → Secrets → **Add new secrets** → วาง → Save ไม่ต้อง deploy ใหม่

**ข้อควรรู้:** ที่อยู่ ngrok เปลี่ยนทุกครั้งที่เปิดใหม่ ต้องทำ A3–A4 ซ้ำ ปิดทางด้วย `taskkill /IM ngrok.exe /F` และเอกสารที่เป็นสแกนขนาดใหญ่มากอาจตรวจไม่ได้ (ฟังก์ชันบน Supabase มีขีดจำกัดเวลา)

### ทาง B: OpenAI (ไม่ต้องลงอะไรเลย แต่เอกสารถูกส่งไปที่ OpenAI และมีค่าใช้จ่าย)

1. สมัคร https://platform.openai.com → API keys → Create secret key
2. วางใน Edge Functions → Secrets (คีย์พิมพ์/วางเอง):

```
LLM_PROVIDER=openai
OPENAI_API_KEY=<คีย์ที่ขึ้นต้น sk->
OPENAI_MODEL=gpt-4o-mini
```

กลับไปใช้ Ollama: ลบ `LLM_PROVIDER` ออก

---

## ข้อ 11 ทดสอบทั้งระบบ

ทำตามลำดับ ติ๊กทีละข้อ

- [ ] เปิดที่อยู่เว็บ → หน้า Login ขึ้นปกติ
- [ ] สมัครบัญชีผู้สมัครใหม่ (ใช้อีเมลจริงของคุณ) → มี popup บอกให้ยืนยันอีเมล → ได้อีเมล → กดลิงก์ → ล็อกอินได้
- [ ] กด **Apply for Recognition** กรอก Form 1–6 ด้วยข้อมูลทดสอบ แนบไฟล์ตัวอย่าง (PDF/รูป) → ไปหน้าจ่ายเงิน
- [ ] ยอดแสดงถูกต้อง ใส่บัตรทดสอบ `4242 4242 4242 4242` → จ่ายผ่าน → สถานะ **Submitted**
- [ ] ล็อกอินด้วยบัญชี Admin (ข้อ 4) → ใบสมัครอยู่ที่ **Work queue**
- [ ] (ถ้าตั้ง AI) กด **Run AI check** ได้ผล
- [ ] เมนู **Assessors** → กด ➕ เพิ่มผู้ประเมินได้

---

## ข้อ 12 ก่อนเปิดใช้จริง

- [ ] เปลี่ยนเป็นคีย์ Omise **live** ทั้งคู่ + ตั้ง Webhook โหมด Live (ข้อ 8 หัวข้อ "เปลี่ยนเป็นคีย์ Live")
- [ ] ใช้อีเมลองค์กรแทน Gmail ส่วนตัว (ข้อ 9)
- [ ] `APP_URL` และ `ALLOWED_ORIGIN` เป็นที่อยู่จริง ไม่มี localhost
- [ ] เปลี่ยนรหัสผ่านบัญชี Admin ให้ยาวและไม่ซ้ำ
- [ ] ลบบัญชีและใบสมัครที่ใช้ทดสอบ (เมนู **Data management**)
- [ ] เปิดเครื่อง AI ให้ทำงานตลอดเวลา หรือย้ายไปเซิร์ฟเวอร์ที่เปิดตลอด

---

## แก้ปัญหาที่พบบ่อย

| อาการ | สาเหตุ | แก้ |
|---|---|---|
| สมัครแล้วไม่ได้อีเมลยืนยัน | ยังไม่ตั้ง SMTP ใน Authentication | ทำข้อ 9 (ก) |
| ล็อกอินไม่ได้ "Email not confirmed" | ยังไม่กดลิงก์ยืนยัน | ที่ Authentication → Users กดยืนยันให้ หรือสร้างใหม่แบบติ๊ก Auto Confirm |
| จ่ายเงินแล้วขึ้น "Could not reach the payment provider" | `OMISE_SECRET_KEY` ผิดหรือมีตัวอักษรแปลก | ลบแล้วเพิ่มใหม่ ดู Logs ของฟังก์ชัน `create-charge` |
| จ่ายแล้วสถานะไม่เปลี่ยน | Webhook ยังไม่ตั้ง หรือ Verify JWT ของ `payment-webhook` ยังเปิดอยู่ | ข้อ 8 และข้อ 5 |
| "Could not reach the AI service" | ที่อยู่เว็บไม่อยู่ใน `ALLOWED_ORIGIN` หรือ tunnel ปิดอยู่ | ตรวจข้อ 7.3 และเปิดข้อ 10 A3 ใหม่ |
| ติดตั้ง SQL แล้ว error เรื่องรหัสโปรเจกต์ | ยังไม่ได้แก้ `YOUR-PROJECT-REF` | ข้อ 3.3 |
| `npm` / `node` not recognized | ยังไม่ได้เปิด PowerShell ใหม่หลังติดตั้ง | ปิดแล้วเปิดใหม่ |
| หน้าเว็บขาวหลังขึ้น Netlify | ลืม build หรือวาง `dist` ผิดระดับ | `npm run build` แล้วลากโฟลเดอร์ `dist` ทั้งก้อน |

---

## ตารางสรุป: ค่าไหน ได้จากไหน ใส่ที่ไหน

| ค่า | ได้จาก | ใส่ที่ |
|---|---|---|
| Project URL, Publishable key | Supabase → Project Settings → API | `.env.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) |
| Project ref | Supabase → Project Settings → General | `supabase-schema.sql`, URL ของ Webhook |
| `pkey_test_…` / `pkey_live_…` | Omise → Settings → Keys | `.env.local` (`VITE_OMISE_PUBLIC_KEY`) แล้ว build ใหม่ |
| `skey_test_…` / `skey_live_…` | Omise → Settings → Keys | Supabase Secrets `OMISE_SECRET_KEY` |
| SMTP host/port/user/pass | ฝ่าย IT หรือผู้ให้บริการอีเมล | Supabase Secrets `SMTP_*` **และ** Authentication → SMTP Settings |
| `RESEND_API_KEY` (ทางเลือก) | resend.com → API Keys | Supabase Secrets |
| ngrok authtoken | dashboard.ngrok.com → Your Authtoken | คำสั่ง `ngrok config add-authtoken` ในเครื่อง AI |
| `OLLAMA_URL`, `OLLAMA_AUTHORIZATION` | สคริปต์ `start-ollama-tunnel.mjs` สร้างให้ | Supabase Secrets (วางทั้งไฟล์ `ollama-secrets.local.txt`) |
| `OPENAI_API_KEY` (ทางเลือก) | platform.openai.com → API keys | Supabase Secrets |
| `APP_URL`, `ALLOWED_ORIGIN` | ที่อยู่เว็บจาก Netlify | Supabase Secrets |

รายละเอียดเชิงลึกของแต่ละค่าอยู่ใน [docs/secrets-guide.md](docs/secrets-guide.md) และการสลับเครื่อง AI อยู่ใน [docs/switch-ollama-host.md](docs/switch-ollama-host.md)
