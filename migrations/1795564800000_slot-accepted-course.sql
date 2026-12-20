-- Up Migration

-- Plan slots that name a category, not one course (2026-12-21). The old-bylaw sheets list "HUMA 103 Selected Topics
-- in Humanities & Arts", "SSCI 101 Selected Topics in ...", "NSCI 102 ..." as if each were a course. Students fill
-- such a slot with another course of the category: nobody ever passed the literal HUMA 103, 511 students passed
-- ARTS 201. This table lists, per slot course, the courses that count for it, in the order they are used. One accepted
-- course fills at most one slot of a student (the code that reads this enforces it). Editable by an admin later.
CREATE TABLE slot_accepted_course (
  slot_course_id     bigint NOT NULL REFERENCES course (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  accepted_course_id bigint NOT NULL REFERENCES course (id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  position           smallint NOT NULL DEFAULT 1,
  is_provisional     boolean NOT NULL DEFAULT true,
  source_reference   text NOT NULL,
  PRIMARY KEY (slot_course_id, accepted_course_id),
  CONSTRAINT slot_accepted_course_distinct CHECK (slot_course_id <> accepted_course_id)
);

-- Down Migration

DROP TABLE slot_accepted_course;
