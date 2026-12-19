import { env } from "cloudflare:workers";

// Only people already sharing a mailbox in this domain can be listed or assigned.
export async function domainMembers(domain: string) {
  const { results } = await env.DB.prepare(
    `SELECT u.id,u.email,u.name,u.role,mm.mailbox_id
    FROM mailbox_members mm JOIN users u ON u.id=mm.user_id JOIN mailboxes m ON m.id=mm.mailbox_id
    WHERE substr(m.address,instr(m.address,'@')+1)=? COLLATE NOCASE
    AND u.role='member' AND u.managed_domain_id IS NULL ORDER BY u.name`,
  )
    .bind(domain)
    .all<{ id: string; email: string; name: string; role: string; mailbox_id: string }>();
  return results;
}
