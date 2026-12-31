import type { MigrationInterface, QueryRunner } from "typeorm";
import { loadManifest, model } from "./ocean";
// 1: the starter's schema, adopted in place when it already exists.
export class Baseline1700000000000 implements MigrationInterface {
  name = "Baseline1700000000000";
  async up(q: QueryRunner) {
    await q.query(
      `CREATE TABLE IF NOT EXISTS dive (id varchar PRIMARY KEY, state text NOT NULL)`,
    );
    await q.query(`CREATE TABLE IF NOT EXISTS decision (
      seq serial PRIMARY KEY, dive varchar NOT NULL REFERENCES dive(id), version integer NOT NULL,
      actor varchar NOT NULL, key varchar NOT NULL, command text NOT NULL, snapshot text NOT NULL,
      "at" varchar NOT NULL, UNIQUE(dive,version), UNIQUE(dive,key))`);
  }
  async down(q: QueryRunner) {
    await q.query(`DROP TABLE decision`);
    await q.query(`DROP TABLE dive`);
  }
}
// 2: freeze opening data per dive, keep the response for replay, protect the journal.
export class FrozenDives1700000000001 implements MigrationInterface {
  name = "FrozenDives1700000000001";
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE dive ADD version integer NOT NULL DEFAULT 0, ADD scenario varchar NOT NULL DEFAULT 'mission',
      ADD manifest text, ADD model text, ADD opened varchar NOT NULL DEFAULT ''`);
    await q.query(`ALTER TABLE decision ADD "manifestRevision" varchar NOT NULL DEFAULT '', ADD "modelRevision" varchar NOT NULL DEFAULT '',
      ADD request varchar NOT NULL DEFAULT '', ADD response text`);
    await q.query(
      `UPDATE dive SET version = (state::json->>'version')::int, manifest = $1, model = $2, opened = 'legacy'`,
      [
        JSON.stringify(loadManifest()),
        JSON.stringify({ ...model, note: "backfilled for a pre-upgrade dive" }),
      ],
    );
    await q.query(
      `UPDATE decision SET "manifestRevision" = 'legacy', "modelRevision" = 'legacy'`,
    );
    await q.query(`ALTER TABLE dive ALTER manifest SET NOT NULL, ALTER model SET NOT NULL,
      ADD CONSTRAINT dive_name CHECK (id ~ '^[a-z0-9-]{1,40}$'), ADD CONSTRAINT dive_version CHECK (version >= 1)`);
    await q.query(`ALTER TABLE decision ADD CONSTRAINT decision_version CHECK (version >= 1),
      ADD CONSTRAINT decision_actor CHECK (actor IN ('pilot','relay','scientist'))`);
    await q.query(`CREATE FUNCTION nereid_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      RAISE EXCEPTION 'historical evidence is immutable'; END $$`);
    await q.query(
      `CREATE TRIGGER journal_immutable BEFORE UPDATE OR DELETE ON decision FOR EACH ROW EXECUTE FUNCTION nereid_guard()`,
    );
    await q.query(`CREATE TRIGGER published_immutable BEFORE UPDATE ON dive FOR EACH ROW
      WHEN (OLD.state::json->>'phase' = 'Published') EXECUTE FUNCTION nereid_guard()`);
  }
  async down(q: QueryRunner) {
    await q.query(`DROP TRIGGER published_immutable ON dive`);
    await q.query(`DROP TRIGGER journal_immutable ON decision`);
    await q.query(`DROP FUNCTION nereid_guard()`);
    await q.query(
      `ALTER TABLE decision DROP COLUMN response, DROP COLUMN request, DROP COLUMN "modelRevision", DROP COLUMN "manifestRevision", DROP CONSTRAINT decision_version, DROP CONSTRAINT decision_actor`,
    );
    await q.query(
      `ALTER TABLE dive DROP CONSTRAINT dive_name, DROP CONSTRAINT dive_version, DROP COLUMN opened, DROP COLUMN model, DROP COLUMN manifest, DROP COLUMN scenario, DROP COLUMN version`,
    );
  }
}
