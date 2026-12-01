-- Purpose: List historical academic terms available for empirical registration-rate estimation.
-- Parameters: $1 - information cutoff term id.
-- Only terms at or before the cutoff are included to prevent future-data leakage.
SELECT
  t.id,
  t.academic_year,
  t.term_type,
  (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END) AS term_order
FROM academic_term t
WHERE (t.academic_year * 10 + CASE t.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END) <= (
  SELECT cutoff.academic_year * 10 + CASE cutoff.term_type WHEN 'spring' THEN 1 WHEN 'summer' THEN 2 WHEN 'fall' THEN 3 END
  FROM academic_term cutoff
  WHERE cutoff.id = $1::bigint
)
ORDER BY term_order;
