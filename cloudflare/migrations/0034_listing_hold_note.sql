ALTER TABLE listings ADD COLUMN hold_note TEXT NOT NULL DEFAULT ''
  CHECK (length(hold_note) <= 160);

CREATE TRIGGER listings_clear_hold_note
AFTER UPDATE OF status, hold_reason, hold_note ON listings
WHEN (NEW.status <> '보류' OR NEW.hold_reason <> 'other') AND NEW.hold_note <> ''
BEGIN
  UPDATE listings SET hold_note = '' WHERE id = NEW.id;
END;
