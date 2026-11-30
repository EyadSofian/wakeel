# EXTERNAL-AUTH-HANDOFF

For the agent configuring Google Cloud and Apple Developer. Companion to `auth-provider-setup.md`, which has the step-by-step console walkthrough. This page is the short version: the values, and what is still missing.

Nothing here is a secret. Secrets go into Railway's service variables, never into this repository.

## 1. One value blocks everything: the api's public origin

Every callback URI below is built from the api service's public origin, and **I do not have it**.

- The repository records a Studio URL for an earlier pilot, `https://studio-production-487a9416.up.railway.app`, but no api URL, and that pilot may be a different Railway project from `c7d6bd2b-4423-4055-a150-2b2e91330424`.
- Railway gives a service its public domain only once one is generated, so this cannot be derived from the project id.

**Please report the api service's public domain** from the `production` environment of project `c7d6bd2b-4423-4055-a150-2b2e91330424`, service `api`. Everything below is written against `<API_ORIGIN>`; substitute it and the values are final.

Registering a guessed URL in a provider console costs a re-registration later, so this is worth one round trip.

## 2. Origins

| Name | Value | Status |
|---|---|---|
| `<API_ORIGIN>` | the api service's public https origin | **unknown — please supply** |
| `<STUDIO_ORIGIN>` | the studio service's public https origin | **please confirm for this project** |
| Local api | `http://localhost:3000` | fixed |
| Local studio | `http://127.0.0.1:5173` | fixed |

Both must also be set as the api's `API_PUBLIC_URL` and `STUDIO_ORIGIN` environment variables, because the app builds its own callback URL from the first and refuses sign-in from any origin but the second.

## 3. Callback URIs to register

These assume the decision recorded in `auth-provider-setup.md` §2: the app serves two narrow callback routes of its own rather than publishing better-auth's whole router. That decision is still open for owner confirmation; if it flips, these paths change.

| Provider | Environment | Redirect / return URI |
|---|---|---|
| Google | production | `<API_ORIGIN>/v1/auth/callback/google` |
| Google | local | `http://localhost:3000/v1/auth/callback/google` |
| Apple | production | `<API_ORIGIN>/v1/auth/callback/apple` |

Google also needs authorised JavaScript origins: `<STUDIO_ORIGIN>` and, for local work, `http://127.0.0.1:5173`.

Apple rejects `http://` and rejects `localhost`, so Apple cannot be tested locally without a public HTTPS tunnel. Expect to verify Apple in the deployed environment only.

## 4. Environment variables to set on the api service

| Variable | Secret | Notes |
|---|---|---|
| `GOOGLE_CLIENT_ID` | no | ends `.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | yes | |
| `APPLE_CLIENT_ID` | no | the **Services ID**, e.g. `org.wakeelk.studio` — not the App ID |
| `APPLE_TEAM_ID` | no | 10 characters |
| `APPLE_KEY_ID` | no | 10 characters |
| `APPLE_PRIVATE_KEY` | yes | contents of the `.p8`, newlines preserved |

Apple issues no static client secret; it is a short-lived JWT the app signs with that key.

Already set, per your Resend report, and not to be changed: `RESEND_API_KEY`, `AUTH_EMAIL_FROM` (`Wakeelk Accounts <accounts@notify.wakeelk.org>`). The repository now reads exactly those two names — it previously expected `EMAIL_FROM`, which has been corrected to match what you configured.

## 5. Scopes and consent

Google: `openid`, `userinfo.email`, `userinfo.profile`. **Nothing else** — any further scope triggers Google's verification review and delays launch. While the consent screen is unpublished, add a test user or sign-in fails for everyone.

## 6. Test accounts needed

- A Google account added as a test user on the consent screen.
- An Apple ID that has **never** authorised this Services ID, because Apple sends the user's name only on first authorisation. To retest, remove the app under Apple ID settings → Sign in with Apple first.
- An approved recipient address for email delivery testing. **Not a real customer address.** No mail has been sent yet and none will be until you name one.

## 7. Expected cookie and callback behaviour

- The session cookie is `HttpOnly`, `SameSite=Lax`, `Secure`, path `/`, prefix `wakeel`, issued by the api origin.
- `SameSite=Lax` allows the cookie on the top-level redirect back from a provider, which is what OAuth needs.
- If the api and the Studio end up on different registrable domains, the session cookie will be third-party to the Studio and browsers will block it. **If `<API_ORIGIN>` and `<STUDIO_ORIGIN>` are not subdomains of one parent domain, say so**, because that changes the deployment, not just the configuration.
- Apple posts its callback as `form_post`, not a GET with query parameters. That is handled by the library, but it means the callback route must accept POST.

## 8. Current blockers

| Blocker | Owner | Blocks |
|---|---|---|
| api public origin unknown | browser agent | every callback URI, Google and Apple registration |
| Studio public origin for this project unconfirmed | browser agent | Google JavaScript origins, cookie scoping |
| Callback architecture decision unconfirmed | product owner | final URI paths |
| Google credentials not issued | browser agent | real Google sign-in |
| Apple Services ID and key not issued | browser agent | real Apple sign-in |
| No approved test recipient | product owner | any real email delivery |

Until the first two are answered, provider registration cannot proceed and both OAuth gates stay **BLOCKED**. The repository-side work that does not depend on them continues.
