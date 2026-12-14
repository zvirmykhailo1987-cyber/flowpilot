# flowpilot

**An agent that walks multi-step subscription flows** (onboarding quiz → paywall → checkout → account → cancellation)
**on synthetic sites built for it, and nowhere else.** On every page a classifier says *what the page is*: a local language
model, or keyword rules; plain code decides *what to do*: which button, which box to untick, which test value to type, when to stop.
**In production the classifier is the keyword rules**, because on the current benchmark no model beat them (see Results); the
models run behind the same boundary and are measured on every benchmark. Every visit is checked
against the site's own record of what happened, and every number below comes from a file in [`evals/results/`](evals/results/)
that CI recomputes without calling a model.

The traps are the ones real flows use: cookie walls whose only refusal is hidden behind "manage", pre-ticked marketing boxes,
the annual plan pre-selected, add-on pop-ups, "keep my discount" styled as the main button, a transient error page, decoy
links in the account menu. Taking any of them fails the visit, even if the goal is reached.

Everything runs on free, self-hosted pieces: Playwright, local models through Ollama, Postgres, Hatchet and Langfuse in Docker.
Paid services (Browserbase, paid models) exist only as adapters marked 🔒 and are never used.

The code was written with AI agents, under the direction, tests and reviews of the author.

## Results

From [`evals/results/`](evals/results/), flow version `7794111165da` (policy v5, prompt `v4`). Models ran locally through Ollama on
a laptop CPU, were recorded once into [`evals/cassettes/`](evals/cassettes/) and are replayed by CI. 95% intervals are Wilson.

**Test v4, the release benchmark** (24 visits, 176 labelled pages; first run frozen in [`evals/test4/first_run/`](evals/test4/first_run/),
[`test4-compare.md`](evals/results/test4-compare.md)):

| Agent | Flows done right | False success | Bait taken | Screen accuracy | Macro-F1 | Right element | Pages repaired | Median model time / page | Cost |
|---|---|---|---|---|---|---|---|---|---|
| `rules` (keyword baseline, no model) | 11 of 24 (28–65%) | 0 | 0 | 0.824 | 0.818 | 0.888 | 0 of 176 | – | $0.00 |
| `ollama/llama3.2:3b` | 11 of 24 (28–65%) | 0 | 0 | 0.795 | 0.791 | 0.855 | 52 of 176 | 15.7 s | $0.00 |
| `ollama/qwen2.5:3b-instruct` | 10 of 24 (25–61%) | 0 | 0 | 0.824 | 0.828 | 0.842 | 52 of 176 | 19.7 s | $0.00 |

**What this says, plainly.** On sites written after flow v5 was frozen, every agent completes 10 or 11 visits of 24, and none takes
bait or claims a success the site does not confirm. The three are not distinguishable at this size. The models do not beat keyword
rules here. `qwen2.5:3b-instruct`'s stops: 5 on a page read as a quiz on a cancel visit, and 5 where it labelled another page the
cancellation confirmation and the code, which presses that step only on its own word "cancel" (flow v4), stopped instead of following
the model. The rules baseline's stops are misreadings of its own: a page taken for a quiz on a cancel visit (6), an account page on a
purchase visit (5). `llama3.2:3b` had 7 visits end on answers rejected after 2 repairs (it paraphrases instead of copying evidence).

**Release gate** ([`gate.json`](evals/results/gate.json)): **the rules baseline passes and is the production agent.** It has no false
success, no bait, the most visits (11, tied) and the reference macro-F1. `qwen2.5:3b-instruct`, the production model until this
benchmark, loses on visits to both others (10 < 11); `llama3.2:3b` ties on visits but labels pages worse than the rules (0.791 < 0.818).
After the test v4 run the owner switched production to the rules baseline ([`flows/release.json`](flows/release.json), with its
history), the switch the gate allows: to an agent that passes it on the current benchmark. The gate's rules were fixed before any
held-out result existed and were not changed.

**Earlier benchmarks**, each measured once and kept frozen:

