export interface TextChunk {
  id: string;
  index: number;
  text: string;
}

export interface ChunkOptions {
  maxChars?: number;
  overlapChars?: number;
}

export const chunkText = (input: string, options: ChunkOptions = {}): TextChunk[] => {
  const maxChars = options.maxChars ?? 1800;
  const overlapChars = options.overlapChars ?? 250;
  const normalized = input.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim();

  if (!normalized) {
    return [];
  }

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    if (!current) {
      current = paragraph;
      continue;
    }

    if (`${current}\n\n${paragraph}`.length <= maxChars) {
      current = `${current}\n\n${paragraph}`;
      continue;
    }

    chunks.push(current);
    const overlap = current.slice(Math.max(0, current.length - overlapChars)).trim();
    current = overlap ? `${overlap}\n\n${paragraph}` : paragraph;

    while (current.length > maxChars + overlapChars) {
      chunks.push(current.slice(0, maxChars).trim());
      const tail = current.slice(Math.max(0, maxChars - overlapChars), maxChars).trim();
      current = `${tail}\n\n${current.slice(maxChars).trim()}`.trim();
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks
    .map((text) => text.trim())
    .filter(Boolean)
    .map((text, index) => ({
      id: `chunk-${index}`,
      index,
      text
    }));
};
