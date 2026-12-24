# ADR-134 — A customer with a known number becomes a contact

- **Status:** proposed
- **Date:** 2026-12-25
- **Extends:** ADR-113 §5 (matching contacts), ADR-115 (deals and tasks)
- **Question 1 of the product map.** Eyad started the batch without answering it separately; this follows the
  map's recommendation and is his to overrule.

## Context

ADR-113 links a customer to a contact only when the contact already exists. A person who writes on WhatsApp for
the first time has a verified number and still has no contact, so staff cannot open a deal and the agent has no
Sales record to work with.

## Decision

- When a message arrives and the channel supplies a phone number or an email, and no contact has it, one is
  created and linked in the same transaction.
- A visitor with neither stays anonymous. A name alone never creates or matches a contact.
- The name is the profile name, else the username, else the number or email. Staff can change it; a later
  message never overwrites it.
- Consent starts as unknown. A first message is not a yes to marketing.
- An archived contact with the same number is linked as it is, not duplicated and not brought back.
- The unique index on the workspace's phone numbers settles two messages that arrive together.

## Alternatives

- **A button for staff.** One more step on every conversation, and the agent still has nothing. Rejected.
- **A contact for every visitor.** Fills the list with people nobody can reach. Rejected.

## Consequences

- Contacts grow with traffic. Existing customers get a contact on their next message; nothing is backfilled.
- On a custom channel the number is whatever the connected system sends, which is signed by that system.
