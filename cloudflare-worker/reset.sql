-- ============================================================================
-- SGOU Academic Database — Full Telemetry & Analytics Reset Script
-- Safely clears all recorded analytics, telemetry, and feedback data to start
-- fresh from zero while preserving table schemas and indexes.
-- Note: Safe for both Cloudflare D1 (wrangler d1 execute --remote) and local SQLite.
-- ============================================================================

DELETE FROM telemetry_events;
DELETE FROM telemetry_sessions;
DELETE FROM telemetry_users;
DELETE FROM zero_search_ledger;
DELETE FROM rage_click_ledger;
DELETE FROM reading_dwell_ledger;
DELETE FROM programme_ledger;
DELETE FROM daily_stats_ledger;
DELETE FROM ui_attention_ledger;
DELETE FROM feedback_ledger;
DELETE FROM support_claims;
DELETE FROM ai_cache;
