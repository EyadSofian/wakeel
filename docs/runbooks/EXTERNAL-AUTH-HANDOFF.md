# EXTERNAL-AUTH-HANDOFF

For the agent configuring Google Cloud and GitHub Developer. Companion to `auth-provider-setup.md`, which has the step-by-step console walkthrough. This page is the short version: the values, and what is still missing.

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

**This is settled and built.** better-auth is mounted at basePath `/v1/auth`, but only one of its paths is registered with Fastify: the callback. Its own sign-in, sign-up, session-listing, update-user and delete-user endpoints all return 404, and a test asserts each one, so the public surface stays the hand-written one. The library still owns the OAuth state, the PKCE verifier, the code exchange and the session cookie. These paths are final.

| Provider | Environment | Redirect / return URI |
|---|---|---|
| Google | production | `<API_ORIGIN>/v1/auth/callback/google` |
| Google | local | `http://localhost:3000/v1/auth/callback/google` |
| GitHub | production | `<API_ORIGIN>/v1/auth/callback/github` |
| GitHub | local | `http://localhost:3000/v1/auth/callback/github` |

Google also needs authorised JavaScript origins: `<STUDIO_ORIGIN>` and, for local work, `http://127.0.0.1:5173`.

GitHub accepts a localhost callback, so it can be tested locally without a tunnel.

## 4. Environment variables to set on the api service

| Variable | Secret | Notes |
|---|---|---|
| `GOOGLE_CLIENT_ID` | no | ends `.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | yes | |
| `GITHUB_CLIENT_ID` | no | from the OAuth app |
| `GITHUB_CLIENT_SECRET` | yes | |


Already set, per your Resend report, and not to be changed: `RESEND_API_KEY`, `AUTH_EMAIL_FROM` (`Wakeelk Accounts <accounts@notify.wakeelk.org>`). The repository now reads exactly those two names — it previously expected `EMAIL_FROM`, which has been corrected to match what you configured.

## 5. Scopes and consent

Google: `openid`, `userinfo.email`, `userinfo.profile`. **Nothing else** — any further scope triggers Google's verification review and delays launch. While the consent screen is unpublished, add a test user or sign-in fails for everyone.

## 6. Test accounts needed

- A Google account added as a test user on the consent screen.
- A GitHub account that is not already linked, to test first-time sign-up.

## 7. Expected cookie and callback behaviour

- The session cookie is `HttpOnly`, `SameSite=Lax`, `Secure`, path `/`, prefix `wakeel`, issued by the api origin.
- `SameSite=Lax` allows the cookie on the top-level redirect back from a provider, which is what OAuth needs.
- If the api and the Studio end up on different registrable domains, the session cookie will be third-party to the Studio and browsers will block it. **If `<API_ORIGIN>` and `<STUDIO_ORIGIN>` are not subdomains of one parent domain, say so**, because that changes the deployment, not just the configuration.
- GitHub may withhold a public email. The callback asks for the user:email scope, and an account with no usable address is refused rather than guessed at.
## 8. Current blockers

| Blocker | Owner | Blocks |
|---|---|---|
| api public origin unknown | browser agent | every callback URI, Google and GitHub registration |
| Studio public origin for this project unconfirmed | browser agent | Google JavaScript origins, cookie scoping |
| Google credentials not issued | browser agent | real Google sign-in |
| GitHub OAuth app not created | browser agent | real GitHub sign-in |
| No approved test recipient | product owner | any real email delivery |

Until the first two are answered, provider registration cannot proceed and both OAuth gates stay **BLOCKED**. The repository-side work that does not depend on them continues.
