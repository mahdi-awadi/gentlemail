DELETE FROM settings WHERE key IN ('ses_keys','ses_account','ses_events','ses_owner');
UPDATE mailboxes SET send_via = 'cloudflare';
-- Keep existing campaign and list references. Only active local addresses can send.
UPDATE senders SET status = 'failed', dns = '[]', for_mailbox = 1;
INSERT INTO senders (id,email,name,domain,status,created_at,updated_at,for_mailbox)
SELECT lower(hex(randomblob(16))), m.address, m.display_name, d.name, CASE WHEN m.active AND d.active THEN 'verified' ELSE 'failed' END, m.created_at, m.created_at, 1
FROM mailboxes m JOIN domains d ON substr(m.address, instr(m.address,'@')+1) = d.name COLLATE NOCASE
WHERE 1 ON CONFLICT(email) DO UPDATE SET status=excluded.status, name=excluded.name;
