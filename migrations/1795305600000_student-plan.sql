-- Up Migration

-- Stored custom plan (doctor meeting 2026-12-07, item 13; Omar approved the table, shaped like the
-- standard study plans). plan_template/plan_slot hold the official sheets by study year; these two
-- hold one student's own plan by calendar term. One plan per student. The engine proposes it, the
-- assigned advisor may change it. It does not replace the sheet: the sheet stays the demand source.
CREATE TABLE student_plan (
  id bigint GENERATED ALWAYS AS IDENTITY,
  student_id bigint NOT NULL,
  bylaw_id bigint NOT NULL,
  source varchar(16) NOT NULL,
  reasons jsonb NOT NULL DEFAULT '[]',
  cgpa_at_save numeric(4,2),
  created_by bigint,
  updated_by bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_plan_pkey PRIMARY KEY (id),
  CONSTRAINT student_plan_student_key UNIQUE (student_id),
  CONSTRAINT student_plan_student_id_fkey FOREIGN KEY (student_id) REFERENCES student(id) ON DELETE CASCADE,
  CONSTRAINT student_plan_bylaw_id_fkey FOREIGN KEY (bylaw_id) REFERENCES bylaw(id) ON DELETE RESTRICT,
  CONSTRAINT student_plan_created_by_fkey FOREIGN KEY (created_by) REFERENCES app_user(id) ON DELETE SET NULL,
  CONSTRAINT student_plan_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES app_user(id) ON DELETE SET NULL,
  CONSTRAINT student_plan_source_check CHECK (source IN ('engine', 'advisor'))
);

CREATE TABLE student_plan_slot (
  id bigint GENERATED ALWAYS AS IDENTITY,
  student_plan_id bigint NOT NULL,
  academic_year integer NOT NULL,
  term_type varchar(16) NOT NULL,
  position integer NOT NULL,
  slot_kind varchar(16) NOT NULL,
  course_id bigint,
  CONSTRAINT student_plan_slot_pkey PRIMARY KEY (id),
  CONSTRAINT student_plan_slot_position_key UNIQUE (student_plan_id, academic_year, term_type, position),
  CONSTRAINT student_plan_slot_plan_id_fkey FOREIGN KEY (student_plan_id) REFERENCES student_plan(id) ON DELETE CASCADE,
  CONSTRAINT student_plan_slot_course_id_fkey FOREIGN KEY (course_id) REFERENCES course(id) ON DELETE RESTRICT,
  CONSTRAINT student_plan_slot_term_type_check CHECK (term_type IN ('fall', 'spring', 'summer')),
  CONSTRAINT student_plan_slot_kind_check CHECK (
    (slot_kind = 'course' AND course_id IS NOT NULL) OR (slot_kind = 'elective' AND course_id IS NULL))
);
CREATE UNIQUE INDEX student_plan_slot_course_key ON student_plan_slot (student_plan_id, course_id) WHERE course_id IS NOT NULL;

-- Down Migration

DROP TABLE student_plan_slot;
DROP TABLE student_plan;
