/**
 * Sends a copy of stored mail on to another inbox. `config` is JSON: {"support@example.com": "me@gmail.com",
 * "@example.org": "me@gmail.com"}. An exact address wins over its domain. The destination must be a verified
 * Email Routing address. A failed copy is logged, never bounced: the mail is already stored.
 */
export async function forwardCopy(
  message: { to: string; forward(to: string): Promise<unknown> },
  config: string | undefined,
) {
  if (!config) return;
  try {
    const map = JSON.parse(config) as Record<string, string>;
    const to = message.to.toLowerCase();
    const target = map[to] ?? map[to.slice(to.lastIndexOf("@"))];
    if (target) await message.forward(target);
  } catch (err) {
    console.error("forward copy failed", err);
  }
}
