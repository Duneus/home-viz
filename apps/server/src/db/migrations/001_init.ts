import type { Migration } from '../migrate';

export const init001: Migration = {
  id: 1,
  name: 'init',
  up(db) {
    db.exec(`
CREATE TABLE schema_migrations (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL,
  applied_at  TEXT    NOT NULL
);

CREATE TABLE projects (
  id                  TEXT PRIMARY KEY,
  name                TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  doc                 TEXT NOT NULL CHECK (json_valid(doc)),
  doc_schema_version  INTEGER NOT NULL,
  rev                 INTEGER NOT NULL DEFAULT 1,
  view_state          TEXT CHECK (view_state IS NULL OR json_valid(view_state)),
  thumbnail_file      TEXT
);
CREATE INDEX projects_updated_at ON projects(updated_at DESC);

CREATE TABLE plan_files (
  id                  TEXT PRIMARY KEY,
  project_id          TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  original_name       TEXT NOT NULL,
  original_file       TEXT NOT NULL,
  mime                TEXT NOT NULL CHECK (mime IN ('image/png','image/jpeg','image/webp','application/pdf')),
  size_bytes          INTEGER NOT NULL,
  sha256              TEXT NOT NULL,
  raster_file         TEXT NOT NULL,
  width_px            INTEGER NOT NULL,
  height_px           INTEGER NOT NULL,
  original_width_px   INTEGER NOT NULL,
  original_height_px  INTEGER NOT NULL,
  pdf_page_count      INTEGER,
  downscaled          INTEGER NOT NULL DEFAULT 0 CHECK (downscaled IN (0,1)),
  created_at          TEXT NOT NULL
);

CREATE TABLE detection_runs (
  id           TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  params       TEXT NOT NULL CHECK (json_valid(params)),
  outcome      TEXT NOT NULL CHECK (outcome IN ('good','partial','failed')),
  coverage     REAL NOT NULL,
  duration_ms  INTEGER NOT NULL,
  wall_count   INTEGER NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE INDEX detection_runs_project ON detection_runs(project_id, created_at);

CREATE TABLE model_assets (
  id               TEXT PRIMARY KEY,
  original_name    TEXT NOT NULL,
  file             TEXT NOT NULL,
  format           TEXT NOT NULL CHECK (format IN ('glb','gltf')),
  size_bytes       INTEGER NOT NULL,
  sha256           TEXT NOT NULL,
  orientation      TEXT NOT NULL CHECK (json_valid(orientation)),
  oriented_bbox_m  TEXT NOT NULL CHECK (json_valid(oriented_bbox_m)),
  triangle_count   INTEGER NOT NULL,
  thumbnail_file   TEXT,
  created_at       TEXT NOT NULL
);

CREATE TABLE library_items (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  kind            TEXT NOT NULL CHECK (kind IN ('catalog','box','model')),
  catalog_type    TEXT,
  model_asset_id  TEXT REFERENCES model_assets(id) ON DELETE RESTRICT,
  width_cm        REAL NOT NULL,
  depth_cm        REAL NOT NULL,
  height_cm       REAL NOT NULL,
  elevation_cm    REAL NOT NULL DEFAULT 0,
  color           TEXT NOT NULL,
  collides        INTEGER NOT NULL DEFAULT 1 CHECK (collides IN (0,1)),
  notes           TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  CHECK ((kind = 'catalog') = (catalog_type IS NOT NULL)),
  CHECK ((kind = 'model')   = (model_asset_id IS NOT NULL))
);
CREATE INDEX library_items_name ON library_items(name COLLATE NOCASE);

CREATE TABLE app_settings (
  id    INTEGER PRIMARY KEY CHECK (id = 1),
  data  TEXT NOT NULL CHECK (json_valid(data))
);
`);
  },
};
