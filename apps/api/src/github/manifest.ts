/** The pages GitHub sends the browser back to, all under the app's own origin. */
export function githubCallbackUrls(baseUrl: string) {
  const base = baseUrl.replace(/\/+$/, "")
  return {
    manifest: `${base}/api/github/manifest/callback`,
    oauth: `${base}/api/github/oauth/callback`,
    install: `${base}/api/github/install/callback`,
    webhook: `${base}/api/github/webhook`,
  }
}

/** GitHub caps an app's name at 34 characters. */
const NAME_MAX = 34

/**
 * What GitHub's manifest flow needs to create the app: name, urls and the
 * permissions merging needs. Outside production the host joins the name, so
 * a dev app and the real one never collide (names are unique on GitHub).
 */
export function buildManifest(input: { baseUrl: string; production: boolean }) {
  const base = input.baseUrl.replace(/\/+$/, "")
  const urls = githubCallbackUrls(base)
  const name = input.production
    ? "Müller Tracker"
    : `Müller Tracker (${new URL(base).host})`
  return {
    name: name.slice(0, NAME_MAX),
    url: base,
    redirect_url: urls.manifest,
    callback_urls: [urls.oauth],
    setup_url: urls.install,
    setup_on_update: true,
    public: true,
    // Webhooks come later (TRA-28): the url is there, the delivery is off.
    hook_attributes: { url: urls.webhook, active: false },
    default_permissions: {
      pull_requests: "write",
      contents: "write",
      checks: "read",
      statuses: "read",
      metadata: "read",
    },
  }
}

const ORG_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/

export function isOrgLogin(value: string) {
  return ORG_LOGIN.test(value)
}

/** Where the form is POSTed: the person's own account, or an organization's. */
export function manifestAction(
  webUrl: string,
  state: string,
  org?: string
): string {
  const base = webUrl.replace(/\/+$/, "")
  const path = org
    ? `/organizations/${encodeURIComponent(org)}/settings/apps/new`
    : "/settings/apps/new"
  return `${base}${path}?state=${encodeURIComponent(state)}`
}
