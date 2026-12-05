-- app_user: the shared development accounts (5 team admins, 1 coordinator, 2 advisors), so every
-- team member who seeds a database gets the same usernames and passwords.
--
-- The passwords are not in this file, only their Argon2id hashes. The usernames and passwords
-- are shared with the team outside the repository (Omar). These are development logins:
-- a hash of a shared password is only as secret as the password, so never seed this file into a
-- database that holds real users or is reachable from the internet.
--
-- Guard: runs only on a database named grad_project, *_dev or *_test; elsewhere it is skipped
-- with a notice. Re-running resets these eight accounts to the shared password, role and name
-- (and signs out their sessions only when the password changes). To keep a personal password,
-- use another username: seed 018 and this file own exactly these eight.
DO $seed$
BEGIN
  IF current_database() <> 'grad_project'
     AND current_database() NOT LIKE '%\_dev'
     AND current_database() NOT LIKE '%\_test' THEN
    RAISE NOTICE 'Skipped shared dev accounts: database % is not grad_project, *_dev or *_test', current_database();
    RETURN;
  END IF;

  INSERT INTO app_user (role, username, password_hash, full_name)
  VALUES
    ('admin', 'mora22t', '$argon2id$v=19$m=65536,t=3,p=4$GZE7sLRlXEQypvixjKIwOg$UwwKi1UjpvDgFHPJPz/Q00QUvemd5FNcHYFmtx5+vvY', 'Omar Tarek'),
    ('admin', 'hamzasalah', '$argon2id$v=19$m=65536,t=3,p=4$1dwWQnb/iQKeDrwgxFHzgg$HCpdtvW3o8tzxEbzYVaH2g772Ma/2uR2oR5zzmnDVJ8', 'Hamza Salah'),
    ('admin', 'kamelwalid', '$argon2id$v=19$m=65536,t=3,p=4$6tescVTS1FwdBcOcGn7ZKQ$noX4jQcCUCsVXfeypGNWhkwXaDp0O/e2HckLMZVoSOQ', 'Kamel Walid'),
    ('admin', 'aymanessam', '$argon2id$v=19$m=65536,t=3,p=4$4aEjm3zhwiuzRTS1tKy0ZA$xdBugFikJzVdm8xObal2ceNa9zp+UnibBBBwf0OSLGw', 'Ayman Essam'),
    ('admin', 'abdelrahmanbassem', '$argon2id$v=19$m=65536,t=3,p=4$n4mwt56K4Vt+8YjX7Iov1w$oHtMGIIMQ1VvLB3k5XRfkpc+WWiadFO/hMxfIg47N6U', 'Abdelrahman Bassem'),
    ('advisor', 'engsalmahammouda', '$argon2id$v=19$m=65536,t=3,p=4$zTXkJnFe1Atw0g7GhQ6edw$BGyUlnM5QCoXnYmQ8+Kzii1MSxmSyLI6e4c7NJAIh0M', 'Eng. Salma Hammouda'),
    ('advisor', 'engomarayman', '$argon2id$v=19$m=65536,t=3,p=4$JamHoIoTB4lJnooawPDZWQ$CxF9PyB4lT26y7USgwuvEVPg0ELHaj3ek04SNF0NFc4', 'Eng. Omar Ayman'),
    ('coordinator', 'dramira', '$argon2id$v=19$m=65536,t=3,p=4$fJJDouUdhzvINnGdiXJQ6w$UKLNHT0kALbctHrrDGsBEpoimskJYUrl4cBtzaFWlqk', 'Dr. Amira')

  ON CONFLICT (username) DO UPDATE
  SET role = EXCLUDED.role,
      full_name = EXCLUDED.full_name,
      is_active = true,
      session_version = CASE WHEN app_user.password_hash = EXCLUDED.password_hash
                             THEN app_user.session_version ELSE app_user.session_version + 1 END,
      password_hash = EXCLUDED.password_hash,
      updated_at = now()
  WHERE app_user.role IS DISTINCT FROM EXCLUDED.role
     OR app_user.full_name IS DISTINCT FROM EXCLUDED.full_name
     OR app_user.password_hash IS DISTINCT FROM EXCLUDED.password_hash
     OR app_user.is_active IS DISTINCT FROM true;
END
$seed$;
