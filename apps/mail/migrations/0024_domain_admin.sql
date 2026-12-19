-- Domain admins retain the restricted member role for all instance-wide checks.
ALTER TABLE users ADD COLUMN managed_domain_id TEXT REFERENCES domains(id) ON DELETE SET NULL;
CREATE INDEX users_managed_domain ON users(managed_domain_id);
CREATE VIEW effective_members AS
  SELECT mm.mailbox_id, mm.user_id FROM mailbox_members mm JOIN users u ON u.id = mm.user_id WHERE u.managed_domain_id IS NULL
  UNION ALL
  SELECT m.id, u.id FROM users u JOIN domains d ON d.id = u.managed_domain_id
    JOIN mailboxes m ON substr(m.address, instr(m.address, '@') + 1) = d.name COLLATE NOCASE;
