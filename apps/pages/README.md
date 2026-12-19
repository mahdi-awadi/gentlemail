# Use GentleMail on Cloudflare Pages

The [mail Worker](../mail/README.md) handles Email Routing, scheduled jobs, Durable Objects, D1 and R2. Pages provides a web address for the same app. Its advanced-mode `_worker.js` forwards requests through a private service binding, including sign-in, API calls, uploads and versioned assets. You only need Pages if you want a Pages site.

## Set up

1. Deploy the mail Worker from the [main branch](https://github.com/mahdi-awadi/gentlemail/tree/main/apps/mail) and complete `/setup`. Keep Email Routing pointed at that Worker. If you already deployed it, reuse the same Worker, database and bucket.
2. In **Workers & Pages**, create a **Pages** project from **mahdi-awadi/gentlemail**. Select production branch **main**, root directory **apps/pages**, framework preset **None**, build command **exit 0** and output directory **public**. Only the contents of `public` should be published.
3. Under **Settings → Bindings**, add a **Service binding** named `MAIL` targeting the deployed mail Worker in the same account. Set it for production and redeploy Pages. Until this binding exists, Pages returns HTTP 503. Keep untrusted preview builds disconnected from production mail.
4. Set `PUBLIC_URL` in the mail Worker's `wrangler.jsonc` to the chosen HTTPS Pages address and redeploy that Worker. For Google login, register that origin followed by `/login/google/callback` in Google Cloud. Keep secrets on the Worker.
5. Open `/login` on Pages and check the inbox. Browsers keep sessions separate by hostname. The data is shared. If you restrict access using Cloudflare Access, protect the Worker address as well.

## Test locally

With Node 24 and dependencies installed at the repository root, run these commands in one terminal.

```sh
cd apps/mail
pnpm run build
pnpm run db:migrate:local
pnpm exec wrangler dev --local --port 8791
```

From the repository root in another terminal, use the name from `apps/mail/wrangler.jsonc` in the service binding.

```sh
cd apps/pages
../mail/node_modules/.bin/wrangler pages dev public --service MAIL=my-gentlemail --compatibility-date 2026-08-01 --port 8793 --inspector-port 9253
```

Check that both ports show the same login or first-run setup page. Keep the two projects in separate directories so Pages does not use the mail Worker's Wrangler configuration.
