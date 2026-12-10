# Email QA against the Mailtrap sandbox

How to run the account-lifecycle email tests end to end, where the message really is sent, really is delivered, and the link inside it really is redeemed — without anything reaching a person.

## What this proves, and what it does not

A sandbox has no onward delivery: Mailtrap accepts the message and holds it. So a green run here proves the **application** end of the chain — the message is generated correctly, addressed correctly, carries a working link, and that link behaves correctly when redeemed.

It proves **nothing about Resend**. Deliverability, DNS, DKIM alignment and whether mail reaches a real inbox are a separate gate and need an approved recipient. Do not read a passing sandbox run as a passing production-delivery run.

## Resend is untouched

`createEmailService`, which is what the running api calls, still returns the Resend transport and reads only `RESEND_API_KEY` and `AUTH_EMAIL_FROM`. It does not know the sandbox exists, and no environment variable can divert live sending into it. A unit test asserts that.

The sandbox transport is only ever constructed by the test stack. That is the whole of the isolation.

## What is needed to run it

Three values, from the Mailtrap account that owns the **Wakeelk Auth QA** sandbox (id `5062184`):

| Variable | Where it comes from |
|---|---|
| `MAILTRAP_API_TOKEN` | Mailtrap → Settings → API Tokens. A token scoped to the sandbox is enough; it does not need sending-domain or account-admin rights |
| `MAILTRAP_ACCOUNT_ID` | the number in the Mailtrap dashboard URL, `mailtrap.io/accounts/<id>/...` |
| `MAILTRAP_INBOX_ID` | `5062184` |

### How to hand them over

Put them in the environment of whoever runs the tests. **Not** in this repository, not in a pull request, not in a chat message, and not in a test report.

- Locally: a shell export, or an untracked `.env.local` outside version control.
- In CI: repository or organisation secrets, injected as environment variables.

I do not have these values and have not asked for them to be pasted anywhere. Until they are present, the sandbox suite **skips** rather than fails, so `pnpm check` is unaffected and nobody has to hold a secret to run everything else.

## Running it

```bash
export MAILTRAP_API_TOKEN=...
export MAILTRAP_ACCOUNT_ID=...
export MAILTRAP_INBOX_ID=5062184

pnpm --filter @wakeel/api exec vitest run test/email-sandbox.e2e.test.ts
```

Every run uses a disposable Postgres container and freshly generated addresses, so no existing account is touched.

The suite always reports whether it ran. The last test prints either *credentials are present, so the sandbox tests ran* or *no credentials, so they were skipped*, which is there so a skipped suite is never mistaken for a passing one.

## What it checks

**Verification** — registration, the request for a link, the message appearing in the sandbox addressed to the right person from `accounts@notify.wakeelk.org`, the Studio link inside it, redeeming that link, the account flipping to verified, and a tampered token being refused.

**Password reset** — the request, the message, the `reset-password?token=` link pointing at the Studio and not the api, redeeming it, the new password working, the old one failing, every session from before the reset being dead, and the link refusing a second use.

**No enumeration** — asking to reset an address that has no account produces a 202 and, after waiting longer than delivery needs, no message at all in the sandbox.

## If the token cannot use the HTTP API

The transport posts to `https://sandbox.api.mailtrap.io/api/send/{inbox}`, which is the natural fit because the rest of the email module already speaks HTTP and it needs no new dependency.

The same sandbox also accepts SMTP on `sandbox.smtp.mailtrap.io:2525` with STARTTLS. If the issued token turns out not to cover the HTTP sending API, say so and the transport gains an SMTP sibling; that is a contained change to one file, though it does mean either a small SMTP client or a mail dependency, which is why it was not the first choice.

## Free-plan limits worth knowing

One private sandbox, and a message-per-month cap. Each test run sends a handful of messages, so ordinary use is fine, but a long CI loop would consume the allowance. The suite empties nothing by default; call `clear()` on the inbox reader if a run needs a clean sandbox.

---

# Email: which service sends what

Three services, three jobs, and they do not overlap.

| | Address | Sends | Read by |
|---|---|---|---|
| Hostinger | `contact@wakeelk.org` | nothing automatic | people |
| Resend | `accounts@notify.wakeelk.org` | verification, password reset | nobody; it is a sender |
| Mailtrap | the `Wakeelk Auth QA` sandbox | test runs only | the test that sent it |

**Hostinger is for replies, not for sending.** It is the address on the website, on invoices and
wherever a customer expects a person. It is never the sender of account email and its SMTP
credentials never reach the api or the browser: a mailbox people read is not a delivery channel,
and giving it one couples support to transactional reputation.

**Resend sends everything the product generates**, from `accounts@notify.wakeelk.org`. The
subdomain is the point: whatever happens to marketing or bulk reputation on `wakeelk.org`, a
password reset still arrives. `createEmailService` reads `RESEND_API_KEY` and `AUTH_EMAIL_FROM` and
knows about no other provider, which a test asserts.

**Mailtrap accepts and holds.** It has no onward delivery, so nothing reaches a person. Only the
test stack ever constructs it; no environment variable can divert live sending into it.

## Reply-to, and why these messages have none

`AUTH_EMAIL_REPLY_TO` is deliberately unset in production.

Both messages that exist today — confirm your address, reset your password — are security
messages. A reply to one is not a conversation anyone is waiting on, and offering a reply-to would
promise an answer nothing is set up to give. A template that genuinely expects a human answer sets
its own reply-to; that is why the transport takes one per message rather than reading a global.

The contact address lives in one place, `BRAND.contactEmail`, so a support link added later picks
it up rather than spelling it out again.

## The QA alias

`auth-test@wakeelk.org` is internal. It never appears in a template, a page or a report that a
customer could see.
