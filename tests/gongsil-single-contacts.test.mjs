import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { handleCollectorApi } from "../cloudflare/src/collector-api.js";

test("single Gongsil contact import is scoped to the exact selected advert and adds only new numbers", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(readFileSync("cloudflare/migrations/0001_initial.sql", "utf8"));
  db.exec(`ALTER TABLE listing_sources ADD COLUMN trade_type TEXT DEFAULT 'lease';
    ALTER TABLE listings ADD COLUMN trade_type TEXT DEFAULT 'lease';
    ALTER TABLE listings ADD COLUMN contacts_json TEXT DEFAULT '[]';
    CREATE TABLE listing_data_quality_holds(listing_id TEXT,state TEXT,blocks_publication INTEGER);
    INSERT INTO listings(id,property_id,title,address,room,trade_type) VALUES
      ('l1','P1','테스트','테스트동 1','2층','lease'),('l2','P2','테스트','테스트동 1','2층','sale');
    INSERT INTO listing_sources(id,listing_id,source,source_listing_id,trade_type,raw_json,updated_at) VALUES
      ('s1','l1','공실박스','22','lease','{"detail":{"bidx":11,"bfidx":22,"adidx":33}}','old'),
      ('s2','l2','공실박스','22::sale','sale','{"detail":{"bidx":11,"bfidx":22,"adidx":33}}','old');
    INSERT INTO listing_contacts(id,listing_id,source_id,role,phone,normalized_phone) VALUES
      ('original','l1','s1','주인','010-0000-0001','01000000001');
    UPDATE listings SET contacts_json='[{"role":"세","phone":"010-0000-0003","removedTenantV255":true}]' WHERE id='l1';`);
  let beforeBatch;
  const prepare = (sql, args = []) => {
    const parameters = [];
    const compiled = sql.replace(/\?(\d+)/g, (_, number) => { parameters.push(args[Number(number) - 1]); return "?"; });
    const values = parameters.length ? parameters : args;
    return {
      bind(...bound) { return prepare(sql, bound); },
      async all() { return { results: db.prepare(compiled).all(...values) }; },
      async run() { return { meta: { changes: Number(db.prepare(compiled).run(...values).changes) } }; }
    };
  };
  const env = { COLLECTOR_ACCESS_KEY: "test-key", DB: {
    prepare, async batch(statements) {
      beforeBatch?.();
      db.exec("BEGIN");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.run());
        db.exec("COMMIT");
        return results;
      } catch (error) { db.exec("ROLLBACK"); throw error; }
    }
  } };
  const advert = { buildingId: "11", advertId: "22", advertiserId: "33" };
  async function post(body, origin = "https://map.gongsilbox.com") {
    const response = await handleCollectorApi(new Request("https://js-map.com/api/collector", {
      method: "POST", headers: { origin, "content-type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ collectorKey: "test-key", action: "gongsilSingleContacts", ...body })
    }), env);
    return { status: response.status, data: await response.json() };
  }
  assert.equal((await post({ advert }, "https://fin.land.naver.com")).status, 403);
  assert.deepEqual((await post({ advert: { ...advert, advertiserId: "99" } })).data.matches, []);
  const preview = await post({ advert });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data.matches.map((entry) => entry.propertyId).sort(), ["P1", "P2"]);
  assert.equal(JSON.stringify(preview.data).includes("010"), false);
  const selection = preview.data.matches.find((entry) => entry.propertyId === "P1");
  const contacts = [{ role: "주인", phone: "010-0000-0001" }, { role: "관리업체", phone: "042-000-0002" }, { role: "세입자", phone: "010-0000-0003" }];
  assert.equal((await post({ advert, selection, contacts: [{ role: "임대인", phone: "12345" }] })).status, 400);
  beforeBatch = () => db.exec("UPDATE listing_sources SET active=0 WHERE id='s1'");
  assert.equal((await post({ advert, selection, contacts })).status, 409);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM listing_contacts").get().n, 1);
  beforeBatch = null;
  db.exec("UPDATE listing_sources SET active=1 WHERE id='s1'");
  const saved = await post({ advert, selection, contacts });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.added, 1);
  assert.equal(saved.data.propertyId, "P1");
  const next = (await post({ advert })).data.matches.find((entry) => entry.propertyId === "P1");
  assert.equal((await post({ advert, selection: next, contacts })).data.added, 0);
  assert.deepEqual(db.prepare("SELECT source_id, normalized_phone AS phone FROM listing_contacts ORDER BY rowid").all()
    .map(row => [row.source_id, row.phone]), [["s1","01000000001"],["s1","0420000002"]]);
  assert.equal(db.prepare("SELECT updated_at FROM listing_sources WHERE id='s2'").get().updated_at, "old");
});
