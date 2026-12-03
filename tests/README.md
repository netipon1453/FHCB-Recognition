# เทสต์ของระบบ FHCB Recognition

ใช้ตัวรันเทสต์ในตัวของ Node (`node:test`) ไม่ต้องติดตั้งแพ็กเกจเพิ่ม (ต้องใช้ Node เวอร์ชันที่รองรับ `node:module` `stripTypeScriptTypes` เช่น Node 22.13 ขึ้นไป)

## เทสต์ที่รันได้ทุกครั้ง (ไม่ใช้เครือข่าย ไม่ต่อฐานข้อมูล)

```bash
npm test
```

| ไฟล์ | ทดสอบอะไร |
|---|---|
| `fees.test.js` | สูตรค่าธรรมเนียม (`src/lib/fees.js`): ค่า scope, Europe-wide, ค่า auditor ทุกระดับ, ค่าที่ผิดปกติ และเงื่อนไขความครบของ Form 6 |
| `fees-parity.test.js` | โหลดสูตรจริงจาก `supabase/functions/create-charge/index.ts` มาเทียบกับสูตรในหน้าเว็บด้วยใบสมัครที่สุ่มสร้าง 5,000 ชุด ถ้าสองที่ไม่ตรงกัน เทสต์จะล้ม |

**แก้สูตรค่าธรรมเนียมเมื่อไร ต้องแก้ทั้งสองที่** (`src/lib/fees.js` และ `create-charge/index.ts`) แล้วรัน `npm test` ถ้าเทสต์ `fees-parity` ล้ม แปลว่าสองที่ไม่ตรงกัน

## เทสต์สิทธิ์ของฐานข้อมูลจริง (RLS และ Storage)

ต่อโปรเจกต์ Supabase จริงตามที่ระบุใน `src/lib/config.js` จึง**ปิดไว้ตามค่าเริ่มต้น** เปิดด้วยตัวแปรสภาพแวดล้อม:

```bash
RLS_TEST=1 RLS_TEST_PASSWORD='...' RLS_TEST_EMAIL_A='a@example.com' RLS_TEST_EMAIL_B='b@example.com' npm run test:rls
```

- ใช้บัญชีผู้สมัครสำหรับทดสอบ **สองบัญชีที่ไม่ใช่แอดมินและไม่ใช่ของคนจริง** บัญชีที่ยังไม่มีจะถูกสร้างให้ในครั้งแรก (ถ้าเปิด Confirm email ไว้ ต้องใช้บัญชีที่ยืนยันไว้ก่อนแล้ว)
- รหัสผ่านส่งผ่านตัวแปรสภาพแวดล้อมเท่านั้น ห้ามเขียนลงไฟล์ในโปรเจกต์
- แต่ละครั้งที่รันใช้ใบสมัคร draft และไฟล์เดิมของบัญชี A ซ้ำ ข้อมูลทดสอบจึงไม่เพิ่มขึ้นเรื่อย ๆ
- ผู้สมัครลบข้อมูลของตัวเองไม่ได้ ถ้าต้องล้างข้อมูลทดสอบ ให้ทำใน Supabase Dashboard

สิ่งที่ตรวจ: เจ้าของแก้ draft ได้แต่เปลี่ยนสถานะเองไม่ได้ / ผู้สมัครคนอื่นอ่านแก้ลบไม่ได้ / เขียนรายการจ่ายเงินและเพิ่มตัวเองเป็นแอดมินไม่ได้ / ตารางของสภาไม่เห็นข้อมูล / ฟังก์ชันของสภาปฏิเสธผู้สมัคร / ผู้ที่ไม่ล็อกอินอ่านไม่ได้ / ไฟล์ใน Storage แยกตามเจ้าของ จำกัดชนิดไฟล์ และมีลิงก์ชั่วคราว

ยังไม่ครอบคลุม (ต้องมีบัญชีแอดมินทดสอบ): สิ่งที่แอดมินทำได้และทำไม่ได้, การเปลี่ยนสถานะโดยสภา, ใบสมัครที่ส่งแล้วถูกล็อกการแก้ไขและอัปโหลด (ต้องผ่านการจ่ายเงินจริงในโหมดทดสอบก่อน)

## Correction workflow: offline PostgreSQL integration test

`correction-workflow.pglite.mjs` executes the project correction migration and selected existing database functions in an empty, in-memory PostgreSQL instance. It uses synthetic roles, applications, storage metadata, and payment status only. It does not connect to Supabase, send mail, upload real files, or call Omise.

Install `@electric-sql/pglite@0.6.1` outside this checkout, then set `FHCB_PGLITE_PATH` to the installed package's `dist/index.js` (absolute path). From the project root run:

```text
node tests/correction-workflow.pglite.mjs
```

The migration is also included at the end of `supabase-schema.sql` for fresh installations. For an existing deployment, apply just the correction-scope migration to staging and check the browser flow with two synthetic roles before deploying. Exercise a requested answer, a requested file, partial completion, and a full revision. Pre-existing rounds have no trustworthy before-image; their answer changes are grandfathered, but requested documents still require actual attachment references. The restriction on editing outside the requested scope applies to them too.
