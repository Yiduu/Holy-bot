-- Pinned messages (Telegram-style "pin for both"). Run once in the Supabase SQL editor.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS pinned_by BIGINT;
CREATE INDEX IF NOT EXISTS idx_messages_pinned ON messages (from_id, to_id, pinned_at DESC) WHERE pinned_at IS NOT NULL;
