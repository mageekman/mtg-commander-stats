// Isolated database checks; no live project access.
const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{const db=new PGlite();try{
const defaults=fs.readFileSync('supabase/migrations/20261205231950_new_account_public_defaults.sql','utf8'),keys=[...defaults.matchAll(/alter column (\w+) set default/g)].map(m=>m[1]);
const owner='00000000-0000-4000-8000-000000000001',fresh='00000000-0000-4000-8000-000000000002',legacy='00000000-0000-4000-8000-000000000011',pub='00000000-0000-4000-8000-000000000012',priv='00000000-0000-4000-8000-000000000013';
await db.exec(`create role authenticated;create role anon;create schema auth;create schema private;grant usage on schema private,auth to authenticated;create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table profiles(id uuid primary key,handle text,display_name text,deck_settings jsonb default '{"record":true}',ledger_settings jsonb default '{"enable_stat_games":false}',ledger_stat_updates text[] default '{}',${keys.map(k=>k+' boolean default false').join(',')});
create table decks(id uuid primary key,owner_id uuid,name text,commander text,decklist text,decklist_url text,bracket_level int,theme text,archived_at timestamptz,notes text);
create table personal_games(owner_id uuid,deck_id uuid,won boolean,notes text);
insert into profiles(id,handle,display_name) values('${owner}','old','Old');insert into decks(id,owner_id,name,notes) values('${legacy}','${owner}','Legacy','secret');
create function private.connected_friend_deck(uuid,uuid) returns jsonb language sql stable security definer set search_path='' as $$select jsonb_build_object('commander',d.commander,'owner_handle','old') from public.decks d where d.id=$1 and d.archived_at is null$$;
alter table decks enable row level security;grant select,update on decks to authenticated;create policy owner_only on decks to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());`);
await db.exec(defaults);await db.exec(fs.readFileSync('supabase/migrations/20261205232234_per_deck_visibility.sql','utf8'));
const old=(await db.query(`select * from profiles where id='${owner}'`)).rows[0];for(const k of keys)assert.equal(old[k],false,k+' preserved');assert.deepEqual(old.ledger_settings,{enable_stat_games:false});assert.deepEqual(old.ledger_stat_updates,[]);
await db.exec(`insert into profiles(id,handle,display_name) values('${fresh}','new','New');insert into decks(id,owner_id,name,commander,decklist,notes) values('${pub}','${fresh}','Public deck','Captain America','1 Sol Ring','never expose');insert into decks(id,owner_id,is_public) values('${priv}','${fresh}',false);insert into personal_games values('${fresh}','${pub}',true,'secret game'),('${fresh}','${pub}',false,'secret game'),('${owner}','${pub}',true,'wrong owner');`);
const signup=(await db.query(`select * from profiles where id='${fresh}'`)).rows[0];for(const k of keys)assert.equal(signup[k],true,k+' new default');assert.deepEqual(signup.ledger_stat_updates,[]);
assert.equal((await db.query(`select is_public from decks where id='${legacy}'`)).rows[0].is_public,null);
await db.exec(`insert into decks(id,owner_id) values('00000000-0000-4000-8000-000000000014','${owner}')`);assert.equal((await db.query("select is_public from decks where id='00000000-0000-4000-8000-000000000014'")).rows[0].is_public,false,'existing private profile new decks remain private');
await db.exec(`set role authenticated;set request.jwt.claim.sub='${owner}';`);
const get=async id=>(await db.query(`select get_public_deck('${id}') as value`)).rows[0].value;
assert.equal(await get(legacy),null);assert.equal(await get(priv),null);const visible=await get(pub);assert.equal(visible.decklist,'1 Sol Ring');assert.deepEqual(visible.record,{games:2,wins:1});assert.equal(visible.notes,undefined);assert.ok(!JSON.stringify(visible).includes('secret'));assert.equal((await db.query(`select * from decks where id='${pub}'`)).rows.length,0);assert.equal((await db.query(`update decks set is_public=false where id='${pub}' returning id`)).rows.length,0);
assert.notEqual((await db.query(`select private.connected_friend_deck('${legacy}',null) as value`)).rows[0].value,null);assert.equal((await db.query(`select private.connected_friend_deck('${priv}',null) as value`)).rows[0].value,null);
await db.exec(`reset role;update profiles set deck_settings='{"record":false}' where id='${fresh}';set role authenticated;`);assert.equal((await get(pub)).record,null);
await db.exec(`reset role;update decks set is_public=false where id='${pub}';set role authenticated;`);assert.equal(await get(pub),null);
await db.exec(`set request.jwt.claim.sub='';`);await assert.rejects(()=>get(pub),/Sign in/);await db.exec('reset role;set role anon');await assert.rejects(()=>get(pub),/permission denied/);
console.log('PASS new-account defaults, preserved privacy/preferences/notices, legacy access, explicit deck visibility, sanitized public reads, hidden record, owner isolation, revocation and anonymous denial');
}finally{await db.close()}})().catch(e=>{console.error(e);process.exitCode=1});
