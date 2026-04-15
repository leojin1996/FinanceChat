import type { ReactNode } from "react";

type MarkdownBlock =
  | { type: "paragraph"; text: string }
  | { type: "unordered-list"; items: string[] }
  | { type: "ordered-list"; items: string[] };

const unorderedListPattern = /^\s*[*-]\s+(.+)$/;
const orderedListPattern = /^\s*\d+\.\s+(.+)$/;
const renderInlineMarkdown = (text: string): ReactNode[] => {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  const boldPattern = /\*\*(.+?)\*\*/g;

  for (const match of text.matchAll(boldPattern)) {
    const start = match.index ?? 0;
    const [fullMatch, boldText] = match;

    if (start > lastIndex) {
      parts.push(text.slice(lastIndex, start));
    }

    parts.push(
      <strong key={`${start}-${boldText}`}>
        {boldText}
      </strong>
    );
    lastIndex = start + fullMatch.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length > 0 ? parts : [text];
};

const renderInlineParagraph = (text: string): ReactNode[] =>
  text.split("\n").flatMap((line, index, lines) => {
    const segment: ReactNode[] = [
      <span key={`line-${index}`}>{renderInlineMarkdown(line)}</span>
    ];

    if (index < lines.length - 1) {
      segment.push(<br key={`br-${index}`} />);
    }

    return segment;
  });

const parseMarkdownBlocks = (content: string): MarkdownBlock[] => {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const currentLine = lines[index];

    if (!currentLine.trim()) {
      index += 1;
      continue;
    }

    const unorderedMatch = currentLine.match(unorderedListPattern);
    if (unorderedMatch) {
      const items: string[] = [];

      while (index < lines.length) {
        const match = lines[index].match(unorderedListPattern);
        if (!match) {
          break;
        }
        items.push(match[1]);
        index += 1;
      }

      blocks.push({ type: "unordered-list", items });
      continue;
    }

    const orderedMatch = currentLine.match(orderedListPattern);
    if (orderedMatch) {
      const items: string[] = [];

      while (index < lines.length) {
        const match = lines[index].match(orderedListPattern);
        if (!match) {
          break;
        }
        items.push(match[1]);
        index += 1;
      }

      blocks.push({ type: "ordered-list", items });
      continue;
    }

    const paragraphLines: string[] = [];

    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) {
        break;
      }
      if (unorderedListPattern.test(line) || orderedListPattern.test(line)) {
        break;
      }

      paragraphLines.push(line);
      index += 1;
    }

    blocks.push({ type: "paragraph", text: paragraphLines.join("\n") });
  }

  return blocks;
};

export const renderAssistantMarkdown = (content: string): ReactNode[] =>
  parseMarkdownBlocks(content).map((block, index) => {
    if (block.type === "unordered-list") {
      return (
        <ul key={`block-${index}`}>
          {block.items.map((item, itemIndex) => (
            <li key={`item-${itemIndex}`}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
    }

    if (block.type === "ordered-list") {
      return (
        <ol key={`block-${index}`}>
          {block.items.map((item, itemIndex) => (
            <li key={`item-${itemIndex}`}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>
      );
    }

    return <p key={`block-${index}`}>{renderInlineParagraph(block.text)}</p>;
  });
