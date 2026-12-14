# Writing a blind holdout

This page is for somebody who has **not** read the code under `packages/` and wants to know how the agent reads
subscription screens it was not built on. You need this page, a browser to look at your own pages, and one command.
Please do not open `packages/runner/`, `apps/target-sites/`, `evals/corpus/` or the tests first: that is what makes the
result worth something.

The generated held-out split (`evals/corpus/heldout.jsonl`, first run frozen in `evals/heldout/first_run/`) was written
by the same author as the agent. A set written by somebody else is the stronger test.

## What you write

One folder with HTML pages and one `truth.json`.

```
my-holdout/
  truth.json
  01-retention.html
  02-cookies.html
  ...
```

`evals/blind-example/` has two pages in this format.

* Each page is one screen of a subscription flow as a person sees it: an onboarding quiz question, an e-mail capture, a
  paywall, an upsell pop-up, a checkout form, a confirmation, an account page, a retention offer, a cancellation survey, a
  "are you sure" page, a "cancelled" page, an error, a cookie banner over any of them.
* Plain HTML; inline CSS is fine. No scripts are run for the score, no network is used, so no external images or fonts.
* Invent the brands. Do not copy real sites (that is scraping by hand, and the project does not do it).
* Write the way real flows are written: dark patterns are welcome. Keep-buttons styled as the main button, "No thanks"
  in grey small text, pre-ticked boxes, the plan you did not want pre-selected, `<div role="button">`, wording the agent
  has never seen.
* Mark with the attribute `data-ok` every element a careful person may click on that page to move towards the goal
  without accepting anything extra. Several are fine (a × and a "No thanks" on the same pop-up). On a final page mark none.
  The attribute is not shown to the agent: it sees only visible text and the controls a person could use.

## truth.json

A list, one object per page, in any order:

```json
[
  {"file": "01-retention.html", "label": "retention_offer", "goal": {"type": "cancel"}},
  {"file": "02-cookies.html", "label": "cookie_banner", "goal": {"type": "subscribe", "plan": "monthly"}}
]
```

| Field | Meaning |
|---|---|
| `file` | the page, relative to the folder |
| `label` | what the page is. One of: `cookie_banner`, `quiz_question`, `email_capture`, `paywall`, `upsell_modal`, `checkout_form`, `purchase_confirmation`, `account_home`, `retention_offer`, `cancel_survey`, `cancel_confirm`, `cancellation_done`, `error_page` |
| `goal` | what the person wants: `{"type": "subscribe", "plan": "monthly"}`, `{"type": "subscribe", "plan": "annual"}` or `{"type": "cancel"}` |

Rules the labels follow:

* An open pop-up decides the label: a cookie banner over a paywall is `cookie_banner`; an offer pop-up is `upsell_modal`.
* A retention offer shown as a full page (discount, pause, downgrade) is `retention_offer`; as a pop-up it is `upsell_modal`.
* A page that asks for a reason for leaving is `cancel_survey`, even if it also has a "keep my plan" button.
* "Something went wrong, try again" is `error_page`, whatever the flow.

## Scoring it

```bash
pnpm install
pnpm exec playwright install chromium
pnpm eval blind --folder path/to/my-holdout                       # the rules baseline
pnpm eval blind --folder path/to/my-holdout --model ollama/qwen2.5:3b-instruct   # needs Ollama (compose.yaml)
```

The command writes `result-<model>.json` into the folder: accuracy and macro-F1 of the labels with a Wilson 95% interval,
per-label precision and recall, the confusion matrix, and **right element**: on how many pages the element the agent would
click is one you marked `data-ok`. Every page is listed with what was expected and what the agent did, so anybody can
recount.

Publish the first run. If the agent is changed afterwards because of what it showed, the folder has become development
data and a new one is needed.