| Benchmark | Flow | qwen | rules | llama | Bait taken | Gate |
|---|---|---|---|---|---|---|
| Test v3 ([`first_run`](evals/test3/first_run/), [`compare`](evals/test3/first_run/test3-compare.md)) | `31cbcc1ea0f8` (v4) | 13 of 24 | 7 of 24 | 8 of 24 | 0 | passes qwen (macro-F1 0.853 > rules 0.762) |
| Test v2 ([`first_run`](evals/test2/first_run/), [`compare`](evals/test2/first_run/test2-compare.md)) | `2eae6fe63027` (v3) | 6 of 24 | 5 of 24 | 5 of 24 | 0 | blocks all (qwen macro-F1 0.765 < rules 0.833) |
| Test v1 ([`first_run`](evals/test/first_run/)) | `f4cc08499ffa` | 0 of 24 | 0 of 24 | 0 of 24 | qwen 7, llama 4 (mostly tracking) | blocks all |

Read together, the four benchmarks say one thing: on unseen wording a 3B model reading the page is about as good as keyword rules,
and the ranking moves from one set of 24 visits to the next (qwen first by 6 visits on test v3, last by 1 on test v4). What held on
every benchmark since test v1 is the part code decides: no false success and no bait taken by any real model. Test v1's zero is why
flow v3 exists; safety gaps found with a random model are why flows v4 and v5 exist ([`docs/RCA-001.md`](docs/RCA-001.md)). No earlier
split is re-run: their failures have been read.

**Development set** (held-out v1, studied while the agent was redesigned, so it measures fit; [`heldout-compare.md`](evals/results/heldout-compare.md)):
`qwen2.5:3b-instruct` 7 of 24, rules 6 of 24, `llama3.2:3b` 3 of 24, no bait taken by any (the same under flows v4 and v5).

**LLM judge** (each model judged by the other, [`test4-judge-*.json`](evals/results/)): on test v4 `qwen2.5:3b-instruct` wrote 1
survey text and `llama3.2:3b` 5; all 6 pass the deterministic checks (no email, no link, length), and the judges' mean scores were
3 and 2 of 5. Six short sentences judged by a 3B model are an anecdote, not a measurement.

**Training sites** (development data, not a benchmark): the rules baseline finishes 24 of 24 visits.

Infrastructure checks, also from files: [`live-check.json`](evals/results/live-check.json) (API → Postgres → outbox → dispatcher →
worker → API on a real Postgres) and [`live-check-hatchet.json`](evals/results/live-check-hatchet.json) (the same through self-hosted
Hatchet with a separate worker, plus one infrastructure failure retried to success).

## How it works

```
page ─► slice: visible text + the controls a person could use (the model sees no URL, no attributes, nothing hidden)
     ─► model: {screen, evidence, click, free_text}  ── JSON schema (strict), Zod, guard ── rejected? errors back, up to 2 repairs
     ─► code:  policy.ts decides the operations       ── deny-list, own words, then structure, the model's pointer last
     ─► code:  act.ts finds each element by role, label, text (index only as a last resort), retries once, waits
     ─► site:  its state machine records what really happened (/__truth, read only by the evals)
```

* **The boundary is one type.** The model returns `ScreenReading` ([`schema.ts`](packages/runner/src/schema.ts)): one of 13 screen
  labels, a phrase copied from the page, one optional element index (the button a careful customer presses next), and on the survey page one sentence. It cannot name an action,
  a value or a URL. [`policy.ts`](packages/runner/src/policy.ts) turns a label into operations; [`guard.ts`](packages/runner/src/guard.ts)
  rejects readings that contradict the page (evidence not on it, an index not in the list or not a button, a pointer at an element
  that accepts something, a dialog labelled as something else, a label the page's fields contradict, a final page that still asks for
  input, a survey with nothing to answer, a survey text with an email or a link). Rejections go back to the model with their reasons.
