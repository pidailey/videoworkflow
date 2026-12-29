-- Opaque high-water marks for verified generic run instances.
-- Preserve inactive marks to prevent replay if an old instance reappears.
CREATE TABLE IF NOT EXISTS generic_notice_runs (
 instance TEXT PRIMARY KEY CHECK(length(instance)=64),
 revision INTEGER NOT NULL CHECK(revision BETWEEN 1 AND 1000),
 digest TEXT NOT NULL CHECK(length(digest)=64),
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 updated TEXT NOT NULL
);
