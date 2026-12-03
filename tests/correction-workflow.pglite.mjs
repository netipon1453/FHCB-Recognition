import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const {PGlite}=await import(pathToFileURL(process.env.FHCB_PGLITE_PATH).href);
const normal=s=>s.replace(/\r\n/g,'\n');
const schema=normal(fs.readFileSync('supabase-schema.sql','utf8'));
const migration=normal(fs.readFileSync('supabase/migrations/20261203034000_fhcb_correction_scope.sql','utf8'));
assert.ok(schema.trimEnd().endsWith(migration.trimEnd()));
const db=new PGlite();
const id=d=>d.repeat(8)+'-'+d.repeat(4)+'-'+d.repeat(4)+'-'+d.repeat(4)+'-'+d.repeat(12);
const [uid,admin,other,app,full,legacy,draft]=['1','2','3','4','5','6','7'].map(id);
const one=async(q,args=[]) => (await db.query(q,args)).rows[0];
function actual(name) {
  const start=schema.indexOf('create or replace function public.'+name+'(');
  assert.ok(start>=0,name);
  return schema.slice(start,schema.indexOf('\n$$;',start)+4);
}
await db.exec(String.raw`
create schema auth;
create schema storage;
create role authenticated;
create role anon;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
grant usage on schema auth,storage to authenticated;
create table public.fhcb_applications (
  id uuid primary key, user_id uuid not null, status text not null,
  form1 jsonb, form2 jsonb, form3 jsonb, form4 jsonb, form5 jsonb, form6 jsonb,
  application_code text, current_step int, review_note text, reviewed_by uuid, reviewed_at timestamptz,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.payments (application_id uuid,status text);
create table public.application_form_reviews (application_id uuid,status text);
create table public.application_events (id uuid default gen_random_uuid(),application_id uuid,to_status text,created_at timestamptz default now());
create table public.application_reports (
 id uuid default gen_random_uuid(), application_id uuid, title text, summary text, items jsonb, correction_event_id uuid, verification jsonb,
 status text default 'draft', sent_at timestamptz, updated_at timestamptz, signature jsonb, source text default 'manual'
);
create table storage.objects (bucket_id text, name text, created_at timestamptz default now(), primary key (bucket_id,name));
create function public.is_admin() returns boolean language sql stable as $$ select auth.uid() = '22222222-2222-2222-2222-222222222222'::uuid $$;
create function public.ai_check_passed(uuid) returns boolean language sql stable as $$ select false $$;
create function public.ai_check_current(uuid) returns boolean language sql stable as $$ select false $$;
create function public.status_move_allowed(text,text) returns boolean language sql stable as $$ select true $$;
create function public.test_log_status() returns trigger language plpgsql security definer as $$
begin
  if new.status is distinct from old.status then
    insert into public.application_events(application_id,to_status) values(new.id,new.status);
  end if;
  return new;
end $$;
create trigger test_log_status after update on public.fhcb_applications for each row execute function public.test_log_status();
grant select, insert, update on public.fhcb_applications, public.application_reports, public.application_events to authenticated;
grant select, insert, update on storage.objects to authenticated;
alter table public.fhcb_applications enable row level security;
create policy fixture_owner on public.fhcb_applications for all to authenticated
  using (auth.uid()=user_id or public.is_admin()) with check (auth.uid()=user_id or public.is_admin());
alter table storage.objects enable row level security;
create policy fixture_documents on storage.objects for all to authenticated using (true) with check (true);
`);
for(const name of ['guard_application_write','return_application_for_correction','current_correction_items']) await db.exec(actual(name));
await db.exec('create trigger guard_application_write before insert or update on public.fhcb_applications for each row execute function public.guard_application_write()');
for (const [key,status] of [[app,'submitted'],[full,'submitted'],[legacy,'needs_correction'],[draft,'draft']]) {
  await db.query('insert into public.fhcb_applications(id,user_id,status,form1,form2) values($1,$2,$3,$4,$5)',[key,uid,status,'{"name":"before"}','{"note":"retain"}']);
}
await db.exec("insert into public.payments select id,'successful' from public.fhcb_applications where status <> 'draft'; insert into public.application_form_reviews select a.id,'issue' from public.fhcb_applications a cross join generate_series(1,6) where a.status = 'submitted'");
await db.query("with e as (insert into public.application_events(application_id,to_status) values($1,'needs_correction') returning id) insert into public.application_reports(application_id,title,status,sent_at,items,correction_event_id) select $1,'Corrections required','sent',now(),$2,id from e",[legacy,'[{"form":"form1"}]']);
await db.exec(migration);
await db.exec(migration);
async function acting(as) {
  await db.exec('set role authenticated');
  await db.query("select set_config('test.uid',$1,false)",[as]);
}
await acting(admin);
const send=(key,items)=>one("select public.return_application_for_correction($1,'submitted','Synthetic review',$2,null) report",[key,JSON.stringify(items)]);
assert.ok((await send(app,[{form:'form1'},{field:'registration-certificate'}])).report);
assert.ok((await send(full,[{form:'all'},{field:'registration-certificate'}])).report);
await acting(uid);
const progress=async(key)=>(await one('select public.correction_progress($1) progress',[key])).progress;
assert.deepEqual((await progress(app)).missing,['Form 1','registration-certificate']);
await acting(other);
assert.equal(await progress(app),null);
await acting(uid);
const resubmit=key=>db.query('select public.resubmit_application($1)',[key]);
await assert.rejects(resubmit(app),/outstanding corrections/);
await assert.rejects(resubmit(full),/at least one saved change/);
const untouched=await one("select form2,status from public.fhcb_applications where id=$1",[app]);
assert.equal(untouched.status,'needs_correction');
assert.equal(untouched.form2.note,'retain');
const mutate=(key,form,data)=>db.query("update public.fhcb_applications set "+form+"=$2::jsonb where id=$1",[key,JSON.stringify(data)]);
await assert.rejects(mutate(app,'form2',{note:'not requested'}),/not returned for correction/);
await mutate(app,'form1',{name:'Corrected'});
assert.deepEqual((await progress(app)).forms,['form1']);
const file=uid+'/'+app+'/form2/registration-certificate/version2.pdf';
const wrongSlot=uid+'/'+app+'/form2/unrequested/sample.pdf';
await assert.rejects(db.query("insert into storage.objects(bucket_id,name) values('documents',$1)",[wrongSlot]),/row-level security/);
await db.query("insert into storage.objects(bucket_id,name) values('documents',$1)",[file]);
await mutate(app,'form2',{note:'retain',uploads:[{field:'registration-certificate',path:file,name:'Replacement PDF'}]});
assert.deepEqual((await progress(app)).documents,['registration-certificate']);
await resubmit(app);
assert.equal((await one('select status from public.fhcb_applications where id=$1',[app])).status,'submitted');
await mutate(full,'form3',{name:'Revised'});
await resubmit(full);
assert.equal((await one('select status from public.fhcb_applications where id=$1',[full])).status,'submitted');
assert.equal((await progress(legacy)).legacy,true);
await resubmit(legacy);
await mutate(draft,'form2',{name:'Draft change'});
await acting(other);
assert.equal(await progress(draft),null);
await db.exec("reset role");
assert.equal((await one("select count(*)::int n from public.fhcb_correction_baselines")).n,0);
await db.close();
console.log('Correction workflow checks passed against isolated PostgreSQL (PGlite).');
