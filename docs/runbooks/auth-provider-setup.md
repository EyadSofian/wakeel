# Authentication provider setup — handoff

For whoever configures the external accounts (Resend, Google Cloud, Apple Developer). Nothing on this page is a secret, and nothing here should be answered by guessing: every value is either given below or must come from the provider's console.

Status: the repository side is partly built. Email templates and transport are done and tested; the Google and Apple wiring is not written yet, and is waiting on the decision in "One decision needed first". Real delivery and real provider sign-in are **BLOCKED** until the steps below are done and the credentials are handed over.

**Never paste a secret into a pull request, an issue, a chat message or a file in this repository.** Secrets go into the deployment's environment variables only.

## Environments

| Environment | API base URL (`API_PUBLIC_URL`) | Studio origin (`STUDIO_ORIGIN`) |
|---|---|---|
| Local development | `http://localhost:3000` | `http://127.0.0.1:5173` |
| Production | the api service's public URL, e.g. `https://api.wakeelk.org` | e.g. `https://studio.wakeelk.org` |

Confirm the two production hostnames before creating anything in a provider console — every callback URL below is built from `API_PUBLIC_URL`, and providers match them **exactly**, including scheme, host, port and trailing path.

---

## 1. Resend (transactional email)

Needed for: email verification, password reset.

### What to do

1. Create or open the Resend account for Wakeelk.
2. Add `wakeelk.org` as a sending domain. Prefer a subdomain such as `notify.wakeelk.org` so the root domain's own mail is unaffected.
3. Resend will show DNS records to add at Hostinger. Expect:
   - a `TXT` record for SPF,
   - one or more `CNAME` records for DKIM,
   - optionally a `TXT` record for DMARC.
   Add them exactly as shown, then press verify in Resend and wait for every record to go green.
4. Create an API key with **sending permission only**. Do not create a full-access key.
5. Hand over the key through the deployment's environment settings, not through a message.

### Environment variables the repository expects

| Variable | Required | Example | Notes |
|---|---|---|---|
| `RESEND_API_KEY` | for sending | `re_…` | Secret. Without it the api still starts, and the email service reports itself not ready. |
| `AUTH_EMAIL_FROM` | for sending | `Wakeelk Accounts <accounts@notify.wakeelk.org>` | The domain must be the verified one. |
| `AUTH_EMAIL_REPLY_TO` | optional | `help@wakeelk.org` | Where replies go. |

All three are optional by design: a deployment without them runs normally and refuses to send with `email_not_configured`, naming the missing variable. It never silently drops a password reset.

### Please report back

- The exact verified sending domain.
- The exact `AUTH_EMAIL_FROM` value to use.
- Whether DMARC was added, and at what policy.
- A test recipient address we may send to. **Do not use a real customer address.**

---

## 2. One decision needed first (affects both Google and Apple)

better-auth is used here as a **library, not as a router**: `packages/auth/src/auth.ts` calls `auth.api.signUpEmail`, `signInEmail`, `signOut` and `getSession` directly, and deliberately never exposes better-auth's own HTTP routes, so the api's public surface stays the hand-written one in `apps/api/src/routes/auth.ts`.

OAuth needs a callback URL that a browser is redirected back to, which means one of:

- **A.** Mount better-auth's handler under `/api/auth/*`. Cheapest, but it publishes better-auth's entire route surface, including endpoints we have chosen not to offer. It widens the authenticated attack surface for a convenience.
- **B.** Serve two explicit routes of our own, `/v1/auth/callback/google` and `/v1/auth/callback/apple`, and set each provider's `redirectURI` option so better-auth builds the same URL. Keeps the existing convention and publishes only what we intend.

**Recommendation: B**, and the URLs below assume it. If that changes, every URL on this page changes with it, so the choice must be settled before anything is registered in a provider console.

---

## 3. Google

Needed for: "Continue with Google".

### Authorised redirect URIs

| Environment | Redirect URI |
|---|---|
| Local development | `http://localhost:3000/v1/auth/callback/google` |
| Production | `https://<api host>/v1/auth/callback/google` |

### Authorised JavaScript origins

