-- Up Migration

-- Which advisor a student belongs to (Omar, 2026-11-29). One advisor per student (the
-- primary key), many students per advisor. Coordinators and admins add, move and remove
-- students. advisor_user_id must be an advisor account; the API checks the role.
CREATE TABLE advisor_assignment (
  student_id bigint NOT NULL,
  advisor_user_id bigint NOT NULL,
  assigned_by_user_id bigint,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT advisor_assignment_pkey PRIMARY KEY (student_id),
  CONSTRAINT advisor_assignment_student_id_fkey FOREIGN KEY (student_id)
    REFERENCES student(id) ON DELETE CASCADE,
  CONSTRAINT advisor_assignment_advisor_user_id_fkey FOREIGN KEY (advisor_user_id)
    REFERENCES app_user(id) ON DELETE CASCADE,
  CONSTRAINT advisor_assignment_assigned_by_user_id_fkey FOREIGN KEY (assigned_by_user_id)
    REFERENCES app_user(id) ON DELETE SET NULL
);
CREATE INDEX advisor_assignment_advisor_idx ON advisor_assignment (advisor_user_id);

-- Down Migration

DROP TABLE advisor_assignment;
