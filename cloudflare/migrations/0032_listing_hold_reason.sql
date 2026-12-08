ALTER TABLE listings ADD COLUMN hold_reason TEXT NOT NULL DEFAULT ''
  CHECK (hold_reason IN ('', 'phone', 'other'));

CREATE TRIGGER IF NOT EXISTS listings_clear_hold_reason
AFTER UPDATE OF status ON listings
WHEN NEW.status <> '보류' AND NEW.hold_reason <> ''
BEGIN
  UPDATE listings SET hold_reason = '' WHERE id = NEW.id;
END;
