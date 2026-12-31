CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS books (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT 'Dr. Harikrishna',
  description TEXT NOT NULL DEFAULT '',
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  pdf_key TEXT NOT NULL UNIQUE,
  cover_key TEXT,
  published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
  featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  page_count INTEGER NOT NULL DEFAULT 0,
  downloads INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS books_public_latest ON books(published, created_at DESC);
CREATE INDEX IF NOT EXISTS books_category ON books(category_id, published);

CREATE TABLE IF NOT EXISTS likes (
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  visitor_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (book_id, visitor_hash)
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'spam')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS comments_moderation ON comments(status, created_at DESC);

CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('website', 'youtube_video', 'youtube_channel')),
  description TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0 CHECK (published IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('title', 'Golden Age Books by Dr. Harikrishna'),
  ('description', 'A thoughtfully curated digital library of books by Dr. Harikrishna. Read, discover, and download every published title for free.'),
  ('about', 'Welcome to Golden Age Books by Dr. Harikrishna, a growing digital library created to make thoughtful reading accessible to everyone.'),
  ('featured_books', '[]');

INSERT OR IGNORE INTO categories (id, name, slug) VALUES
  ('cat-wisdom', 'Wisdom & Philosophy', 'wisdom-philosophy'),
  ('cat-health', 'Health & Wellbeing', 'health-wellbeing'),
  ('cat-spirituality', 'Spirituality', 'spirituality'),
  ('cat-guides', 'Guides & Learning', 'guides-learning');
