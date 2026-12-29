-- Optional, so the previous version of the app keeps working during a release and after a rollback.
ALTER TABLE appointments ADD COLUMN staff_note text CHECK (length(staff_note) <= 300);
