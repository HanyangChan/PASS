import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../mobile/package.json', import.meta.url));
const { PGlite } = require('@electric-sql/pglite');
const alice = '00000000-0000-4000-8000-000000000001';
const bob = '00000000-0000-4000-8000-000000000002';
const conversation = '00000000-0000-4000-8000-000000000003';
const migration = readFileSync(new URL('../migrations/202610100001_initial_pass.sql', import.meta.url), 'utf8');
const catalogMigration = readFileSync(new URL('../migrations/202610140001_amazon_catalog.sql', import.meta.url), 'utf8');
async function setup(t) {
  const db = new PGlite(); t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
    insert into auth.users values ('${alice}'), ('${bob}');`);
  await db.exec(migration); await db.exec(catalogMigration);
  await db.exec(`insert into public.conversations(id,user_id,title) values ('${conversation}','${alice}','private');
    insert into public.messages(conversation_id,user_id,role,content) values ('${conversation}','${alice}','user','private message');
    insert into public.gift_records(user_id,kind,gift_key,snapshot) values ('${alice}','saved','demo','{}');
    insert into public.products(id,name,category,price_krw,is_active) values ('visible','tea','tea',1000,true),('hidden','draft','tea',2000,false);`);
  return db;
}
async function asUser(db, user) {
  await db.exec('reset role; set role authenticated;');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
}
test('owners can read their data while other users cannot read, update or delete it', async t => {
  const db = await setup(t); await asUser(db, alice);
  for (const table of ['conversations','messages','gift_records']) assert.equal((await db.query(`select * from public.${table}`)).rows.length, 1);
  await asUser(db, bob);
  for (const table of ['conversations','messages','gift_records']) {
    assert.equal((await db.query(`select * from public.${table}`)).rows.length, 0);
    assert.equal((await db.query(`delete from public.${table} returning id`)).rows.length, 0);
  }
  assert.equal((await db.query("update public.conversations set title='stolen' returning id")).rows.length, 0);
  await asUser(db, alice);
  assert.equal((await db.query('select title from public.conversations')).rows[0].title, 'private');
});
test('spoofed owners and messages attached to another owner conversation are rejected', async t => {
  const db = await setup(t); await asUser(db, bob);
  await assert.rejects(db.query('insert into public.conversations(user_id) values ($1)', [alice]), /row-level security/);
  await assert.rejects(db.query('insert into public.messages(conversation_id,user_id,role,content) values ($1,$2,\'user\',\'attack\')', [conversation,bob]), /foreign key/);
  await assert.rejects(db.query("insert into public.gift_records(user_id,kind,gift_key,snapshot) values ($1,'saved','attack','{}')", [alice]), /row-level security/);
  await asUser(db, alice);
  await assert.rejects(db.query('update public.conversations set user_id=$1', [bob]), /row-level security/);
});
test('guests can read active products but cannot access personal data or alter prices', async t => {
  const db = await setup(t); await db.exec('set role anon;');
  assert.deepEqual((await db.query('select id from public.products')).rows, [{id:'visible'}]);
  for (const table of ['conversations','messages','gift_records']) await assert.rejects(db.query(`select * from public.${table}`), /permission denied/);
  await assert.rejects(db.query('update public.products set price_krw=0'), /permission denied/);
});
test('owner writes and deletes work; deleting conversations cascades only their messages', async t => {
  const db = await setup(t); await asUser(db, bob);
  await db.query('insert into public.conversations(user_id,title) values ($1,\'bob\')',[bob]);
  await db.query("insert into public.gift_records(user_id,kind,gift_key,snapshot) values ($1,'prepared','gift','{}')",[bob]);
  await asUser(db, alice);
  await db.query('delete from public.conversations where id=$1',[conversation]);
  assert.equal((await db.query('select * from public.messages')).rows.length,0);
  await asUser(db,bob);
  assert.equal((await db.query('select * from public.conversations')).rows.length,1);
  assert.equal((await db.query('select * from public.gift_records')).rows.length,1);
});
test('catalog columns are public for active products only and stay read-only for app roles', async t => {
  const db = await setup(t);
  await db.exec(`update public.products set image_url='https://m.media-amazon.com/x.jpg', allergens='{우유}', demo_fields='{stock}', rating=4.5 where id='visible'`);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`reset role; set role ${role};`);
    const rows = (await db.query('select id, image_url, allergens, demo_fields from public.products')).rows;
    assert.deepEqual(rows.map(r => r.id), ['visible']);
    assert.deepEqual(rows[0].allergens, ['우유']);
    await assert.rejects(db.query("update public.products set price_krw=1 where id='visible'"));
  }
  await db.exec('reset role;');
  await assert.rejects(db.exec("update public.products set packaging='fancy' where id='visible'"));
  await assert.rejects(db.exec("update public.products set image_url='http://insecure' where id='visible'"));
});

const recipientMigration = readFileSync(new URL('../migrations/202612010001_recipient_memory.sql', import.meta.url), 'utf8');

async function memorySetup(t) {
  const db = await setup(t);
  await db.exec(recipientMigration);
  await asUser(db, alice);
  const { rows: [{ id }] } = await db.query("insert into public.person(user_id,name,relation) values ($1,'어머니','부모님') returning id", [alice]);
  return { db, person: id };
}

const insertMemory = (db, owner, person, kind = 'preference', source = 'stated_by_giver', alpha = 3, beta = 2, polarity = 1) =>
  db.query("insert into public.memory_fact(user_id,person_id,kind,value,source_type,alpha,beta,polarity) values ($1,$2,$3,'category:flower',$4,$5,$6,$7) returning id", [owner, person, kind, source, alpha, beta, polarity]);
const insertGift = (db, owner, person, outcome = 'unknown') =>
  db.query("insert into public.gift_event(user_id,person_id,product_id,snapshot,given_on,outcome) values ($1,$2,'gift','{}','2026-12-01',$3)", [owner, person, outcome]);

test('people, facts and gift events are isolated by owner and inaccessible to guests', async t => {
  const { db, person } = await memorySetup(t);
  await insertMemory(db, alice, person);
  await insertGift(db, alice, person);
  const tables = [['person', 'name'], ['memory_fact', 'value'], ['gift_event', 'occasion']];
  for (const [table] of tables) assert.equal((await db.query(`select id from public.${table}`)).rows.length, 1);
  await asUser(db, bob);
  for (const [table, field] of tables) {
    assert.equal((await db.query(`select id from public.${table}`)).rows.length, 0);
    assert.equal((await db.query(`update public.${table} set ${field}='바뀜' returning id`)).rows.length, 0);
    assert.equal((await db.query(`delete from public.${table} returning id`)).rows.length, 0);
  }
  await assert.rejects(insertMemory(db, alice, person), /row-level security/);
  await assert.rejects(db.query("insert into public.memory_fact(user_id,person_id,kind,value,source_type,alpha,beta,polarity) values ($1,$2,'preference','category:food','stated_by_giver',3,2,1)", [bob, person]), /foreign key/);
  await assert.rejects(insertGift(db, bob, person), /foreign key/);
  await db.exec('reset role; set role anon;');
  for (const [table] of tables) await assert.rejects(db.query(`select id from public.${table}`), /permission denied/);
});

test('recipient facts enforce valid evidence and one active fact per value', async t => {
  const { db, person } = await memorySetup(t);
  await assert.rejects(db.query("insert into public.person(user_id,name,relation) values ($1,'친구','bad')", [alice]), /check constraint/);
  await assert.rejects(insertMemory(db, alice, person, 'bad'), /check constraint/);
  await assert.rejects(insertMemory(db, alice, person, 'preference', 'bad'), /check constraint/);
  await assert.rejects(insertMemory(db, alice, person, 'preference', 'stated_by_giver', 0), /check constraint/);
  await assert.rejects(insertMemory(db, alice, person, 'preference', 'stated_by_giver', 3, 0), /check constraint/);
  await assert.rejects(insertMemory(db, alice, person, 'preference', 'stated_by_giver', 3, 2, 0), /check constraint/);
  await assert.rejects(insertGift(db, alice, person, 'bad'), /check constraint/);
  await insertMemory(db, alice, person);
  await assert.rejects(insertMemory(db, alice, person), /duplicate key/);
  await db.query('update public.memory_fact set valid_to=now() where person_id=$1', [person]);
  await insertMemory(db, alice, person);
  assert.equal((await db.query('select id from public.memory_fact')).rows.length, 2);
});

test('superseding facts preserve history and deleting people removes their facts and gift events', async t => {
  const { db, person } = await memorySetup(t);
  const { rows: [{ id: old }] } = await insertMemory(db, alice, person);
  const replacement = '00000000-0000-4000-8000-000000000004';
  await db.transaction(async tx => {
    await tx.query('update public.memory_fact set valid_to=now(), superseded_by=$1 where id=$2', [replacement, old]);
    await tx.query("insert into public.memory_fact(id,user_id,person_id,kind,value,source_type,alpha,beta,polarity) values ($1,$2,$3,'preference','category:flower','stated_by_giver',3,2,-1)", [replacement, alice, person]);
  });
  assert.deepEqual((await db.query('select superseded_by from public.memory_fact where id=$1', [old])).rows, [{ superseded_by: replacement }]);
  await db.query('delete from public.memory_fact where id=$1', [replacement]);
  assert.deepEqual((await db.query('select superseded_by from public.memory_fact where id=$1', [old])).rows, [{ superseded_by: null }]);
  await insertGift(db, alice, person);
  await db.query('delete from public.person where id=$1', [person]);
  for (const table of ['memory_fact', 'gift_event']) assert.equal((await db.query(`select id from public.${table}`)).rows.length, 0);
});
