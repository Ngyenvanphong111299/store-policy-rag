# Retrieval design — Veyra Dewlight RAG

## Goal

Answer shopper questions **only** from a small, curated corpus (20 fictional products + 5 policy markdown docs), with **citations** and **honest refusals**.

## Pipeline

1. **Ingest** — Products from `data/products/catalog.json` become one (or few) chunks each. Policy markdown is split on `##` / `###` headings so citations can name a section.
2. **Tokenize** — Lowercase, strip punctuation, drop stopwords, light stem (plurals / `-ing` / `-ed`).
3. **BM25** — Classic keyword retrieval (`k1=1.2`, `b=0.75`) over chunk tokens.
4. **Dense** — Deterministic **hashed bag-of-words + character 3-grams** into 256-d L2-normalized vectors (cosine). No embedding API required, so CI and demos stay secret-free.
5. **Fusion** — Min-max normalize each channel; score = `0.45 * BM25 + 0.55 * dense` on a candidate pool of 24.
6. **Rerank** — Lexical boosts for title/section overlap, SKU hits, term coverage, and policy-intent keywords (shipping / returns / allergens…).
7. **Generate** — Top-k chunks (default 6) go to Gemini (if `GEMINI_API_KEY`) or the **extractive offline** answerer.

## Why hybrid?

- BM25 catches exact SKUs, prices, and policy phrases (“$5.95”, “PO Boxes”).
- Dense similarity helps paraphrases (“how fast do packages arrive?” ≈ shipping transit).
- Rerank recovers product-name and intent mismatches after fusion.

## Why local embeddings (not Gemini embeddings)?

- Portfolio / Upwork demos must run **without secrets**.
- Eval reproducibility: same vectors every CI run.
- Latency: retrieval is in-process microseconds–milliseconds on this corpus.

When a Gemini key is present, it is used for **answer generation only**; retrieval stays local so the demo behaves consistently.

## Refusal policy

The model (or offline extractive gate) must say it does not know when evidence is weak or the question is out of corpus (CEO salary, pH values we never published, medical diagnosis, etc.).
