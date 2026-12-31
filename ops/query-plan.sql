-- psql -f ops/query-plan.sql on a disposable database: 200,000 journal rows over 10,000 dives
CREATE SCHEMA plan; SET search_path = plan;
CREATE TABLE decision (seq serial PRIMARY KEY, dive varchar NOT NULL, version integer NOT NULL, key varchar NOT NULL, snapshot text NOT NULL);
INSERT INTO decision(dive, version, key, snapshot) SELECT 'dive-' || d, v, 'k' || v, repeat('x', 600) FROM generate_series(1,10000) d, generate_series(1,20) v;
ANALYZE decision;
\echo WITHOUT INDEX
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM decision WHERE dive='dive-5000' ORDER BY version;
EXPLAIN (ANALYZE) INSERT INTO decision(dive, version, key, snapshot) SELECT 'a-' || g, 1, 'k', repeat('x',600) FROM generate_series(1,5000) g;
CREATE UNIQUE INDEX decision_dive_version ON decision(dive, version); ANALYZE decision;
\echo WITH (dive, version)
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM decision WHERE dive='dive-5000' ORDER BY version;
EXPLAIN (ANALYZE) INSERT INTO decision(dive, version, key, snapshot) SELECT 'b-' || g, 1, 'k', repeat('x',600) FROM generate_series(1,5000) g;
CREATE UNIQUE INDEX decision_dive_key ON decision(dive, key);
\echo INSERT COST WITH BOTH UNIQUE INDEXES
EXPLAIN (ANALYZE) INSERT INTO decision(dive, version, key, snapshot) SELECT 'c-' || g, 1, 'k', repeat('x',600) FROM generate_series(1,5000) g;
SELECT pg_size_pretty(pg_relation_size('decision')) AS table, pg_size_pretty(pg_relation_size('decision_dive_version')) AS history_index;
DROP SCHEMA plan CASCADE;
