-- Marginal notes visitors write beside an article's paragraphs.
CREATE TABLE notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article TEXT NOT NULL,             -- article slug, as in articles.json
  block TEXT NOT NULL,               -- fingerprint of the paragraph's text
  excerpt TEXT NOT NULL DEFAULT '',  -- start of that paragraph, kept for when it changes
  name TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,       -- unix seconds
  ip_hash TEXT NOT NULL              -- salted hash, only used for rate limiting
);

CREATE INDEX notes_by_article ON notes (article, created_at);
CREATE INDEX notes_by_ip ON notes (ip_hash, created_at);
