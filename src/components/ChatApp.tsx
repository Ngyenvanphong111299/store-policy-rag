"use client";

import { useEffect, useRef, useState, useTransition } from "react";

interface Citation {
  docId: string;
  docTitle: string;
  section: string;
  sourcePath: string;
  chunkId: string;
  snippet: string;
}

interface RetrievedChunk {
  id: string;
  docId: string;
  docTitle: string;
  section: string;
  sourcePath: string;
  text: string;
  score: number;
  bm25Score: number;
  denseScore: number;
  rerankScore: number;
  reasons: string[];
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  retrieved?: RetrievedChunk[];
  refused?: boolean;
  mode?: string;
  model?: string;
  latencyMs?: number;
}

const SUGGESTIONS = [
  "How long is standard US shipping?",
  "Does Night Reset Retinol work while pregnant?",
  "Which products contain oat?",
  "What is the price of Barrier Silk Moisturizer?",
  "Can I return an opened serum?",
  "Do you sell hydroquinone cream?",
];

export default function ChatApp() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "Ask me about Veyra Dewlight products or policies. I only answer from the store catalog and policy docs — and I cite my sources.",
    },
  ]);
  const [input, setInput] = useState("");
  const [forceOffline, setForceOffline] = useState(false);
  const [serverMode, setServerMode] = useState<string>("…");
  const [activeCitation, setActiveCitation] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/chat")
      .then((r) => r.json())
      .then(
        (d: {
          mode: string;
          hasMinimaxKey?: boolean;
          hasGeminiKey?: boolean;
          llmProvider?: string;
        }) => {
          const keys = [
            d.hasMinimaxKey ? "minimax-key" : null,
            d.hasGeminiKey ? "gemini-key" : null,
          ]
            .filter(Boolean)
            .join("+");
          setServerMode(
            `${d.mode}${keys ? ` · ${keys}` : ""}${d.llmProvider ? ` · ${d.llmProvider}` : ""}`,
          );
        },
      )
      .catch(() => setServerMode("unknown"));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, pending]);

  function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || pending) return;

    setMessages((m) => [...m, { role: "user", content: trimmed }]);
    setInput("");

    startTransition(async () => {
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: trimmed, forceOffline }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Request failed");

        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            content: data.answer,
            citations: data.citations,
            retrieved: data.retrieved,
            refused: data.refused,
            mode: data.mode,
            model: data.model,
            latencyMs: data.latencyMs,
          },
        ]);
        setActiveCitation(data.citations?.[0]?.chunkId ?? null);
      } catch (e) {
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            content: `Something went wrong: ${e instanceof Error ? e.message : "unknown error"}`,
          },
        ]);
      }
    });
  }

  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === "assistant" && m.retrieved);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <p className="eyebrow">Phong Nguyen · Portfolio demo</p>
          <h1 className="brand">Veyra Dewlight</h1>
          <p className="tagline">
            Cited RAG assistant for a fictional skincare catalog — hybrid
            retrieval, grounded answers, honest refusals.
          </p>
        </div>
        <div className="mode-panel">
          <span className="mode-pill">Server: {serverMode}</span>
          <label className="toggle">
            <input
              type="checkbox"
              checked={forceOffline}
              onChange={(e) => setForceOffline(e.target.checked)}
            />
            Force offline mode
          </label>
        </div>
      </header>

      <main className="layout">
        <section className="chat-panel" aria-label="Chat">
          <div className="messages">
            {messages.map((m, i) => (
              <article
                key={i}
                className={`bubble ${m.role}${m.refused ? " refused" : ""}`}
              >
                <p className="bubble-text">{m.content}</p>
                {m.citations && m.citations.length > 0 && (
                  <div className="citations">
                    <span className="cite-label">Citations</span>
                    {m.citations.map((c) => (
                      <button
                        key={c.chunkId}
                        type="button"
                        className={`cite-chip ${activeCitation === c.chunkId ? "active" : ""}`}
                        onClick={() => setActiveCitation(c.chunkId)}
                        title={c.snippet}
                      >
                        {c.docTitle}
                        <span className="cite-section">{c.section}</span>
                      </button>
                    ))}
                  </div>
                )}
                {m.mode && m.role === "assistant" && m.latencyMs != null && (
                  <p className="meta">
                    {m.mode} · {m.model} · {m.latencyMs} ms
                  </p>
                )}
              </article>
            ))}
            {pending && (
              <article className="bubble assistant pending">
                Retrieving and composing…
              </article>
            )}
            <div ref={bottomRef} />
          </div>

          <div className="suggestions">
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>

          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about shipping, returns, ingredients, products…"
              aria-label="Your question"
              disabled={pending}
            />
            <button type="submit" disabled={pending || !input.trim()}>
              Ask
            </button>
          </form>
        </section>

        <aside className="chunks-panel" aria-label="Retrieved chunks">
          <h2>Retrieved chunks</h2>
          <p className="chunks-help">
            Hybrid BM25 + dense embeddings, then lexical rerank. Click a
            citation to highlight its chunk.
          </p>
          {!lastAssistant?.retrieved?.length && (
            <p className="empty">Ask a question to inspect retrieval.</p>
          )}
          <ul className="chunk-list">
            {lastAssistant?.retrieved?.map((c, idx) => (
              <li
                key={c.id}
                className={activeCitation === c.id ? "active" : ""}
                id={`chunk-${c.id}`}
              >
                <header>
                  <span className="rank">#{idx + 1}</span>
                  <strong>{c.docTitle}</strong>
                  <span className="section">{c.section}</span>
                </header>
                <p className="scores">
                  fused {c.score.toFixed(3)} · bm25 {c.bm25Score.toFixed(2)} ·
                  dense {c.denseScore.toFixed(3)}
                </p>
                {c.reasons?.length > 0 && (
                  <p className="reasons">{c.reasons.join(" · ")}</p>
                )}
                <pre>{c.text}</pre>
                <a className="path" href={`#chunk-${c.id}`}>
                  {c.sourcePath}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      </main>
    </div>
  );
}
