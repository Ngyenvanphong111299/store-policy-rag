import { NextResponse } from "next/server";
import { answerQuestion, resolveMode } from "@/lib/rag/pipeline";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      message?: string;
      forceOffline?: boolean;
    };
    const message = (body.message ?? "").trim();
    if (!message) {
      return NextResponse.json({ error: "message is required" }, { status: 400 });
    }
    if (message.length > 2000) {
      return NextResponse.json({ error: "message too long" }, { status: 400 });
    }

    const result = await answerQuestion(message, {
      forceOffline: body.forceOffline === true,
    });

    return NextResponse.json({
      ...result,
      // Don't send full token arrays to the client
      retrieved: result.retrieved.map((chunk) => ({
        id: chunk.id,
        docId: chunk.docId,
        docTitle: chunk.docTitle,
        section: chunk.section,
        sourcePath: chunk.sourcePath,
        text: chunk.text,
        score: chunk.score,
        bm25Score: chunk.bm25Score,
        denseScore: chunk.denseScore,
        rerankScore: chunk.rerankScore,
        reasons: chunk.reasons,
      })),
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Failed to answer question" },
      { status: 500 },
    );
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    mode: resolveMode(),
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
  });
}
