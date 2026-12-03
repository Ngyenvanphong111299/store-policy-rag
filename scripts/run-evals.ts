#!/usr/bin/env tsx
/**
 * Offline eval runner for Veyra Dewlight RAG.
 * Measures retrieval hit@k, citation correctness, answer/refusal accuracy.
 */
import fs from "node:fs";
import path from "node:path";
import { answerQuestion } from "../src/lib/rag/pipeline";
import { retrieve } from "../src/lib/rag/retrieve";
import type { EvalCase, EvalResult } from "../src/lib/rag/types";

const ROOT = process.cwd();
const CASES_PATH = path.join(ROOT, "evals", "cases", "shopper-qa.json");
const OUT_PATH = path.join(ROOT, "evals", "results", "latest.json");
const K = 5;

function includesAnyDoc(topDocIds: string[], expected: string[]): boolean {
  if (expected.length === 0) return true;
  return expected.some((id) => topDocIds.includes(id));
}

function citationCorrect(
  result: Awaited<ReturnType<typeof answerQuestion>>,
  c: EvalCase,
): boolean {
  if (!c.answerable) {
    // Prefer explicit refusal; also accept grounded "never / don't know" closings
    if (result.refused) return true;
    const lower = result.answer.toLowerCase();
    return lower.includes("i don't know") || lower.includes("never");
  }
  if (result.refused) return false;
  if (result.citations.length === 0) return false;
  const citedDocs = result.citations.map((x) => x.docId);
  return c.expectedDocIds.some((id) => citedDocs.includes(id));
}

function answerCorrect(
  result: Awaited<ReturnType<typeof answerQuestion>>,
  c: EvalCase,
): boolean {
  const lower = result.answer.toLowerCase();
  if (!c.answerable) {
    return result.refused || lower.includes("i don't know") || lower.includes("never");
  }
  if (result.refused) return false;
  for (const needle of c.mustInclude ?? []) {
    if (!lower.includes(needle.toLowerCase())) return false;
  }
  for (const needle of c.mustNotInclude ?? []) {
    if (lower.includes(needle.toLowerCase())) return false;
  }
  return true;
}

async function main() {
  process.env.RAG_MODE = "offline";
  const cases = JSON.parse(fs.readFileSync(CASES_PATH, "utf8")) as EvalCase[];
  const results: EvalResult[] = [];

  for (const c of cases) {
    const retrieved = retrieve(c.question, { topK: K });
    const topDocIds = [...new Set(retrieved.map((r) => r.docId))];
    const answer = await answerQuestion(c.question, { forceOffline: true, topK: K });

    const retrievalHitAtK = includesAnyDoc(topDocIds, c.expectedDocIds);
    const citeOk = citationCorrect(answer, c);
    const ansOk = answerCorrect(answer, c);
    const failures: string[] = [];
    if (c.expectedDocIds.length && !retrievalHitAtK) {
      failures.push(`retrieval miss@${K}: got [${topDocIds.join(", ")}]`);
    }
    if (!citeOk) failures.push("citation incorrect or missing");
    if (!ansOk) failures.push("answer/refusal incorrect");

    results.push({
      id: c.id,
      question: c.question,
      answerable: c.answerable,
      retrievalHitAtK,
      citationCorrect: citeOk,
      answerCorrect: ansOk,
      refused: answer.refused,
      answer: answer.answer,
      citations: answer.citations,
      topDocIds,
      failures,
    });
  }

  const n = results.length;
  const hit = results.filter((r) => r.retrievalHitAtK).length;
  // Only score retrieval on cases that declare expected docs
  const retrievalScored = results.filter((r) => {
    const c = cases.find((x) => x.id === r.id)!;
    return c.expectedDocIds.length > 0;
  });
  const hitScored = retrievalScored.filter((r) => r.retrievalHitAtK).length;

  const cite = results.filter((r) => r.citationCorrect).length;
  const ans = results.filter((r) => r.answerCorrect).length;
  const answerable = results.filter((r) => r.answerable);
  const unanswerable = results.filter((r) => !r.answerable);
  const refusalAcc =
    unanswerable.filter((r) => r.refused || r.answerCorrect).length /
    Math.max(unanswerable.length, 1);

  const summary = {
    date: new Date().toISOString().slice(0, 10),
    mode: "offline",
    model: "extractive-offline-v1",
    k: K,
    n,
    retrievalHitAtK:
      retrievalScored.length === 0
        ? 1
        : hitScored / retrievalScored.length,
    retrievalHitAtKAll: hit / n,
    citationCorrectness: cite / n,
    answerCorrectness: ans / n,
    refusalAccuracy: refusalAcc,
    answerableCorrect:
      answerable.filter((r) => r.answerCorrect).length /
      Math.max(answerable.length, 1),
    failures: results.filter((r) => r.failures.length > 0),
  };

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(
    OUT_PATH,
    JSON.stringify({ summary, results }, null, 2),
    "utf8",
  );

  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  console.log("\n=== Veyra Dewlight Offline Evals ===");
  console.log(`date: ${summary.date}  mode: ${summary.mode}  model: ${summary.model}`);
  console.log(`cases: ${n}  hit@${K} (expected docs): ${pct(summary.retrievalHitAtK)}`);
  console.log(`citation correctness: ${pct(summary.citationCorrectness)}`);
  console.log(`answer correctness: ${pct(summary.answerCorrectness)}`);
  console.log(`refusal accuracy (unanswerable): ${pct(summary.refusalAccuracy)}`);
  console.log(`answerable correctness: ${pct(summary.answerableCorrect)}`);
  console.log(`failures: ${summary.failures.length}`);
  for (const f of summary.failures.slice(0, 12)) {
    console.log(`  - ${f.id}: ${f.failures.join("; ")}`);
  }
  console.log(`\nWrote ${OUT_PATH}`);

  // CI gate: keep thresholds achievable but meaningful for offline extractive mode
  const minHit = 0.75;
  const minCite = 0.55;
  const minAns = 0.55;
  const minRef = 0.5;
  const ok =
    summary.retrievalHitAtK >= minHit &&
    summary.citationCorrectness >= minCite &&
    summary.answerCorrectness >= minAns &&
    summary.refusalAccuracy >= minRef;

  if (!ok) {
    console.error("\nEval gate FAILED thresholds:", {
      minHit,
      minCite,
      minAns,
      minRef,
    });
    process.exit(1);
  }
  console.log("\nEval gate passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
