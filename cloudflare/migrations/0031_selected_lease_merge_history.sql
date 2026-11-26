-- Read the representative choices without scanning collector history.
CREATE INDEX IF NOT EXISTS idx_listing_history_selected_lease_merge_v306
ON listing_history(listing_id, id DESC)
WHERE action='consolidateSelectedMasters';
