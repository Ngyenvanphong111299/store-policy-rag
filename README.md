# Veyra Dewlight — Cited RAG Shopper Assistant

**One-line pitch:** A production-shaped retrieval-augmented assistant that answers questions about a *fictional* skincare catalog and policies — with hybrid search, clickable citations, and honest “I don’t know” refusals (not a ChatGPT wrapper).

![Chat UI with answer, citations, and retrieved chunks](public/screenshots/chat-demo.png)

*Portfolio project by **Phong Nguyen** (Next.js · e-commerce · AI integration). MIT licensed. English only. All brand data is fictional.*

---

## Problem

Shoppers ask messy questions (“Is overnight shipping OK for a PO Box?”, “Which products have oat?”, “Can I use retinol while pregnant?”). A generic chatbot will invent SKUs, prices, and policies. A useful store assistant must:

1. Retrieve the right catalog/policy passages
2. Answer only from those passages
3. Cite the source section
4. Refuse when the corpus does not contain the answer

## Architecture

```mermaid
flowchart LR
  U[Shopper question] --> API["/api/chat"]
  API --> R[Hybrid retrieval]
  R --> BM25[BM25 keyword]
  R --> Dense[Hashed dense embeddings]
  R --> Fusion[Score fusion 0.45 / 0.55]
  Fusion --> RR[Lexical rerank]
  RR --> Mode{LLM_PROVIDER / keys}
  Mode -->|minimax| M[MiniMax OpenAI-compatible chat]
  Mode -->|gemini| G[Gemini generate + cite]
  Mode -->|offline| O[Extractive offline answer]
  M --> UI[Chat UI + citations + chunks]
  G --> UI
  O --> UI
  subgraph Corpus
    P[20 products JSON]
    Pol[5 policy markdown docs]
  end
  Corpus --> R
```

Design notes live in [`docs/retrieval-design.md`](docs/retrieval-design.md).

| Layer | Choice | Why |
| --- | --- | --- |
| App | Next.js App Router + TypeScript | Vercel-ready, typed API route |
| Retrieval | BM25 + local hashed embeddings + rerank | Works offline; hybrid catches SKUs *and* paraphrases |
| LLM | **MiniMax** (primary) · Gemini (optional) · extractive offline | Demo/CI never require secrets |
| Evals | 78 hand-written cases + hit@k / citation / answer / refusal | Prove grounding, including hard multi-hop / adversarial cases |

## Corpus (fictional)

- **Brand:** Veyra Dewlight — clinical calm for sensitive skin
- **Products:** 20 SKUs in `data/products/catalog.json` (cleansers → kits)
- **Policies:** `data/policies/` — shipping, returns, ingredients/allergens, warranty, FAQ

## How to run

```bash
npm ci --legacy-peer-deps    # or: npm install --legacy-peer-deps
cp .env.example .env.local
# optional: set MINIMAX_API_KEY (or GEMINI_API_KEY with LLM_PROVIDER=gemini)
npm run dev                  # http://localhost:3000
```

```bash
npm run lint
npm run typecheck
npm test
npm run evals          # offline eval gate used in CI
npm run build && npm start
```

### MiniMax setup (primary LLM)

MiniMax exposes an **OpenAI-compatible** Chat Completions API:

| Field | Value |
| --- | --- |
| Base URL | `https://api.minimax.io/v1` (override with `MINIMAX_BASE_URL`) |
| Endpoint | `POST /chat/completions` |
| Auth | `Authorization: Bearer $MINIMAX_API_KEY` |
| Default model | `MiniMax-M3.1-Flash` (also `MiniMax-M3`) |
| Docs | [Create Chat Completion](https://platform.minimax.io/docs/api-reference/text-chat-openai) |

Provider selection via `LLM_PROVIDER=minimax|gemini|offline`:

- If unset: **minimax** when `MINIMAX_API_KEY` is set, otherwise **offline**
- Gemini remains optional: `LLM_PROVIDER=gemini` + `GEMINI_API_KEY`
- `RAG_MODE=offline` still forces the extractive path

If MiniMax/Gemini fails at runtime in the app, the API falls back to offline extractive answers so demos stay usable.

### Environment

| Variable | Required | Description |
| --- | --- | --- |
| `MINIMAX_API_KEY` | No* | Enables MiniMax generation |
| `MINIMAX_MODEL` | No | Default `MiniMax-M3.1-Flash` |
| `MINIMAX_BASE_URL` | No | Default `https://api.minimax.io/v1` |
| `LLM_PROVIDER` | No | `minimax` \| `gemini` \| `offline` (auto if unset) |
| `GEMINI_API_KEY` | No | Optional Gemini path |
| `GEMINI_MODEL` | No | Default `gemini-2.0-flash` |
| `RAG_MODE` | No | `offline` forces extractive mode |

\*Required only for live MiniMax answers / `npm run eval:minimax`.

Never commit API keys. `.env*` is gitignored; `.env.example` is safe to commit.

### Vercel

Deploy as a standard Next.js app. Set `MINIMAX_API_KEY` (and optionally `LLM_PROVIDER=minimax`) for live generation; omit keys to ship the offline demo path. This repo is **not** deployed from this agent run.

## Evals (measured)

Side-by-side on the same 78-case suite (`k=5`, 2026-12-03). Offline is what CI gates; MiniMax was measured by the owner (~13:07 Asia/Saigon) against `MiniMax-M3.1-Flash` at `https://api.minimax.io/v1`.

| Metric | Offline (`extractive-offline-v1`) | MiniMax (`MiniMax-M3.1-Flash`) |
| --- | ---: | ---: |
| Retrieval hit@5 | 100.0% | 100.0% |
| Citation correctness | 96.2% | 92.3% |
| Answer correctness | 93.6% | 79.5% |
| Refusal accuracy (unanswerable) | 80.0% | 60.0% |
| Answerable correctness | 96.8% | 84.1% |
| Latency p50 / p95 | 1 ms / 7 ms | 1601 ms / 4192 ms |
| Tokens (prompt + completion) | n/a | 83,135 total (78,328 + 4,807) |
| Est. cost (full run) | n/a | **$0.0146** |

Raw artifacts:

- Offline: [`evals/results/latest.json`](evals/results/latest.json) · [`evals/results/latest.md`](evals/results/latest.md) · [`evals/results/offline-2026-12-03.json`](evals/results/offline-2026-12-03.json)
- MiniMax: [`evals/results/minimax-2026-12-03.json`](evals/results/minimax-2026-12-03.json) · [`evals/results/minimax-2026-12-03.md`](evals/results/minimax-2026-12-03.md)

**Caveats (MiniMax run):** First pass hit HTTP 429 on 4 cases (API plan rate limit). Those cases were re-run at concurrency 1; the numbers above have **0 provider errors**. Resume-safe checkpoints + retries remain the expected path for keyed machines.

**Main weakness — refusal on unanswerable / ambiguous questions (60%):** MiniMax often answers partially from nearby catalog/policy text instead of refusing. Failing case ids from the measured report: `unans-05`, `unans-06`, `hard-amb-01`, `hard-amb-02`, `hard-amb-03`, `hard-amb-04`. Next steps (not done in this commit): stricter refusal prompt language, and/or a retrieval-confidence threshold that forces “I don’t know” when the top chunks do not clearly resolve the ask.

Offline residual failures this suite: `hard-mh-01`, `hard-mh-02`, `hard-amb-02`, `hard-amb-03`, `hard-edge-01`.

Re-run MiniMax locally:

```bash
# From repo root, with MINIMAX_API_KEY set in the environment or .env.local:
export MINIMAX_API_KEY=...          # required
# optional: export MINIMAX_MODEL=MiniMax-M3.1-Flash
# optional: export MINIMAX_BASE_URL=https://api.minimax.io/v1
npm run eval:minimax
```

Writes `evals/results/minimax-YYYY-MM-DD.{json,md}`. Resume-safe (`.checkpoint-minimax.json`), default concurrency 2, timeouts + exponential backoff on 429/5xx. Exit code `2` if the key is missing.

### Failure case → fix (historical)

Early offline runs failed **`faq-04`** when the grader required `zinc` while extractive correctly cited “reef-conscious”. Softened `mustInclude` to `reef` and documented in case notes. Later hard-case work accepts residual offline misses instead of overfitting the extractive answerer to 100%.

## Chat UI

- Answer bubble with **clickable citations**
- Right-hand **retrieved chunks** panel (fused / BM25 / dense scores + rerank reasons)
- Suggestion chips + **Force offline mode** toggle for demos without a key

## Limitations

- Local hashed embeddings ≠ large semantic models; paraphrase coverage is good for this niche corpus, not the open web
- Offline answers are extractive (quoted spans), not fluent multi-hop synthesis — harder evals show this gap
- Medical questions are refused or limited to on-label cautions — not clinical advice
- Single-turn chat (no session memory / cart state)

## Next steps

- Tighten MiniMax refusal on ambiguous / unanswerable asks (prompt + confidence gate); remeasure refusal accuracy
- Optional Gemini embedding channel behind a flag for A/B retrieval evals
- Conversation memory + “compare these two serums” tool
- Stream tokens in the UI when using MiniMax

## License

[MIT](LICENSE) © 2026 Phong Nguyen
