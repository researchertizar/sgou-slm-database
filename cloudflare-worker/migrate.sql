-- ============================================================================
-- SGOU Scholar v2.0.1 — Non-Destructive Incremental D1 Migration
-- Safe to run on an existing D1 database containing prior data.
-- Note: worker.js also auto-applies these upgrades on cold start via ensureD1Schema().
-- ============================================================================

-- Run each ALTER TABLE individually in D1 Console if not already present:
ALTER TABLE telemetry_users ADD COLUMN total_events INTEGER DEFAULT 0;
ALTER TABLE telemetry_users ADD COLUMN total_errors INTEGER DEFAULT 0;
ALTER TABLE telemetry_users ADD COLUMN total_lags INTEGER DEFAULT 0;
ALTER TABLE telemetry_users ADD COLUMN total_rages INTEGER DEFAULT 0;
ALTER TABLE telemetry_users ADD COLUMN total_dwell_sec REAL DEFAULT 0;

CREATE TABLE IF NOT EXISTS programme_ledger (
    programme TEXT PRIMARY KEY,
    level_tier TEXT,
    session_count INTEGER DEFAULT 0,
    read_count INTEGER DEFAULT 0,
    download_count INTEGER DEFAULT 0,
    search_count INTEGER DEFAULT 0,
    total_dwell_sec REAL DEFAULT 0,
    last_active TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS daily_stats_ledger (
    day_ist TEXT PRIMARY KEY,
    sessions INTEGER DEFAULT 0,
    reads INTEGER DEFAULT 0,
    downloads INTEGER DEFAULT 0,
    searches INTEGER DEFAULT 0,
    errors INTEGER DEFAULT 0,
    lags INTEGER DEFAULT 0,
    rages INTEGER DEFAULT 0,
    deads INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ui_attention_ledger (
    selector_zone TEXT PRIMARY KEY,
    selector TEXT NOT NULL,
    zone TEXT NOT NULL,
    text_sample TEXT,
    click_count INTEGER DEFAULT 0,
    x_sum INTEGER DEFAULT 0,
    y_sum INTEGER DEFAULT 0,
    samples INTEGER DEFAULT 0,
    last_clicked TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sess_active_user ON telemetry_sessions(last_active, user_id);
CREATE INDEX IF NOT EXISTS idx_sess_time_user ON telemetry_sessions(start_time, user_id, is_returning, visit_count);
CREATE INDEX IF NOT EXISTS idx_usr_last_seen ON telemetry_users(last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_evt_type_time ON telemetry_events(event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_evt_uid_id ON telemetry_events(user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_evt_sess_type ON telemetry_events(session_id, event_type, id);
CREATE INDEX IF NOT EXISTS idx_dwell_time_sess ON reading_dwell_ledger(created_at, session_id, dwell_seconds);
CREATE INDEX IF NOT EXISTS idx_ui_att_clicks ON ui_attention_ledger(click_count DESC);
