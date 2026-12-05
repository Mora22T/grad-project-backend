-- Up Migration

-- In-app notifications (Hamza owns the feature, decided 2026-12-01). One row per user.
-- type is the event family the frontend localises (advisor_assignment, forecast_ready,
-- offering_decision); params holds the values it fills in. Dismissed rows stay for the
-- record but are never listed.
CREATE TABLE notification (
  id bigint GENERATED ALWAYS AS IDENTITY,
  user_id bigint NOT NULL,
  type varchar(40) NOT NULL,
  severity varchar(20) NOT NULL DEFAULT 'info',
  title text NOT NULL,
  body text NOT NULL,
  link text,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notification_pkey PRIMARY KEY (id),
  CONSTRAINT notification_user_id_fkey FOREIGN KEY (user_id)
    REFERENCES app_user(id) ON DELETE CASCADE,
  CONSTRAINT notification_severity_check
    CHECK (severity IN ('info', 'success', 'warning', 'action_required'))
);
CREATE INDEX notification_user_created_idx ON notification (user_id, created_at DESC);

-- Down Migration

DROP TABLE notification;
