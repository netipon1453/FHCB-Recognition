// หน้าที่ของไฟล์นี้ ทำสำเนาข้อมูลจากโปรเจกต์ Supabase เก่าไปโปรเจกต์ใหม่: บัญชีผู้ใช้ ตาราง ตัวนับเลข และไฟล์
//
// Run it yourself, in the project folder:
//   npm install --no-save pg
//   node scripts/clone-project.mjs            only counts what would be copied; writes nothing
//   node scripts/clone-project.mjs --apply    copies
//
// The old project is only read. In the new project nothing is deleted or overwritten: rows and files that already exist stay as they
// are. Accounts keep their ids and passwords. The settings come from .env.clone (see .env.clone.example); it holds secrets with
// full access to both projects, so delete it when you are done. Run supabase-schema.sql on the new project first.
import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { checkSettings, disarmEmails, insertSql, orderTables, quoteTable, readEnv } from "./clone-lib.mjs";

const apply = process.argv.includes("--apply");
const BUCKETS = ["documents", "public-assets"];

const envFile = new URL("../.env.clone", import.meta.url);
if (!existsSync(envFile)) throw new Error("There is no .env.clone. Copy .env.clone.example to .env.clone and fill it in.");
const env = readEnv(readFileSync(envFile, "utf8"));
const { oldRef, newRef } = checkSettings(env);

let pg;
try {
  pg = (await import("pg")).default;
} catch {
  throw new Error("The package pg is not installed. Run: npm install --no-save pg");
}
// The certificate of the database server is always checked. If it is refused, download it from the Supabase dashboard
// (Project Settings > Database > SSL) and set DB_CA_FILE in .env.clone to its path.
const ssl = env.DB_CA_FILE ? { ca: readFileSync(env.DB_CA_FILE, "utf8") } : true;
const connect = async url => {
  const client = new pg.Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/, ""), ssl });
  await client.connect();
  return client;
};

console.log(`${apply ? "COPYING" : "DRY RUN (nothing is written)"}: ${oldRef} -> ${newRef}\n`);
const from = await connect(env.OLD_DB_URL);
const to = await connect(env.NEW_DB_URL);

const tablesOf = async client =>
  (await client.query("select schemaname || '.' || tablename as name from pg_tables where schemaname = 'public' or (schemaname = 'auth' and tablename in ('users', 'identities'))")).rows.map(row => row.name);
const columnsOf = async (client, table) => {
  const [schema, name] = table.split(".");
  const { rows } = await client.query(
    "select column_name from information_schema.columns where table_schema = $1 and table_name = $2 and is_generated = 'NEVER' order by ordinal_position",
    [schema, name],
  );
  return rows.map(row => row.column_name);
};

async function copyDatabase() {
  await from.query("begin transaction isolation level repeatable read read only");
  await to.query("begin");
  try {
    // triggers off for this transaction only: copied rows must not send e-mails, write history again or be refused by the workflow
    if (apply) await to.query("set local session_replication_role = replica");
    const target = new Set(await tablesOf(to));
    for (const table of orderTables(await tablesOf(from))) {
      if (!target.has(table)) {
        console.log(`  ${table.padEnd(38)} not in the new project, skipped`);
        continue;
      }
      let rows = (await from.query(`select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) as rows from ${quoteTable(table)} t`)).rows[0].rows;
      if (table === "public.email_outbox") rows = disarmEmails(rows);
      let added = 0;
      if (apply && rows.length) {
        const there = new Set(await columnsOf(to, table));
        const columns = (await columnsOf(from, table)).filter(column => there.has(column));
        added = (await to.query(insertSql(table, columns), [JSON.stringify(rows)])).rowCount;
      }
      console.log(`  ${table.padEnd(38)} ${String(rows.length).padStart(5)} rows${apply ? `, ${added} added, ${rows.length - added} already there` : ""}`);
    }

    // numbering goes on from the old project, so a new certificate never repeats a copied number
    const old = (await from.query("select last_value, is_called from public.certificate_number_seq")).rows[0];
    console.log(`  certificate number: last used ${old.is_called ? old.last_value : "none"}`);
    if (apply && old.is_called) {
      await to.query("select setval('public.certificate_number_seq', greatest($1::bigint, (select case when is_called then last_value else 1 end from public.certificate_number_seq)))", [old.last_value]);
    }
    await to.query(apply ? "commit" : "rollback");
  } catch (error) {
    await to.query("rollback");
    throw new Error(`The database was not changed. ${error.message}`);
  } finally {
    await from.query("rollback");
  }
}

async function listFiles(storage, bucket, prefix = "") {
  const files = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const entry of data) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id) files.push({ path, type: entry.metadata?.mimetype });
      else files.push(...(await listFiles(storage, bucket, path)));
    }
    if (data.length < 1000) return files;
  }
}

async function copyFiles() {
  const options = { auth: { persistSession: false } };
  const source = createClient(env.OLD_SUPABASE_URL, env.OLD_SERVICE_KEY, options).storage;
  const target = createClient(env.NEW_SUPABASE_URL, env.NEW_SERVICE_KEY, options).storage;
  const failed = [];
  for (const bucket of BUCKETS) {
    const files = await listFiles(source, bucket);
    let added = 0;
    let existed = 0;
    for (const file of apply ? files : []) {
      const down = await source.from(bucket).download(file.path);
      if (down.error) {
        failed.push(`${bucket}/${file.path}: ${down.error.message}`);
        continue;
      }
      const up = await target.from(bucket).upload(file.path, down.data, { contentType: file.type, upsert: false });
      if (!up.error) added++;
      else if (/exists|duplicate/i.test(up.error.message)) existed++;
      else failed.push(`${bucket}/${file.path}: ${up.error.message}`);
    }
    console.log(`  storage ${bucket.padEnd(30)} ${String(files.length).padStart(5)} files${apply ? `, ${added} added, ${existed} already there` : ""}`);
  }
  if (failed.length) {
    console.log(`\n${failed.length} file(s) were not copied. Run the script again to retry:\n  ${failed.slice(0, 20).join("\n  ")}`);
    process.exitCode = 1;
  }
}

try {
  console.log("Database");
  await copyDatabase();
  console.log("\nFiles");
  await copyFiles();
  console.log(apply ? "\nDone. Delete .env.clone now." : "\nNothing was written. Run again with --apply to copy.");
} finally {
  await from.end();
  await to.end();
}
