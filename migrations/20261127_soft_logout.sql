-- Soft log-out: the account and its data stay; the bot goes silent until the user logs in again.
ALTER TABLE users ADD COLUMN IF NOT EXISTS logged_out_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_users_logged_out ON users(telegram_id) WHERE logged_out_at IS NOT NULL;
