-- Up Migration

-- Courses a student intends to take in a coming term, said by the student or by their assigned advisor (2026-12-20,
-- Omar: "collect real intent"). One row per student, term and course; saving replaces the student's set for that term.
-- The forecast does not read these rows yet: the run page shows intent counts beside the forecast, and a realization
-- rate (how many intents turn into registrations) can only be measured once a term with intents has registrations.
CREATE TABLE student_course_intent (
  id bigint GENERATED ALWAYS AS IDENTITY,
  student_id bigint NOT NULL,
  academic_term_id bigint NOT NULL,
  course_id bigint NOT NULL,
  source varchar(16) NOT NULL,
  created_by_user_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_course_intent_pkey PRIMARY KEY (id),
  CONSTRAINT student_course_intent_key UNIQUE (student_id, academic_term_id, course_id),
  CONSTRAINT student_course_intent_source_check CHECK (source IN ('student', 'advisor')),
  CONSTRAINT student_course_intent_student_id_fkey FOREIGN KEY (student_id) REFERENCES student(id) ON DELETE CASCADE,
  CONSTRAINT student_course_intent_term_id_fkey FOREIGN KEY (academic_term_id) REFERENCES academic_term(id),
  CONSTRAINT student_course_intent_course_id_fkey FOREIGN KEY (course_id) REFERENCES course(id),
  CONSTRAINT student_course_intent_created_by_fkey FOREIGN KEY (created_by_user_id) REFERENCES app_user(id) ON DELETE SET NULL
);
CREATE INDEX student_course_intent_term_course_idx ON student_course_intent (academic_term_id, course_id);

-- Down Migration

DROP TABLE student_course_intent;
