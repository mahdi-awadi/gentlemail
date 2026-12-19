// Pages advanced mode. Keep the original host, cookies, request body and redirects.
// The mail Worker handles the app, its versioned assets and all storage.
export default {
  fetch(request, env) {
    if (!env.MAIL) {
      return new Response("Configure the MAIL service binding on Cloudflare Pages.", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
    return env.MAIL.fetch(request);
  },
};
