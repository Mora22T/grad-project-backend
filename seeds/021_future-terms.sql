-- Future terms 2027 and 2028, so the forecast can target a term that has no registrations yet
-- (doctor meeting 2026-12-07, work item 7). Terms otherwise come only from the registration
-- import, which stops at the newest term in the file.
--
-- ON CONFLICT DO NOTHING: a term the import or an admin already created is left as it is.
INSERT INTO academic_term (academic_year, term_type, status)
SELECT y, t, 'upcoming'
  FROM generate_series(2027, 2028) AS y, unnest(ARRAY['spring', 'summer', 'fall']) AS t
ON CONFLICT (academic_year, term_type) DO NOTHING;
