#!/usr/bin/env tsx
/**
 * Eval runner for Veyra Dewlight RAG.
 *
 * Usage:
 *   npm run evals                      # offline (CI)
 *   npx tsx scripts/run-evals.ts --mode offline
 *   npx tsx scripts/run-evals.ts --mode minimax
 *   npm run eval:minimax
 *
 * MiniMax mode requires MINIMAX_API_KEY. Supports timeouts, retries,
 * concurrency=2, and resume via a checkpoint JSON under evals/results/.
 */
import fs from "node:fs";
import path from "node:path";
import { MiniMaxConfigError, getMiniMaxConfig } from "../src/lib/llm/minimax";
import { answerQuestion } from "../src/lib/rag/pipeline";
import { retrieve } from "../src/lib/rag/retrieve";
import type {
  EvalCase,
  EvalResult,
  LlmMode,
  RagAnswer,
  TokenUsage,
} from "../src/lib/rag/types";

const ROOT = process.cwd();
const CASES_PATH = path.join(ROOT, "evals", "cases", "shopper-qa.json");
const RESULTS_DIR = path.join(ROOT, "evals", "results");
const K = 5;

type CliArgs = {
  mode: LlmMode;
  concurrency: number;
  resume: boolean;
  gate: boolean;
};

function parseArgs(argv: string[]): CliArgs {
  let mode: LlmMode = "offline";
  let concurrency = 2;
  let resume = true;
  let gate = true;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--mode" && argv[i + 1]) {
      const m = argv[++i].toLowerCase();
      if (m !== "offline" && m !== "minimax" && m !== "gemini") {
        throw new Error(`Unsupported --mode ${m}. Use offline|minimax|gemini.`);
      }
      mode = m;
    } else if (a === "--concurrency" && argv[i + 1]) {
      concurrency = Math.max(1, Number(argv[++i]) || 2);
    } else if (a === "--no-resume") {
      resume = false;
    } else if (a === "--no-gate") {
      gate = false;
    } else if (a === "--help" || a === "-h") {
      console.log(`Usage: tsx scripts/run-evals.ts --mode offline|minimax|gemini [--concurrency 2] [--no-resume] [--no-gate]`);
      process.exit(0);
    }
  }
  return { mode, concurrency, resume, gate };
}

function includesAnyDoc(topDocIds: string[], expected: string[]): boolean {
  if (expected.length === 0) return true;
  return expected.some((id) => topDocIds.includes(id));
}

function citationCorrect(result: RagAnswer, c: EvalCase): boolean {
  if (!c.answerable) {
    if (result.refused) return true;
    const lower = result.answer.toLowerCase();
    return lower.includes("i don't know") || lower.includes("never");
  }
  if (result.refused) return false;
  if (result.citations.length === 0) return false;
  const citedDocs = result.citations.map((x) => x.docId);
  return c.expectedDocIds.some((id) => citedDocs.includes(id));
}

function answerCorrect(result: RagAnswer, c: EvalCase): boolean {
  const lower = result.answer.toLowerCase();
  if (!c.answerable) {
    return (
      result.refused ||
      lower.includes("i don't know") ||
      lower.includes("never")
    );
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

function percentile(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function sumUsage(results: EvalResult[]): TokenUsage | null {
  const withUsage = results.filter((r) => r.usage);
  if (!withUsage.length) return null;
  return withUsage.reduce(
    (acc, r) => ({
      promptTokens: acc.promptTokens + (r.usage?.promptTokens ?? 0),
      completionTokens: acc.completionTokens + (r.usage?.completionTokens ?? 0),
      totalTokens: acc.totalTokens + (r.usage?.totalTokens ?? 0),
    }),
    { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  );
}

function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      out[i] = await worker(items[i], i);
    }
  }
  const n = Math.min(concurrency, items.length || 1);
  return Promise.all(Array.from({ length: n }, () => run())).then(() => out);
}

type CheckpointFile = {
  mode: LlmMode;
  model: string;
  date: string;
  completed: Record<string, EvalResult>;
};

function loadCheckpoint(file: string): CheckpointFile | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as CheckpointFile;
  } catch {
    return null;
  }
}

