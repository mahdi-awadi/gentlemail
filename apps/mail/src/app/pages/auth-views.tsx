import { LettersBehind, ShakeCard } from "@/app/components/auth-motion";
import { Wordmark, appName, hasLogo } from "@/app/components/brand";
import { PasswordInput } from "@/app/components/password-input";
import { Button } from "@/app/components/ui/button";
import { CodeInput } from "@/app/components/ui/code-input";
import { Input } from "@/app/components/ui/input";
import { cn } from "@/lib/utils";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

/*
 * What the sign-in screens draw, from what they're given. No database, no request:
 * the pages in auth.tsx load what's needed and pass it here, and stories pass made-up values.
 */

/** The id of the card's error, for the fields it is about (aria-describedby). */
const AUTH_ERROR = "auth-error";

/**
 * The name on the left, the form on a raised card with letters under it on the right. Follows the
 * theme, on the app's frame colour. The grid and the lime light are behind everything (-z-10).
 */
export function AuthCard({
  title,
  children,
  err,
  art,
  wide,
}: {
  title: string;
  children: React.ReactNode;
  err?: string | null;
  /** Above the title. */
  art?: React.ReactNode;
  /** For someone signed in with something to decide or set up: a wider card, and on a phone it comes first. */
  wide?: boolean;
}) {
  return (
    <div className="app-frame relative isolate min-h-dvh overflow-hidden bg-frame text-sidebar-foreground [--wordmark-dot:light-dark(#a3b300,#ebff01)]">
      <div aria-hidden="true" className="bg-grid absolute inset-0 -z-10 mask-[radial-gradient(90%_80%_at_70%_50%,#000_20%,transparent)]" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-[72%] -z-10 size-[1100px] -translate-1/2 bg-[radial-gradient(closest-side,light-dark(#ebff0166,#ebff0126),light-dark(#ebff0138,#ebff0114)_35%,light-dark(#ebff0112,#ebff0107)_68%,transparent)] max-md:top-[62%] max-md:left-1/2"
      />
      <div className={cn("mx-auto grid min-h-dvh max-w-[1180px] items-center gap-x-16 px-6 py-10 md:px-10", wide ? "content-start gap-y-8 max-lg:px-4 lg:content-center lg:grid-cols-[minmax(0,1fr)_500px]" : "content-center gap-y-12 md:grid-cols-[minmax(0,1fr)_400px]")}>
        <div className="min-w-0">
          {hasLogo() ? (
            <Wordmark shaded className={cn("h-[clamp(40px,7vw,92px)] max-w-full", wide && "max-lg:h-8 lg:h-[clamp(40px,5vw,72px)]")} />
          ) : (
            <div aria-hidden="true" className={cn("text-[clamp(44px,8vw,104px)] leading-[0.95] font-bold tracking-[-0.045em] break-words", wide && "text-3xl lg:text-7xl")}>
              {appName()}
              <span className="text-(--wordmark-dot)">.</span>
            </div>
          )}
          <p className={cn("mt-5 text-lg font-semibold tracking-[-0.01em] md:mt-8 md:text-2xl", wide && "max-lg:hidden")}>{t({ id: "auth.tagline", message: "Mail for every domain you run" })}</p>
          <p className={cn("mt-2 max-w-md text-[15px] leading-relaxed text-sidebar-muted", wide && "max-lg:hidden")}>
            {t({
              id: "auth.pitch",
              message: "Receive, read and answer mail for all your domains in one place. Your messages stay on your own Cloudflare account.",
            })}
          </p>
        </div>

        <div className="relative isolate min-w-0">
          <LettersBehind />
          <ShakeCard
            error={err}
            className="rounded-2xl bg-card p-5 text-foreground sm:p-7 shadow-[0_1px_0_light-dark(#ffffff,#ffffff14)_inset,0_2px_4px_light-dark(#080b1014,#00000066),0_24px_56px_-8px_light-dark(#080b1038,#000000cc)]"
          >
            {art && <div className="mb-5">{art}</div>}
            <h1 className="text-2xl font-bold tracking-[-0.025em]">{title}</h1>
            {err && (
              <div id={AUTH_ERROR} role="alert" className="mt-4 rounded-md bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">
                {err}
              </div>
            )}
            <div className="mt-5">{children}</div>
          </ShakeCard>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}

export type LoginViewProps = {
  google?: boolean;
  /** Where to go once signed in. */
  next: string;
  /** The email from the last attempt, kept after a wrong password. */
  email?: string;
  /** The error from the last attempt, such as "Wrong email or password." */
  err?: string | null;
  /** The error is about the email and password: marks both fields. */
  wrong?: boolean;
};

/**
 * The sign-in form. After a wrong password it is sent back in answer to the POST (not by a
 * redirect), so the email stays filled in without going into the URL, and the cursor waits
 * in the emptied password field.
 */
export function LoginView({ google, next, email, err, wrong }: LoginViewProps) {
  return (
    <AuthCard title={t({ id: "signin.title", message: "Sign in" })} err={err}>
      <form method="post" className="grid gap-4">
        <input type="hidden" name="next" value={next} />
        <Field label={t({ id: "signin.email", message: "Email" })}>
          <Input
            name="email"
            type="email"
            required
            autoComplete="username"
            defaultValue={email}
            autoFocus={!email}
            aria-invalid={wrong || undefined}
            aria-describedby={wrong ? AUTH_ERROR : undefined}
            variant="inset"
          />
        </Field>
        <Field label={t({ id: "signin.password", message: "Password" })}>
          <PasswordInput
            name="password"
            required
            autoComplete="current-password"
            autoFocus={!!email}
            aria-invalid={wrong || undefined}
            aria-describedby={wrong ? AUTH_ERROR : undefined}
            variant="inset"
          />
        </Field>
        <Button type="submit" variant="raised" className="mt-2 h-11 w-full text-[15px]">
          {t({ id: "signin.submit", message: "Sign in" })}
        </Button>
      </form>
      {google && <Button asChild variant="outline" className="mt-3 h-11 w-full">
        <a href={`/login/google?next=${encodeURIComponent(next)}`}>{t({id:"signin.google",message:"Continue with Google"})}</a>
      </Button>}
    </AuthCard>
  );
}

export type VerifyViewProps = {
  /** The account signing in. */
  email: string;
  /** The error from the last code, such as "That code didn't work. 4 tries left." */
  err?: string;
};

export function VerifyView({ email, err }: VerifyViewProps) {
  return (
    <AuthCard title={t({ id: "verify.title", message: "Two-step verification" })} err={err}>
      <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
        <Trans id="verify.intro">
          Enter the 6-digit code from your authenticator app for <span className="font-medium text-foreground">{email}</span>.
        </Trans>
      </p>
      <form method="post" className="grid gap-4">
        <Field label={t({ id: "verify.code", message: "Code" })}>
          <CodeInput autoFocus aria-invalid={err ? true : undefined} aria-describedby={err ? AUTH_ERROR : undefined} />
        </Field>
        <Button type="submit" variant="raised" className="mt-1 h-11 w-full text-[15px]">
          {t({ id: "verify.submit", message: "Verify" })}
        </Button>
      </form>
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        <Trans id="verify.recovery_hint">
          No access to your app? Type one of your recovery codes (like <span className="font-mono">abcde-23456</span>) in the same box. Each one works once.
        </Trans>
      </p>
      <a href="/login" className="mt-3 inline-block text-xs font-medium text-muted-foreground underline-offset-4 hover:underline">
        {t({ id: "verify.other_account", message: "Use another account" })}
      </a>
    </AuthCard>
  );
}

export type SetupViewProps = {
  /** Whether SETUP_TOKEN is set. Without it, the screen says how to set one. */
  hasToken: boolean;
  err?: string;
  /** The field the error is about. */
  bad?: "token" | "password";
  /** The name from the last attempt. */
  name?: string;
  /** The email from the last attempt. */
  email?: string;
};

export function SetupView({ hasToken, err, bad, name, email }: SetupViewProps) {
  if (!hasToken) {
    return (
      <AuthCard title={t({ id: "setup.title_no_token", message: "Setup" })}>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t({ id: "setup.no_token", message: "Set a one-time setup token first, then reload this page:" })}
        </p>
        <pre className="mt-3 rounded-md bg-muted px-3 py-2 font-mono text-xs">npx wrangler secret put SETUP_TOKEN</pre>
        <p className="mt-3 text-xs text-muted-foreground">
          <Trans id="setup.no_token_local">
            Locally, put <code className="font-mono">SETUP_TOKEN=…</code> in <code className="font-mono">.dev.vars</code>.
          </Trans>
        </p>
      </AuthCard>
    );
  }
  const invalid = (f: "token" | "password") => (bad === f ? { "aria-invalid": true, "aria-describedby": AUTH_ERROR, autoFocus: true } : {});
  return (
    <AuthCard title={t({ id: "setup.title", message: "Create the admin account" })} err={err}>
      <form method="post" className="grid gap-4">
        <Field label={t({ id: "setup.token", message: "Setup token" })}>
          <PasswordInput name="token" kind="token" required variant="inset" {...invalid("token")} />
        </Field>
        <Field label={t({ id: "setup.name", message: "Your name" })}>
          <Input name="name" required defaultValue={name} variant="inset" />
        </Field>
        <Field label={t({ id: "setup.email", message: "Login email" })}>
          <Input name="email" type="email" required defaultValue={email} variant="inset" />
        </Field>
        <Field label={t({ id: "setup.password", message: "Password (10 characters or more)" })}>
          <PasswordInput name="password" minLength={10} required autoComplete="new-password" variant="inset" {...invalid("password")} />
        </Field>
        <Button type="submit" variant="raised" className="mt-2 h-11 w-full text-[15px]">
          {t({ id: "setup.submit", message: "Create admin account" })}
        </Button>
      </form>
    </AuthCard>
  );
}
