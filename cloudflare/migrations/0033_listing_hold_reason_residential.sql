DROP TRIGGER listings_clear_hold_reason;

ALTER TABLE listings RENAME COLUMN hold_reason TO previous_hold_reason;
ALTER TABLE listings ADD COLUMN hold_reason TEXT NOT NULL DEFAULT ''
  CHECK (hold_reason IN ('', 'phone', 'residential', 'other'));

UPDATE listings SET hold_reason = previous_hold_reason WHERE previous_hold_reason <> '';
ALTER TABLE listings DROP COLUMN previous_hold_reason;

CREATE TRIGGER listings_clear_hold_reason
AFTER UPDATE OF status ON listings
WHEN NEW.status <> '보류' AND NEW.hold_reason <> ''
BEGIN
  UPDATE listings SET hold_reason = '' WHERE id = NEW.id;
END;