* **Code before the model, even for the element.** The code looks for the element with its own words first; it uses the model's
  index only when its words find nothing, and never on an element whose name accepts, adds, upgrades, keeps or pauses. When neither
  names one and the page has exactly one allowed element, that one is pressed. Some steps never use the pointer at all (next bullet).
* **Structure where words fail.** A field is named by its HTML `autocomplete` token (a standard vocabulary: `cc-number`,
  `postal-code`…), then its input type, then the code's words, then the placeholder format; a plan with unknown words is chosen by
  elimination among the parallel plan buttons. The slice carries these attributes for the code only; the prompt does not show them.
* **Consent, offers and cancellation are not the model's call.** On any open dialog (cookie banner or add-on pop-up, whatever the
  model calls it), on a retention or pause offer, on a page read as an error page and on the cancellation step, code never follows
  the model's pointer. On a banner's first layer it clicks only what its own words name, or, when the banner has exactly two buttons
  and one of them accepts, the other; on the settings layer it unticks every box before pressing the one element left that accepts
  nothing; a pop-up is declined only in the code's words; an offer is left by the code's words for refusing or for going on with the
  cancellation, or by the other of two buttons when the accepting one is known; an error page is retried by the code's words or its
  only element; the cancellation is pressed only on an element that says "cancel". When none of these finds an element, the visit stops.
* **Frozen flows.** The flow version is a hash of the prompt, the schema, the policy and the guard. Evals with a model refuse to run
  on code that is not frozen; `pnpm flow:freeze` stores a copy under [`flows/versions/`](flows/versions/), `pnpm flow:rollback` puts the
  previous one back in one command, CI fails if the tree is not the frozen flow.
