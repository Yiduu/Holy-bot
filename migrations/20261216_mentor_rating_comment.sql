BEGIN;

-- Public review text on a mentor's profile. The mentee writes it (optional) when
-- they end a mentorship or rate their mentor; it shows on the mentor's profile
-- without the mentee's identity. Hidden reviews stay in the table but are not shown.
ALTER TABLE mentor_ratings ADD COLUMN IF NOT EXISTS comment TEXT;
ALTER TABLE mentor_ratings ADD COLUMN IF NOT EXISTS comment_hidden BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS mentor_ratings_mentor_comment_idx
  ON mentor_ratings (mentor_id, created_at DESC) WHERE comment IS NOT NULL;

COMMIT;