| Environment | Origin |
|---|---|
| Local development | `http://127.0.0.1:5173` |
| Production | the `STUDIO_ORIGIN` value |

### What to do

1. In Google Cloud Console, pick or create the Wakeelk project.
2. Configure the OAuth consent screen:
   - User type **External**.
   - App name `Wakeelk`, support email, and the developer contact email.
   - Authorised domain `wakeelk.org`.
   - Scopes: **only** `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. Nothing else — any further scope triggers Google verification and delays launch.
   - Add a test user while the app is unpublished, otherwise sign-in fails for everyone else.
3. Create credentials → OAuth client ID → **Web application**.
4. Add the redirect URIs and JavaScript origins exactly as above.
5. Hand over the client ID and client secret through the deployment's environment settings.

### Environment variables

| Variable | Example | Notes |
|---|---|---|
| `GOOGLE_CLIENT_ID` | `…apps.googleusercontent.com` | Not secret, but configured the same way. |
| `GOOGLE_CLIENT_SECRET` | `GOCSPX-…` | Secret. |

### Please report back

- Whether the consent screen is still in testing or has been published.
- The test user address.
- Confirmation that only the three scopes above are requested.

---

## 4. Apple

Needed for: "Continue with Apple". More involved than Google, and it requires a paid Apple Developer account.

### Return URL

| Environment | Return URL |
|---|---|
| Production | `https://<api host>/v1/auth/callback/apple` |

Apple **rejects `http://` and rejects `localhost`**. Local development against a real Apple sign-in therefore needs a public HTTPS tunnel, or it is tested in a deployed environment only. That is an Apple rule, not a choice we are making.

### What to do

1. In the Apple Developer portal, under Identifiers:
   - Create an **App ID** if there is not one, and enable **Sign in with Apple**.
   - Create a **Services ID** — this is what the web client uses. Its identifier becomes `APPLE_CLIENT_ID`, for example `org.wakeelk.studio`.
2. Configure the Services ID:
   - Domains and subdomains: the api host, without a scheme, e.g. `api.wakeelk.org`.
   - Return URLs: the production return URL above, exactly.
3. Under Keys, create a key with **Sign in with Apple** enabled, tied to the App ID. Download the `.p8` file — **Apple lets you download it once**. Note the Key ID.
4. Note the Team ID from the account's membership page.
5. Hand over the Team ID, Key ID, Services ID and the `.p8` contents through the deployment's environment settings.

### Environment variables

| Variable | Example | Notes |
|---|---|---|
| `APPLE_CLIENT_ID` | `org.wakeelk.studio` | The **Services ID**, not the App ID. |
| `APPLE_TEAM_ID` | 10 characters | |
| `APPLE_KEY_ID` | 10 characters | |
| `APPLE_PRIVATE_KEY` | contents of the `.p8` | Secret. Environment variable only — never a file in this repository. Keep the newlines, or escape them as `\n` consistently. |

Apple does not issue a static client secret: it is a short-lived JWT signed with that key, which the repository will generate.

### Two Apple behaviours worth knowing before testing

- **The user's name is sent only on the very first authorisation.** Test with an Apple ID that has never authorised this Services ID, or the account will be created without a name. To retest, remove the app under Apple ID settings → Sign in with Apple first.
- **Private email relay**: users may hide their address, and we receive a `@privaterelay.appleid.com` one. It is a real, deliverable address and must be stored as given. Our email sending domain may need to be registered with Apple for relayed mail to arrive.

### Please report back

- The exact Services ID.
- Whether the return URL was accepted without complaint.
- Whether the sending domain was registered for Apple's private relay.

---

## What is explicitly not wanted

- No Microsoft provider.
- No extra Google scopes.
- No full-access Resend key.
- No changes to production Railway configuration or DNS beyond the Resend records above.
- No credential pasted anywhere in this repository.

## Definition of done for this handoff

- Resend domain verified, all DNS records green, key issued.
- Google OAuth client created, redirect URIs and origins registered, consent screen configured.
- Apple Services ID and key created, return URL registered.
- Every environment variable above set in the target deployment.
- The values in the "report back" lists returned.

Until all of that is true, provider sign-in and real email delivery are reported as **BLOCKED**, never as passing.
