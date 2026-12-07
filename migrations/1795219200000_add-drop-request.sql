-- Up Migration

-- Add/drop requests (doctor meeting 2026-12-07, item 11; Omar: the advisor approves or rejects).
-- A student asks to add and drop courses in the term they are registered in. The advisor
-- assigned to the student decides. Approval is a record only: the system has no registration
-- write-back (Phase 1 scope), so the registrar still makes the change.
CREATE TABLE add_drop_request (
  id bigint GENERATED ALWAYS AS IDENTITY,
  student_id bigint NOT NULL,
  academic_term_id bigint NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending',
  student_note text,
  decision_note text,
  decided_by bigint,
  decided_at timestamptz,
  credits_before numeric(5,1) NOT NULL,
  credits_after numeric(5,1) NOT NULL,
  credit_limit numeric(5,1),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT add_drop_request_pkey PRIMARY KEY (id),
  CONSTRAINT add_drop_request_student_id_fkey FOREIGN KEY (student_id)
    REFERENCES student(id) ON DELETE CASCADE,
  CONSTRAINT add_drop_request_term_id_fkey FOREIGN KEY (academic_term_id)
    REFERENCES academic_term(id) ON DELETE RESTRICT,
  CONSTRAINT add_drop_request_decided_by_fkey FOREIGN KEY (decided_by)
    REFERENCES app_user(id) ON DELETE SET NULL,
  CONSTRAINT add_drop_request_status_check
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  CONSTRAINT add_drop_request_note_check
    CHECK ((student_note IS NULL OR length(student_note) <= 500)
       AND (decision_note IS NULL OR length(decision_note) <= 500))
);
-- One open request per student.
CREATE UNIQUE INDEX add_drop_request_one_pending_idx ON add_drop_request (student_id) WHERE status = 'pending';
CREATE INDEX add_drop_request_student_idx ON add_drop_request (student_id, id DESC);

CREATE TABLE add_drop_request_item (
  request_id bigint NOT NULL,
  course_id bigint NOT NULL,
  action varchar(8) NOT NULL,
  CONSTRAINT add_drop_request_item_pkey PRIMARY KEY (request_id, course_id),
  CONSTRAINT add_drop_request_item_request_id_fkey FOREIGN KEY (request_id)
    REFERENCES add_drop_request(id) ON DELETE CASCADE,
  CONSTRAINT add_drop_request_item_course_id_fkey FOREIGN KEY (course_id)
    REFERENCES course(id) ON DELETE RESTRICT,
  CONSTRAINT add_drop_request_item_action_check CHECK (action IN ('add', 'drop'))
);

-- Down Migration

DROP TABLE add_drop_request_item;
DROP TABLE add_drop_request;
