import fs from "node:fs";
import path from "node:path";
import { tokenize } from "./tokenize";
import type { Chunk, Product } from "./types";

function projectRoot(): string {
  // Works from Next.js cwd, vitest cwd, and scripts/
  let dir = process.cwd();
  for (let i = 0; i < 5; i++) {
    if (fs.existsSync(path.join(dir, "data", "products", "catalog.json"))) {
      return dir;
    }
    dir = path.dirname(dir);
  }
  return process.cwd();
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "section";
}

function chunkText(
  text: string,
  meta: Omit<Chunk, "id" | "text" | "tokens">,
  maxChars = 700,
  idSeq: { n: number },
): Chunk[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const pieces: string[] = [];
  let buf = "";
  for (const p of paragraphs) {
    if ((buf + "\n\n" + p).length > maxChars && buf) {
      pieces.push(buf);
      buf = p;
    } else {
      buf = buf ? `${buf}\n\n${p}` : p;
    }
  }
  if (buf) pieces.push(buf);

  return pieces.map((piece, i) => {
    const section =
      meta.section ||
      piece.split("\n").find((l) => l.startsWith("#"))?.replace(/^#+\s*/, "") ||
      `part-${i + 1}`;
    idSeq.n += 1;
    const id = `${meta.docId}#${slugify(section)}-${idSeq.n}`;
    return {
      id,
      docId: meta.docId,
      docTitle: meta.docTitle,
      section,
      sourcePath: meta.sourcePath,
      text: piece,
      tokens: tokenize(`${meta.docTitle} ${section} ${piece}`),
    };
  });
}

function sectionFromMarkdown(block: string): string {
  const heading = block.match(/^#{1,3}\s+(.+)$/m);
  return heading ? heading[1].trim() : "General";
}

export function loadProducts(): Product[] {
  const root = projectRoot();
  const raw = fs.readFileSync(
    path.join(root, "data", "products", "catalog.json"),
    "utf8",
  );
  const data = JSON.parse(raw) as { products: Product[] };
  return data.products;
}

export function loadAllChunks(): Chunk[] {
  const root = projectRoot();
  const chunks: Chunk[] = [];
  const idSeq = { n: 0 };

  const products = loadProducts();
  for (const p of products) {
    const text = [
      `# ${p.name}`,
      `SKU: ${p.sku} | Category: ${p.category} | Price: $${p.price} | Size: ${p.size}`,
      `Skin types: ${p.skinTypes.join(", ")}`,
      `Key ingredients: ${p.keyIngredients.join(", ")}`,
      `Allergens: ${p.allergens.join(", ")}`,
      `In stock: ${p.inStock ? "yes" : "no"}${p.restockNote ? ` (${p.restockNote})` : ""}`,
      "",
      p.description,
      "",
      `Usage: ${p.usage}`,
    ].join("\n");

    chunks.push(
      ...chunkText(
        text,
        {
          docId: p.id,
          docTitle: p.name,
          section: p.category,
          sourcePath: `data/products/catalog.json#${p.id}`,
        },
        700,
        idSeq,
      ),
    );
  }

  const policyDir = path.join(root, "data", "policies");
  const files = fs.readdirSync(policyDir).filter((f) => f.endsWith(".md"));
  for (const file of files) {
    const sourcePath = `data/policies/${file}`;
    const full = fs.readFileSync(path.join(policyDir, file), "utf8");
    const docId = file.replace(/\.md$/, "");
    const titleMatch = full.match(/^#\s+(.+)$/m);
    const docTitle = titleMatch ? titleMatch[1] : docId;

    // Split on ## / ### headings for tighter section citations
    const parts = full.split(/(?=^#{2,3} )/m).filter((p) => p.trim());
    for (const part of parts) {
      const section = sectionFromMarkdown(part);
      chunks.push(
        ...chunkText(
          part,
          {
            docId,
            docTitle,
            section,
            sourcePath,
          },
          700,
          idSeq,
        ),
      );
    }
  }

  return chunks;
}
