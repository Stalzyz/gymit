-- Issuing an invoice is a status transition that also sets issuedAt. The
-- original trigger treated issuedAt as a content mutation; allow exactly that
-- field while keeping item content and all other fields frozen after issue.
CREATE OR REPLACE FUNCTION "enforce_invoice_immutable"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'issued invoices are immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" <> 'DRAFT'
     AND (to_jsonb(NEW) - 'status' - 'updatedAt' - 'issuedAt')
         <> (to_jsonb(OLD) - 'status' - 'updatedAt' - 'issuedAt') THEN
    RAISE EXCEPTION 'issued invoices are immutable except for status transitions'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
