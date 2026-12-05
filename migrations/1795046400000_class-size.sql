-- Up Migration

-- Class sizes the forecast turns headcount into sections with (implied sections =
-- ceil(headcount / class size)). They are team configuration, not bylaw (BRIEF §6, "Sections
-- and class sizes"). A row without course_id is the default for that component; a row with a
-- course_id overrides it for that one course. is_provisional stays true until the doctor
-- confirms the number.
CREATE TABLE class_size (
  id bigint GENERATED ALWAYS AS IDENTITY,
  component varchar(24) NOT NULL,
  course_id bigint,
  size integer NOT NULL,
  is_provisional boolean NOT NULL DEFAULT true,
  source_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT class_size_pkey PRIMARY KEY (id),
  CONSTRAINT class_size_component_check
    CHECK (component IN ('lecture', 'tutorial', 'computing_lab', 'physics_circuits_lab')),
  CONSTRAINT class_size_size_check CHECK (size > 0),
  CONSTRAINT class_size_course_id_fkey FOREIGN KEY (course_id)
    REFERENCES course(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX class_size_default_key ON class_size (component) WHERE course_id IS NULL;
CREATE UNIQUE INDEX class_size_override_key ON class_size (component, course_id) WHERE course_id IS NOT NULL;

-- Down Migration

DROP TABLE class_size;
