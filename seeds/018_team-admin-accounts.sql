-- app_user: one admin account per team member (BRIEF.md §6, "Admin accounts are for the five
-- team members"), so every database has the same five usernames.
--
-- No password is stored here. password_hash holds '!locked', which is not an Argon2 hash, so
-- no password can match it and sign-in answers 401. Each person sets their own password
-- once, on their own machine:
--   npm run user:reset-password -- --username <username>
--   (PowerShell: node src/cli/reset-staff-password.js --username <username>)
--
-- ON CONFLICT DO NOTHING: an account that already exists (for example mora22t, made with
-- user:create) keeps its password, name and role, and a re-run never locks anyone out.
INSERT INTO app_user (role, username, password_hash, full_name)
VALUES
  ('admin', 'mora22t', '!locked', 'Omar Tarek'),
  ('admin', 'hamzasalah', '!locked', 'Hamza Salah'),
  ('admin', 'kamelwalid', '!locked', 'Kamel Walid'),
  ('admin', 'aymanessam', '!locked', 'Ayman Essam'),
  ('admin', 'abdelrahmanbassem', '!locked', 'Abdelrahman Bassem')
ON CONFLICT (username) DO NOTHING;