function writeMarkdownReport(
  file: string,
  summary: Record<string, unknown>,
  failures: EvalResult[],
): void {
  const lines = [
    `# Eval report — ${summary.mode}`,
    "",
    `- **Date:** ${summary.date}`,
    `- **Model:** ${summary.model}`,
    `- **Cases:** ${summary.n}`,
    `- **k:** ${summary.k}`,
    "",
    "## Metrics",
    "",
    `| Metric | Value |`,
    `| --- | --- |`,
    `| Retrieval hit@k | ${(Number(summary.retrievalHitAtK) * 100).toFixed(1)}% |`,
    `| Citation correctness | ${(Number(summary.citationCorrectness) * 100).toFixed(1)}% |`,
    `| Answer correctness | ${(Number(summary.answerCorrectness) * 100).toFixed(1)}% |`,
    `| Refusal accuracy | ${(Number(summary.refusalAccuracy) * 100).toFixed(1)}% |`,
    `| Answerable correctness | ${(Number(summary.answerableCorrect) * 100).toFixed(1)}% |`,
    `| Latency p50 (ms) | ${summary.latencyP50Ms ?? "n/a"} |`,
    `| Latency p95 (ms) | ${summary.latencyP95Ms ?? "n/a"} |`,
    `| Prompt tokens | ${summary.usage && (summary.usage as TokenUsage).promptTokens} |`,
    `| Completion tokens | ${summary.usage && (summary.usage as TokenUsage).completionTokens} |`,
    `| Est. cost USD | ${summary.estimatedCostUsd ?? "n/a"} |`,
    "",
    `## Failures (${failures.length})`,
    "",
  ];
  for (const f of failures.slice(0, 40)) {
    lines.push(`- **${f.id}**: ${f.failures.join("; ") || f.error || "failed"}`);
  }
  fs.writeFileSync(file, lines.join("\n") + "\n", "utf8");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { mode, concurrency, resume, gate } = args;

  if (mode === "minimax") {
    try {
      getMiniMaxConfig();
    } catch (err) {
      if (err instanceof MiniMaxConfigError) {
        console.error(`\nERROR: ${err.message}\n`);
        process.exit(2);
      }
      throw err;
    }
  }
  if (mode === "gemini" && !process.env.GEMINI_API_KEY?.trim()) {
    console.error(
      "\nERROR: --mode gemini requires GEMINI_API_KEY. See .env.example.\n",
    );
    process.exit(2);
  }

  // Keep resolveMode consistent for the run
  process.env.LLM_PROVIDER = mode;
  if (mode === "offline") process.env.RAG_MODE = "offline";

  const cases = JSON.parse(fs.readFileSync(CASES_PATH, "utf8")) as EvalCase[];
  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const date = new Date().toISOString().slice(0, 10);
  const modelHint =
    mode === "offline"
      ? "extractive-offline-v1"
      : mode === "minimax"
        ? process.env.MINIMAX_MODEL || "MiniMax-M3.1-Flash"
        : process.env.GEMINI_MODEL || "gemini-2.0-flash";

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outJson =
    mode === "offline"
      ? path.join(RESULTS_DIR, "latest.json")
      : path.join(RESULTS_DIR, `${mode}-${date}.json`);
  const outMd =
    mode === "offline"
      ? path.join(RESULTS_DIR, "latest.md")
      : path.join(RESULTS_DIR, `${mode}-${date}.md`);
  const checkpointPath = path.join(
    RESULTS_DIR,
    `.checkpoint-${mode}.json`,
  );

  let completed: Record<string, EvalResult> = {};
  if (resume) {
    const cp = loadCheckpoint(checkpointPath);
    if (cp && cp.mode === mode) {
      completed = cp.completed || {};
      console.log(`Resuming ${mode}: ${Object.keys(completed).length} cases already done.`);
    }
  } else if (fs.existsSync(checkpointPath)) {
    fs.unlinkSync(checkpointPath);
  }

  const pending = cases.filter((c) => !completed[c.id]);
  console.log(
    `\nRunning ${pending.length}/${cases.length} cases · mode=${mode} · concurrency=${concurrency}`,
  );

  await mapPool(pending, mode === "offline" ? 8 : concurrency, async (c) => {
    const retrieved = retrieve(c.question, { topK: K });
    const topDocIds = [...new Set(retrieved.map((r) => r.docId))];
    try {
      const answer = await answerQuestion(c.question, {
        forceMode: mode,
        forceOffline: mode === "offline",
        topK: K,
        strict: mode !== "offline",
      });

      const retrievalHitAtK = includesAnyDoc(topDocIds, c.expectedDocIds);
      const citeOk = citationCorrect(answer, c);
      const ansOk = answerCorrect(answer, c);
      const failures: string[] = [];
      if (c.expectedDocIds.length && !retrievalHitAtK) {
        failures.push(`retrieval miss@${K}: got [${topDocIds.join(", ")}]`);
      }
      if (!citeOk) failures.push("citation incorrect or missing");
      if (!ansOk) failures.push("answer/refusal incorrect");

      const row: EvalResult = {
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
        latencyMs: answer.latencyMs,
        usage: answer.usage,
        estimatedCostUsd: answer.estimatedCostUsd ?? null,
      };
      completed[c.id] = row;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      completed[c.id] = {
        id: c.id,
        question: c.question,
        answerable: c.answerable,
        retrievalHitAtK: includesAnyDoc(topDocIds, c.expectedDocIds),
        citationCorrect: false,
        answerCorrect: false,
        refused: false,
        answer: "",
        citations: [],
        topDocIds,
        failures: [`provider error: ${message}`],
        error: message,
      };
    }

    fs.writeFileSync(
      checkpointPath,
      JSON.stringify(
        { mode, model: modelHint, date, completed } satisfies CheckpointFile,
        null,
        2,
      ),
      "utf8",
    );
    process.stdout.write(".");
  });
  process.stdout.write("\n");

  const results = cases.map((c) => completed[c.id]).filter(Boolean);
  const n = results.length;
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

  const latencies = results
    .map((r) => r.latencyMs)
    .filter((x): x is number => typeof x === "number")
    .sort((a, b) => a - b);
  const usage = sumUsage(results);
  const estimatedCostUsd = results.reduce(
    (s, r) => s + (typeof r.estimatedCostUsd === "number" ? r.estimatedCostUsd : 0),
    0,
  );
  const modelUsed =
    results.find((r) => r.answer)?.answer && mode !== "offline"
      ? modelHint
      : modelHint;

  const summary = {
    date,
    mode,
    model: modelUsed,
    k: K,
    n,
    retrievalHitAtK:
      retrievalScored.length === 0 ? 1 : hitScored / retrievalScored.length,
    citationCorrectness: cite / n,
    answerCorrectness: ans / n,
    refusalAccuracy: refusalAcc,
    answerableCorrect:
      answerable.filter((r) => r.answerCorrect).length /
      Math.max(answerable.length, 1),
    latencyP50Ms: percentile(latencies, 50),
    latencyP95Ms: percentile(latencies, 95),
    usage,
    estimatedCostUsd: usage ? Number(estimatedCostUsd.toFixed(6)) : null,
    stampedAt: stamp,
    failures: results.filter((r) => r.failures.length > 0),
  };

  fs.writeFileSync(outJson, JSON.stringify({ summary, results }, null, 2), "utf8");
  writeMarkdownReport(outMd, summary, summary.failures);

  // Always refresh offline "latest" alias semantics when offline
  if (mode === "offline") {
    fs.copyFileSync(outJson, path.join(RESULTS_DIR, `offline-${date}.json`));
  }

  const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
  console.log(`\n=== Veyra Dewlight Evals (${mode}) ===`);
  console.log(`date: ${summary.date}  model: ${summary.model}`);
  console.log(`cases: ${n}  hit@${K}: ${pct(summary.retrievalHitAtK)}`);
  console.log(`citation: ${pct(summary.citationCorrectness)}  answer: ${pct(summary.answerCorrectness)}`);
  console.log(`refusal: ${pct(summary.refusalAccuracy)}  answerable: ${pct(summary.answerableCorrect)}`);
  console.log(`latency p50/p95 ms: ${summary.latencyP50Ms} / ${summary.latencyP95Ms}`);
  if (usage) {
    console.log(
      `tokens prompt/completion/total: ${usage.promptTokens}/${usage.completionTokens}/${usage.totalTokens}  est. cost USD: ${summary.estimatedCostUsd}`,
    );
  }
  console.log(`failures: ${summary.failures.length}`);
  for (const f of summary.failures.slice(0, 15)) {
    console.log(`  - ${f.id}: ${f.failures.join("; ")}`);
  }
  console.log(`\nWrote ${outJson}`);
  console.log(`Wrote ${outMd}`);

  if (fs.existsSync(checkpointPath) && summary.failures.every((f) => !f.error)) {
    // Keep checkpoint for resume on partial provider failures; clear on full pass
    if (results.every((r) => !r.error)) fs.unlinkSync(checkpointPath);
  }

  if (gate && mode === "offline") {
    const minHit = 0.75;
    const minCite = 0.5;
    const minAns = 0.5;
    const minRef = 0.45;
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
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
