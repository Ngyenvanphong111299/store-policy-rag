const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "in",
  "on",
  "at",
  "to",
  "for",
  "of",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "must",
  "can",
  "this",
  "that",
  "these",
  "those",
  "i",
  "you",
  "he",
  "she",
  "it",
  "we",
  "they",
  "me",
  "my",
  "your",
  "our",
  "their",
  "with",
  "from",
  "as",
  "by",
  "about",
  "into",
  "over",
  "after",
  "before",
  "between",
  "through",
  "during",
  "without",
  "what",
  "which",
  "who",
  "whom",
  "how",
  "when",
  "where",
  "why",
  "if",
  "then",
  "than",
  "so",
  "too",
  "very",
  "just",
  "also",
  "not",
  "no",
  "yes",
  "please",
  "tell",
  "know",
  "need",
  "want",
  "get",
  "got",
]);

/** Light stemmer: plurals, -ing/-ed (enough for retail keyword match) */
export function stem(token: string): string {
  let t = token;
  if (t.length <= 3) return t;
  if (t.endsWith("ies") && t.length > 4) t = t.slice(0, -3) + "y";
  else if (t.endsWith("ses") || t.endsWith("xes") || t.endsWith("zes"))
    t = t.slice(0, -2);
  else if (t.endsWith("s") && !t.endsWith("ss") && !t.endsWith("us"))
    t = t.slice(0, -1);
  if (t.endsWith("ing") && t.length > 5) {
    t = t.slice(0, -3);
    // shipping -> shipp -> ship
    if (t.length >= 4 && t.at(-1) === t.at(-2) && !"aeiou".includes(t.at(-1)!)) {
      t = t.slice(0, -1);
    }
  } else if (t.endsWith("ed") && t.length > 4) {
    t = t.slice(0, -2);
    if (t.length >= 4 && t.at(-1) === t.at(-2) && !"aeiou".includes(t.at(-1)!)) {
      t = t.slice(0, -1);
    }
  }
  return t;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9%$]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);
}

export function uniqueTokens(tokens: string[]): string[] {
  return [...new Set(tokens)];
}
