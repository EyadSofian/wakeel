# ADR-073 — The fast model answers small talk only

Status: proposed (Eyad, 2026-12-01: the bot must reach enterprise quality; a wrong answer is worse than a slow one) · Date: 2026-12-01 · Amends: ADR-068, ADR-072

## Context

ADR-068 sends the first call of a turn to the node's fast model (`gpt-6-luna`) when ADR-065 picks effort `none`, and ADR-072 keeps that to the first two customer messages. ADR-068 named the risk: the small model may invent facts instead of looking them up.

The acceptance run on 2026-12-01 (26/31 customer cases) shows it happening. Four of the five failures were first messages that went to luna, which answered at once without any lookup:

| Customer message | Luna's reply |
|---|---|
| ايه الكورسات اللي في مسار الكهرباء؟ | A list of the track's courses written from nothing, missing Light Current |
| عندكم كورس جراحة القلب المفتوح؟ | A greeting that ignored the question |
| السلام عليكم، أنا من مصر. بكام كورس البريمافيرا؟ | "I'll show you the prices in Egypt", then nothing |
| إيه الكورسات اللي في مسار BIM؟ | The same pattern |

The rule "first two messages and no judgement" admits any short question, and a short question is exactly the kind that needs data.

## Options

1. **Drop the fast model.** Every greeting costs a terra call (about 2.3 s instead of about 1.1 s).
2. **Escalate after the fact**: when luna ends a turn with a promise and no action, run the main model. It catches the promise but not the invented list, which looks like a finished answer.
3. **Send the fast model only small talk** *(chosen)*: greetings, thanks, goodbyes and "my name is …", recognised by a fixed list in Arabic (MSA, Egyptian, Gulf) and English. Everything else goes to the node's model.

## Decision

- `fastModelAllowed` requires `isSmallTalk(latest)` as well as the first-two-messages rule.
- `isSmallTalk` normalises the text (case, diacritics, tatweel, alef/yaa/taa marbuta, punctuation and emoji) and removes known greeting, thanks and goodbye phrases, intensifiers ("جدا", "اوي") and a vocative ("يا ماجد"). It is small talk when nothing is left, or when what is left is "اسمي …" / "my name is …" in at most four words.
- "تمام", "ماشي", "طيب" and "ok" are not small talk: after "shall I show the prices?" they are a yes that needs a lookup.
- Pure and deterministic; no model call decides.

## Consequences

- Questions, course names, countries, fields and confirmations always reach the model that looks data up, so the fast model can no longer state a fact.
- First replies to real questions cost a terra call again (about 1 s slower at p50 than luna). Greetings and thanks stay fast.
- Messages that mix a greeting with a question ("السلام عليكم، بكام PMP؟") are not small talk, as ADR-068 option 4 required.
- The list is closed. A greeting it misses goes to the main model, which is slower but still correct.
