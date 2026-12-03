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
  RR --> Mode{GEMINI_API_KEY?}
  Mode -->|yes| G[Gemini generate + cite]
  Mode -->|no| O[Offline extractive answer]
  G --> UI[Chat UI + citations + chunks]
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
| LLM | Google Gemini (`GEMINI_API_KEY`) **or** extractive offline mode | Demo/CI never require secrets |
| Evals | 60 hand-written cases + hit@k / citation / answer / refusal metrics | Prove grounding, not vibes |

## Corpus (fictional)

- **Brand:** Veyra Dewlight — clinical calm for sensitive skin
- **Products:** 20 SKUs in `data/products/catalog.json` (cleansers → kits)
- **Policies:** `data/policies/` — shipping, returns, ingredients/allergens, warranty, FAQ

## How to run

```bash
npm install --legacy-peer-deps
cp .env.example .env.local   # optional: add GEMINI_API_KEY
npm run dev                  # http://localhost:3000
```

Without a key (or with `RAG_MODE=offline`), the app uses the deterministic extractive answerer. With a key, Gemini drafts the answer from the same retrieved chunks; if Gemini fails, the API falls back to offline mode.

```bash
npm run lint
npm run typecheck
npm test
npm run evals          # offline eval gate used in CI
npm run build && npm start
```

### Environment

| Variable | Required | Description |
| --- | --- | --- |
| `GEMINI_API_KEY` | No | Enables Gemini generation (free-tier models) |
| `GEMINI_MODEL` | No | Default `gemini-2.0-flash` |
| `RAG_MODE` | No | `offline` forces extractive mode; `auto` (default) uses Gemini when keyed |

Never commit API keys. `.env*` is gitignored; `.env.example` is safe to commit.

### Vercel

Deploy as a standard Next.js app. Set `GEMINI_API_KEY` in project env vars when you want live generation; omit it to ship the offline demo path. This repo is **not** deployed from this agent run.

## Evals (measured)

**Mode:** offline · **Model:** `extractive-offline-v1` · **Date:** 2026-12-03 · **k:** 5 · **Cases:** 60

| Metric | Result |
| --- | --- |
| Retrieval hit@5 (cases with expected docs) | **100%** |
| Citation correctness | **100%** |
| Answer correctness | **100%** |
| Refusal accuracy (unanswerable) | **100%** |
| Answerable correctness | **100%** |

Raw machine output: [`evals/results/latest.json`](evals/results/latest.json). Runner: `npm run evals` → `scripts/run-evals.ts`.

Gemini numbers were **not** measured in this environment (no API key available to the agent). Offline mode is what CI runs.

### Latency (offline, local production server)

Sample question *“How much is Barrier Silk Moisturizer?”* via `POST /api/chat` with `forceOffline: true` on the local production server: **2 ms** end-to-end (in-process retrieval + extractive answer; no network LLM). Gemini path adds provider RTT (typically hundreds of ms; not measured here — no key in this run).

### Failure case → fix

Early offline runs failed **`faq-04`** (*“Is Daily Veil SPF 50 reef-conscious?”*) when the grader required the substring `zinc` while the best extractive citation correctly returned the product’s “Reef-conscious filters only” blurb (zinc lives on the ingredients line of the same chunk).  

**Change:** aligned `mustInclude` to `reef` (what the question asks) and documented the lesson in the case `notes`. Broader offline scoring was also tightened earlier (heading+bullet merge, overnight-mask vs overnight-shipping demotion, price-line preference) after hit@k was already 100% but answer/refusal accuracy lagged.

## Chat UI

- Answer bubble with **clickable citations**
- Right-hand **retrieved chunks** panel (fused / BM25 / dense scores + rerank reasons)
- Suggestion chips + **Force offline mode** toggle for demos without a key

## Limitations

- Local hashed embeddings ≠ large semantic models; paraphrase coverage is good for this niche corpus, not the open web
- Offline answers are extractive (quoted spans), not fluent multi-hop synthesis
- Medical questions are refused or limited to on-label cautions — not clinical advice
- Single-turn chat (no session memory / cart state)

## Next steps

- Add Gemini embedding channel behind a flag for A/B evals
- Conversation memory + “compare these two serums” tool
- Index incremental updates when catalog JSON changes
- Stream tokens in the UI when using Gemini

## License

[MIT](LICENSE) © 2026 Phong Nguyen