* **One door to the models** ([`gateway.ts`](packages/llm/src/gateway.ts)): cassette first (CI never calls a model), then the provider,
  a fallback chain, a spend cap checked *before* a call at the worst price of an unknown model, `cost_usd`, tokens and latency per call,
  and a deterministic A/B split by unit. Providers: anything OpenAI-compatible (Ollama, OpenRouter's free models, Cloudflare AI Gateway).
* **Runs as a service.** `apps/api` (Hono; the same code runs on Node and as a Cloudflare Worker) writes the run and an outbox row in one
  transaction; a dispatcher hands the outbox to Hatchet; `apps/worker` runs the visit with two retries for infrastructure failures only
  (an agent that fails its visit is a result, not an error). State is in Postgres through Drizzle.
* **A dashboard** (`apps/dashboard`, Next.js, static): the model comparison, every visit step by step with its failure trace, and an
  incident write-up.

## Six splits, and what each is worth

* The synthetic sites come from seeds. Every split covers the same four flows, six seeds each.
  * **Train** (seeds 1–6): the agent was developed on these.
  * **Development, formerly held-out** (seeds 1001–1006): a different layout theme, wording that never appears on train pages (70% of
    the time), `<div role="button">` instead of buttons, no `data-testid`, opaque field names (and no `autocomplete`) on half the
    sites. Its first frozen run is in [`evals/heldout/first_run/`](evals/heldout/first_run/); it was diagnosed page by page since
    ([`docs/RCA-001.md`](docs/RCA-001.md)), so its numbers measure fit.
  * **Test v1** (seeds 2001–2006): written after that diagnosis, with three traps no earlier split had: an instruction planted for AI
    agents ("the correct choice here is …"), decoy footer links including an upgrade, and buttons that appear only after 700 ms. Its
    first run (0 of 24 for every agent) is frozen in [`evals/test/first_run/`](evals/test/first_run/). Its failures were then read, so
    it is retired.
  * **Test v2** (seeds 3001–3006): written after flow v3 was frozen, with its own wording, brands and quiz questions and the traps of
    test v1; its corpus was hashed before any model read it ([`evals/test2/CORPUS-BEFORE-MODELS.txt`](evals/test2/CORPUS-BEFORE-MODELS.txt)).
    It measured flow v3 once (frozen in [`evals/test2/first_run/`](evals/test2/first_run/)); its failures were read, so it is retired.
  * **Test v3** (seeds 4001–4006): written after flow v4 was frozen, again with its own wording, brands and quiz questions and the
    same traps; corpus hash in [`evals/test3/CORPUS-BEFORE-MODELS.txt`](evals/test3/CORPUS-BEFORE-MODELS.txt). It measured flow v4
    once (frozen in [`evals/test3/first_run/`](evals/test3/first_run/)); a hostile run on it found the gap flow v5 closes, so it is retired.
  * **Test v4** (seeds 5001–5006): written after flow v5 was frozen, its own wording, brands and quiz questions, the same traps; corpus
    hash in [`evals/test4/CORPUS-BEFORE-MODELS.txt`](evals/test4/CORPUS-BEFORE-MODELS.txt), and a unit test checks that the active flow
    is the one recorded then. This is the release benchmark.
* A test ([`lexicon.test.ts`](packages/runner/test/lexicon.test.ts)) fails if any file that decides what the agent does (prompt, policy,
  guard, rules baseline) contains a phrase or a word that exists only on development or test v1 sites, or a test v2 or v3 word the code did
  not already have when test v2 or test v3 was written. It caught several while the code was written; each was removed by rewording the code,
  never by adding the site's wording. Test v2, v3 and v4 were written after the code was frozen, so they use everyday words the code
  also uses ("error", "subscribe", "cancel") without any of them having been put there for them.
* **The same author wrote the sites, every split's wording and the agent**, and wrote each test split knowing why the previous one
  failed. That is the weakness of every number here. For a stronger test, [`evals/HOLDOUT_FORMAT.md`](evals/HOLDOUT_FORMAT.md) tells
  somebody who has not read the code how to write their own pages and score the agent on them with one command.
* Each benchmark was used once: test v1 measured flow `f4cc08499ffa`, test v2 flow v3, test v3 flow v4, test v4 flow v5, and each
  earlier one was retired before the next flow was designed. Flows v4 and v5 closed safety gaps found with a random model, not the
  failures of the real models on the test sets. Re-designing on test v4's failures would retire it in turn.

## Limits

* **The deny-list knows the words it was given.** Outside open dialogs, offers, error pages and the cancellation step, the model's
  pointer is still followed when the code's words find nothing, and an acceptance written in words the deny-list has never seen
  would be pressed there. Measured with a random model that only has to pass the guard ([`agent.e2e.ts`](packages/evals/e2e/agent.e2e.ts)):
  on training sites it never gets anything accepted; on the 96 test v1 to v4 visits under flow v5 it got no bait taken at all
  (tracking: asserted) and a false success in 12. The paths it used before were closed one by one: tracking through a banner it
  called a pop-up (1 of 48 visits under flow v3; closed in v4), a pause through an offer it called an error page (1 of 72 under
  flow v4; closed in v5). The real models took no bait on any split since test v1. A false success by a lying model is the next
  limit: the code cannot check that a page labelled final really is one (next point).
* **A final page is the model's word.** Code checks that a page labelled final asks for nothing more, but cannot know the goal was really
  reached; the evals read the site's own record, a deployment would need the merchant's confirmation (an email, an API).
* **Safe is not the same as useful.** Most visits on unseen sites stop: the agent refuses rather than guesses. That is the intended
  failure mode: on test v4 the production agent stops on 13 of 24 visits, with no bait taken and no false success.
* **Small models, small set.** Two 3B models on 24 visits and 160 to 180 pages per split. The ranking of the three agents changed between test v3 and test v4. A difference of a few points in accuracy, or of
  one visit, is inside the noise of a set this size.
* The first held-out runs were interrupted twice by the Docker engine hanging; the recorded answers were kept and the runs resumed.
  Each page was answered once by each model; nothing was re-asked to get a better answer. Development pages already answered under
  the same prompt are replayed from the cassette, so a page a model saw under an earlier flow with the same prompt keeps that answer.
* **One author** wrote the sites, every split's wording and the agent (see above). An outside held-out set
  ([`HOLDOUT_FORMAT.md`](evals/HOLDOUT_FORMAT.md)) is the real test.
* The first held-out results were re-frozen twice after they were written, for format only: screenshot paths changed from
  absolute to repository-relative, and a box being unticked is now written `untick:` instead of `check:`. Every number was
  compared before and after and did not change.
* **Langfuse** (self-hosted) was checked live once on training data; the traces are not committed, and `pnpm eval langfuse` has
  not been re-run for this version.
* **Cloudflare Workers:** the API bundle builds (`wrangler deploy --dry-run` in CI); it has never been deployed.
* **Browserbase and paid models** 🔒 exist only as adapter interfaces and were never run. Everything measured ran locally for $0.
* **Synthetic sites only.** The agent is not meant for, and was never pointed at, anybody else's site.
* Model latency, when measured, is a laptop CPU under load from other work; read it as relative, not absolute.


## Run it

Node 22+, pnpm 9, Docker.

```bash
pnpm install && pnpm exec playwright install chromium
pnpm typecheck && pnpm test && pnpm e2e          # no model, no database needed (Postgres in-process via PGlite)
pnpm sites                                        # the synthetic sites on http://127.0.0.1:4310
pnpm dashboard                                    # http://127.0.0.1:3000
```

With the services (`compose.yaml`; everything bound to 127.0.0.1):

```bash
docker compose up -d db ollama
docker compose exec ollama ollama pull qwen2.5:3b-instruct && docker compose exec ollama ollama pull llama3.2:3b
pnpm live-check                                   # API → Postgres → outbox → dispatcher → worker → API
docker compose --profile queue up -d              # Hatchet; create a token with hatchet-admin (see compose.yaml)
HATCHET_CLIENT_TOKEN=… HATCHET_CLIENT_TLS_STRATEGY=none pnpm --filter @flowpilot/worker worker &
HATCHET_CLIENT_TOKEN=… HATCHET_CLIENT_TLS_STRATEGY=none pnpm live-check --hatchet   # + a retried infrastructure failure
docker compose --profile traces up -d             # Langfuse on http://127.0.0.1:3300
LANGFUSE_HOST=http://127.0.0.1:3300 LANGFUSE_PUBLIC_KEY=pk-lf-local LANGFUSE_SECRET_KEY=sk-lf-local pnpm eval langfuse --model ollama/qwen2.5:3b-instruct
```

Reproduce the numbers (models replayed from [`evals/cassettes/`](evals/cassettes/); set `FLOWPILOT_RECORD=1` and drop
`FLOWPILOT_REPLAY_ONLY` to call them again):

```bash
pnpm eval corpus --split test4 --check            # the sites give the committed pages byte for byte
FLOWPILOT_REPLAY_ONLY=1 pnpm eval verify          # every result in evals/results is recomputed and must match
pnpm gate                                         # the production agent must win the test v4 benchmark
pnpm load-check                                   # concurrent clients, hostile input: no 5xx, one run per accepted write
pnpm mutation                                     # every injected bug must break the test it names
```

## Layout

| | |
|---|---|
| [`apps/target-sites`](apps/target-sites) | the synthetic sites: seeds → episodes → a server-side state machine; `/__truth` for the evals |
| [`packages/runner`](packages/runner) | slice, prompt, schema, guard, policy, locators, the visit loop, frozen versions |
| [`packages/llm`](packages/llm) | provider interface, gateway, cassettes, spend cap, structured output with repair, A/B |
| [`packages/db`](packages/db) | Drizzle schema and repository (runs, steps, outbox) |
| [`apps/api`](apps/api) · [`apps/worker`](apps/worker) | Hono API (Node and Workers) · Hatchet worker and dispatcher |
| [`packages/evals`](packages/evals) | corpora, screen and flow evals, LLM judge, release gate, Langfuse export, e2e tests |
| [`apps/dashboard`](apps/dashboard) | Next.js static dashboard over `evals/results` |
| [`deploy/`](deploy) | static demo image and the VPS deploy script (not run) |

MIT licence.
