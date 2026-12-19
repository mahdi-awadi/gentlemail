import { env } from "cloudflare:workers";
import { newId, now } from "./util";

export type User = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member";
  managedDomain?: string | null;
  /** Two-step verification is on for this user. */
  mfa: boolean;
  /** An admin requires two-step for everyone and this user hasn't set it up: only the Security page is open to them. */
  mustSetUpMfa: boolean;
  /** The language they picked (lib/i18n.ts), or null to follow their browser. */
  language: string | null;
  /** May see and manage lists, subscribers and campaigns. Admins always may. */
  campaigns: boolean;
};

const COOKIE = "kb_session";
const SESSION_TTL = 1000 * 60 * 60 * 24 * 30; // 30 days
const ITERATIONS = 100_000; // max supported by Workers WebCrypto

const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iter, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2") return false;
  const actual = await pbkdf2(password, unb64(salt), Number(iter));
  const expected = unb64(hash);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

export async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

function cookieHeader(value: string, maxAgeSec: number, secure: boolean, name = COOKIE, path = "/") {
  return `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? "; Secure" : ""}`;
}

const randomToken = () => b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, "");

const isSecure = (request: Request) => new URL(request.url).protocol === "https:";

/** Creates a session and returns the Set-Cookie header value. */
export async function createSession(userId: string, request: Request): Promise<string> {
  const token = randomToken();
  await env.DB.prepare(
    "INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(await sha256(token), userId, now() + SESSION_TTL, now())
    .run();
  return cookieHeader(token, SESSION_TTL / 1000, isSecure(request));
}

/** The id (hash) of this request's session, if it has one. */
export async function currentSessionId(request: Request): Promise<string | null> {
  const token = readCookie(request, COOKIE);
  return token ? sha256(token) : null;
}

export async function destroySession(request: Request): Promise<string> {
  const token = readCookie(request, COOKIE);
  if (token) {
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256(token)).run();
  }
  return cookieHeader("", 0, isSecure(request));
}

export async function getUserFromRequest(request: Request): Promise<User | null> {
  const token = readCookie(request, COOKIE);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, (SELECT name FROM domains WHERE id=u.managed_domain_id) AS managedDomain, u.language, u.can_campaign AS campaigns, u.mfa_enabled_at IS NOT NULL AS mfa,
       EXISTS (SELECT 1 FROM settings WHERE key = 'require_mfa' AND value = '1') AS required
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ?`,
  )
    .bind(await sha256(token), now())
    .first<Omit<User, "mfa" | "mustSetUpMfa" | "campaigns"> & { mfa: number; required: number; campaigns: number }>();
  if (!row) return null;
  const { required, ...user } = row;
  return { ...user, mfa: !!row.mfa, mustSetUpMfa: !!required && !row.mfa, campaigns: row.role === "admin" || !!row.campaigns };
}

/* ---------- Second step of a sign-in ---------- */

const CHALLENGE_COOKIE = "kb_mfa";
const CHALLENGE_TTL = 1000 * 60 * 10; // 10 minutes to enter the code
export const CHALLENGE_MAX_ATTEMPTS = 5;

/** The password was right and two-step is on: remember that until the code is entered. Returns Set-Cookie. */
export async function createLoginChallenge(userId: string, next: string, request: Request): Promise<string> {
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM login_challenges WHERE expires_at < ?").bind(now()),
    env.DB.prepare("INSERT INTO login_challenges (id, user_id, next, expires_at) VALUES (?, ?, ?, ?)").bind(
      await sha256(token),
      userId,
      next,
      now() + CHALLENGE_TTL,
    ),
  ]);
  return cookieHeader(token, CHALLENGE_TTL / 1000, isSecure(request), CHALLENGE_COOKIE, "/login");
}

export type LoginChallenge = { id: string; user_id: string; next: string; attempts: number; email: string };

export async function getLoginChallenge(request: Request): Promise<LoginChallenge | null> {
  const token = readCookie(request, CHALLENGE_COOKIE);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT c.id, c.user_id, c.next, c.attempts, u.email FROM login_challenges c JOIN users u ON u.id = c.user_id
     WHERE c.id = ? AND c.expires_at > ?`,
  )
    .bind(await sha256(token), now())
    .first<LoginChallenge>();
}

/** Ends the pending sign-in (done, or too many wrong codes). Returns Set-Cookie. */
export async function endLoginChallenge(id: string, request: Request): Promise<string> {
  await env.DB.prepare("DELETE FROM login_challenges WHERE id = ?").bind(id).run();
  return cookieHeader("", 0, isSecure(request), CHALLENGE_COOKIE, "/login");
}

export async function createUser(input: {
  email: string;
  name: string;
  password: string;
  role: "admin" | "member";
}): Promise<string> {
  const id = newId();
  await env.DB.prepare(
    "INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(id, input.email.trim().toLowerCase(), input.name.trim(), await hashPassword(input.password), input.role, now())
    .run();
  return id;
}
