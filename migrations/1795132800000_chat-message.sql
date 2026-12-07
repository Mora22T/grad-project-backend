-- Up Migration

-- Direct messages between two accounts (doctor meeting 2026-12-07, work list item 15).
-- One table, no conversation table: a conversation is the pair (sender, recipient).
-- Who may write to whom is checked by the API (student-advisor, advisor-coordinator,
-- coordinator-admin, advisor-admin), not here, so a changed assignment never breaks history.
CREATE TABLE chat_message (
  id bigint GENERATED ALWAYS AS IDENTITY,
  sender_id bigint NOT NULL,
  recipient_id bigint NOT NULL,
  body text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chat_message_pkey PRIMARY KEY (id),
  CONSTRAINT chat_message_sender_id_fkey FOREIGN KEY (sender_id)
    REFERENCES app_user(id) ON DELETE CASCADE,
  CONSTRAINT chat_message_recipient_id_fkey FOREIGN KEY (recipient_id)
    REFERENCES app_user(id) ON DELETE CASCADE,
  CONSTRAINT chat_message_not_self_check CHECK (sender_id <> recipient_id),
  CONSTRAINT chat_message_body_check CHECK (length(body) BETWEEN 1 AND 2000)
);
CREATE INDEX chat_message_pair_idx ON chat_message (sender_id, recipient_id, id DESC);
CREATE INDEX chat_message_recipient_idx ON chat_message (recipient_id, id DESC);

-- Down Migration

DROP TABLE chat_message;
