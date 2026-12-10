-- ============================================================================
-- SGOU Academic Database — Cloudflare D1 Telemetry Schema
-- 100% Free Edge SQLite Database for Deep UX & Environmental Profiling
-- ============================================================================

-- 1. Master Sessions Table (Enriched with Cloudflare Edge Geolocation)
CREATE TABLE IF NOT EXISTS telemetry_sessions (
    session_id TEXT PRIMARY KEY,
    user_id TEXT,
    is_returning INTEGER DEFAULT 0,
    visit_count INTEGER DEFAULT 1,
    is_active INTEGER DEFAULT 0,
    country TEXT,
    region TEXT,
    city TEXT,
    postal_code TEXT,
    latitude REAL,
    longitude REAL,
    isp TEXT,
    colo TEXT,
    device_type TEXT,
    screen_res TEXT,
    viewport TEXT,
    dpr REAL,
    ram_gb REAL,
    cpu_cores INTEGER,
    touch INTEGER DEFAULT 0,
    is_pwa INTEGER DEFAULT 0,
    network_type TEXT,
    downlink_mbps REAL,
    rtt_ms INTEGER,
    save_data INTEGER DEFAULT 0,
    theme TEXT,
    start_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_active TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sess_user ON telemetry_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sess_active_user ON telemetry_sessions(last_active, user_id);
CREATE INDEX IF NOT EXISTS idx_sess_time_user ON telemetry_sessions(start_time, user_id, is_returning, visit_count);

-- 1b. Persistent User Identification Ledger (Denormalized Lifetime Rollups)
CREATE TABLE IF NOT EXISTS telemetry_users (
    user_id TEXT PRIMARY KEY,
    first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    total_sessions INTEGER DEFAULT 1,
    total_downloads INTEGER DEFAULT 0,
    total_reads INTEGER DEFAULT 0,
    total_events INTEGER DEFAULT 0,
    total_errors INTEGER DEFAULT 0,
    total_lags INTEGER DEFAULT 0,
    total_rages INTEGER DEFAULT 0,
    total_dwell_sec REAL DEFAULT 0,
    country TEXT,
    region TEXT,
    city TEXT,
    device_type TEXT,
    preferred_programme TEXT
);
CREATE INDEX IF NOT EXISTS idx_usr_last_seen ON telemetry_users(last_seen DESC);

-- 2. Chronological High-Signal Event Stream (Bounded 7d/14d Retention)
CREATE TABLE IF NOT EXISTS telemetry_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    user_id TEXT,
    event_type TEXT NOT NULL,
    page_url TEXT,
    time_offset_ms INTEGER,
    selector TEXT,
    text_snippet TEXT,
    details_json TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_evt_type_time ON telemetry_events(event_type, created_at);
CREATE INDEX IF NOT EXISTS idx_evt_uid_id ON telemetry_events(user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_evt_sess_type ON telemetry_events(session_id, event_type, id);
CREATE INDEX IF NOT EXISTS idx_evt_created ON telemetry_events(created_at);

-- 3. Zero-Search Demand Ledger
CREATE TABLE IF NOT EXISTS zero_search_ledger (
    query TEXT PRIMARY KEY,
    category TEXT,
    hit_count INTEGER DEFAULT 1,
    last_searched TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_zero_hits ON zero_search_ledger(hit_count DESC);

-- 4. UX Friction & Rage-Click Ledger
CREATE TABLE IF NOT EXISTS rage_click_ledger (
    element_selector TEXT PRIMARY KEY,
    text_sample TEXT,
    rage_count INTEGER DEFAULT 1,
    last_rage TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_rage_count ON rage_click_ledger(rage_count DESC);

-- 5. Document Reading Velocity & Dwell Ledger
CREATE TABLE IF NOT EXISTS reading_dwell_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT,
    course_code TEXT NOT NULL,
    page_number INTEGER DEFAULT 1,
    dwell_seconds REAL NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_dwell_time_sess ON reading_dwell_ledger(created_at, session_id, dwell_seconds);

-- 5b. Pre-Aggregated Programme Demand Ledger (O(1) All-Time Leaderboard)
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

-- 5c. Pre-Aggregated Daily IST Summary Ledger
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

-- 5d. Compact UI Click Attention Hotspot Ledger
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
CREATE TABLE IF NOT EXISTS telemetry_aggregate_ledger (
    day_ist TEXT NOT NULL,
    event_type TEXT NOT NULL,
    route_category TEXT NOT NULL,
    event_count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (day_ist, event_type, route_category)
);
CREATE INDEX IF NOT EXISTS idx_telemetry_aggregate_day ON telemetry_aggregate_ledger(day_ist DESC);
CREATE INDEX IF NOT EXISTS idx_ui_att_clicks ON ui_attention_ledger(click_count DESC);

-- 6. AI Study Companion Zero-Token Cache (15-Day Server TTL, Passive Lookup)
CREATE TABLE IF NOT EXISTS ai_cache (
    cache_key TEXT PRIMARY KEY,
    course_code TEXT NOT NULL,
    unit_number INTEGER DEFAULT 0,
    page_number INTEGER DEFAULT 0,
    prompt_type TEXT NOT NULL,
    content_markdown TEXT NOT NULL,
    model_name TEXT DEFAULT 'gemini-2.5-flash',
    prompt_tokens INTEGER DEFAULT 0,
    completion_tokens INTEGER DEFAULT 0,
    hit_count INTEGER DEFAULT 1,
    cached_at INTEGER NOT NULL, -- Unix epoch ms (Allows zero-compute client freshness checks)
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ai_cache_lookup ON ai_cache(course_code, unit_number, prompt_type);
CREATE INDEX IF NOT EXISTS idx_ai_cache_time ON ai_cache(cached_at);

-- 7. UPI Supporter Claims & Study Pass Entitlements
CREATE TABLE IF NOT EXISTS support_claims (
    utr_number TEXT PRIMARY KEY, -- 12-digit bank reference number (Enforces 1 use per payment)
    user_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    plan_type TEXT NOT NULL, -- 'pass_24h' | 'pass_3d' | 'pass_14d' | 'pass_30d'
    passkey TEXT UNIQUE NOT NULL, -- 8-character device restore code (e.g. SGOU-7K2M)
    queries_allowed INTEGER DEFAULT 25,
    queries_used INTEGER DEFAULT 0,
    status TEXT DEFAULT 'verified', -- 'verified' | 'flagged' | 'revoked'
    verification_source TEXT DEFAULT 'screenshot_vision', -- 'screenshot_vision' | 'manual_utr' | 'admin'
    device_fingerprint TEXT,
    client_ip TEXT,
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_claims_user ON support_claims(user_id);
CREATE INDEX IF NOT EXISTS idx_claims_passkey ON support_claims(passkey);
CREATE INDEX IF NOT EXISTS idx_claims_expires ON support_claims(expires_at);

-- 8. Unified User Feedback & Document Issue Ledger
CREATE TABLE IF NOT EXISTS feedback_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT,
    user_id TEXT,
    kind TEXT NOT NULL DEFAULT 'feedback', -- 'feedback' | 'doc_issue'
    category TEXT NOT NULL,
    sentiment TEXT,
    message TEXT NOT NULL,
    doc_spec TEXT,
    doc_title TEXT,
    contact TEXT,
    diagnostics_json TEXT,
    status TEXT NOT NULL DEFAULT 'new', -- 'new' | 'reviewed' | 'fixed'
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_fb_kind ON feedback_ledger(kind);
CREATE INDEX IF NOT EXISTS idx_fb_status ON feedback_ledger(status);
CREATE INDEX IF NOT EXISTS idx_fb_created ON feedback_ledger(created_at DESC);

-- 9. Per-Device / IP Daily AI Quota Tracking (Server-Side Guard)
CREATE TABLE IF NOT EXISTS ai_quota_usage (
    quota_key TEXT NOT NULL,
    day_ist TEXT NOT NULL,
    used_count INTEGER DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (quota_key, day_ist)
);
