CREATE TABLE staff (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE appointments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_name   text NOT NULL,
  patient_email  text NOT NULL,
  visit_type     text NOT NULL,
  preferred_date date NOT NULL,
  preferred_part text NOT NULL CHECK (preferred_part IN ('morning', 'afternoon')),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'declined')),
  scheduled_time time,
  decided_by     integer REFERENCES staff (id),
  decided_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'confirmed') = (scheduled_time IS NOT NULL))
);

CREATE INDEX appointments_status_date ON appointments (status, preferred_date);
