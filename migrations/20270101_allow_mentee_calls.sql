-- Mentors choose whether their mentees may call them from chat. Off by default.
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_mentee_calls boolean NOT NULL DEFAULT false;
