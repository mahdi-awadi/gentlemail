import { env } from "cloudflare:workers";
import type { RequestInfo } from "rwsdk/worker";
import { b64url } from "@/lib/util";
import { redirect, safeNext } from "@/app/http";
import { createLoginChallenge, createSession, sha256 } from "@/lib/auth";

const config = env as typeof env & { GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string };
export const googleEnabled = () => !!(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET);

export async function finishLogin(
  request: Request,
  user: { id: string; mfa_enabled_at: number | null },
  next: string,
  headers = new Headers(),
) {
  const challenge = !!user.mfa_enabled_at;
  headers.append(
    "Set-Cookie",
    challenge ? await createLoginChallenge(user.id, next, request) : await createSession(user.id, request),
  );
  return redirect(challenge ? "/login/verify" : next, headers);
}

const callback = "/login/google/callback";

export async function googleLogin({ request, ctx }: RequestInfo) {
  if (ctx.user) return redirect("/");
  if (!googleEnabled()) return new Response(null, { status: 404 });
  const url = new URL(request.url);
  const secure = url.protocol === "https:";
  const key = secure ? "__Host-gm-google" : "gm-google";
  const cookie = (value: string) =>
    `${key}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${value ? 600 : 0}${secure ? "; Secure" : ""}`;
  const client_id = config.GOOGLE_CLIENT_ID!;
  const redirect_uri = url.origin + callback;
  if (url.pathname === "/login/google") {
    const next = safeNext(url.searchParams.get("next"));
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const code_challenge = b64url(new Uint8Array(challenge));
    const state = await sha256(verifier + next);
    const params = new URLSearchParams({
      client_id,
      redirect_uri,
      scope: "openid email",
      response_type: "code",
      state,
      code_challenge,
      code_challenge_method: "S256",
    });
    return redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params, {
      "Set-Cookie": cookie(verifier + ":" + encodeURIComponent(next)),
      "Cache-Control": "no-store",
    });
  }

  const headers = new Headers({ "Set-Cookie": cookie(""), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  const failed = () => redirect("/login?err=google_failed", headers);
  try {
    const saved = request.headers
      .get("Cookie")
      ?.split(/;\s*/)
      .find((c) => c.startsWith(key + "="))
      ?.slice(key.length + 1);
    const [code_verifier, path] = (saved ?? "").split(":");
    const next = safeNext(decodeURIComponent(path || ""));
    const code = url.searchParams.get("code");
    if (
      !code ||
      !/^[a-zA-Z0-9_-]{43}$/.test(code_verifier) ||
      url.searchParams.get("state") !== (await sha256(code_verifier + next))
    )
      return failed();
    const token = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({
        client_id,
        client_secret: config.GOOGLE_CLIENT_SECRET!,
        redirect_uri,
        code,
        code_verifier,
        grant_type: "authorization_code",
      }),
    });
    if (!token.ok) return failed();
    const { access_token } = await token.json<{ access_token?: string }>();
    if (!access_token) return failed();
    const profile = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      redirect: "manual",
      headers: { Authorization: "Bearer " + access_token },
    });
    if (!profile.ok) return failed();
    const identity = await profile.json<{ email?: string; email_verified?: boolean }>();
    if (identity.email_verified !== true || !identity.email) return failed();
    const user = await env.DB.prepare("SELECT id, mfa_enabled_at FROM users WHERE email = ?")
      .bind(identity.email.toLowerCase())
      .first<{ id: string; mfa_enabled_at: number | null }>();
    if (user) return finishLogin(request, user, next, headers);
  } catch {
    // Neither the authorization code nor the provider response belongs in logs.
  }
  return failed();
}
