-- Per-account runtime references; never store provider credentials or prompts.
CREATE TABLE IF NOT EXISTS platform_model_profiles (
 scope TEXT PRIMARY KEY,
 revision INTEGER NOT NULL CHECK(revision >= 1 AND revision <= 9007199254740991),
 payload TEXT NOT NULL CHECK(length(payload) <= 16384),
 updated TEXT NOT NULL
);
