-- Social sign-in was removed in 060387e; apply only after verifying both
-- retired tables are empty. Earlier migrations remain immutable.
DROP TABLE IF EXISTS portal_oauth_states;
DROP TABLE IF EXISTS portal_oauth_identities;
