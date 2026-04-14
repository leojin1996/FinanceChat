import type { ToolDecision } from "../../shared/types";

const stripJsonFence = (raw: string): string => {
  const trimmed = raw.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)```$/m.exec(trimmed);
  if (fence?.[1]) {
    return fence[1].trim();
  }
  return trimmed;
};

const extractFirstJsonObject = (raw: string): string | null => {
  const start = raw.indexOf("{");
  if (start < 0) {
    return null;
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      inString = true;
      continue;
    }
    if (ch === "{") {
      depth += 1;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return raw.slice(start, i + 1);
      }
    }
  }
  return null;
};

export const parseToolDecisionJson = (raw: string): ToolDecision | null => {
  const text = stripJsonFence(raw);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    const extracted = extractFirstJsonObject(text);
    if (!extracted) {
      return null;
    }
    try {
      parsed = JSON.parse(extracted) as unknown;
    } catch {
      return null;
    }
  }

  if (!parsed || typeof parsed !== "object") {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const tool = record.tool;
  if (tool === "none") {
    return { tool: "none" };
  }

  if (tool !== "weather") {
    return null;
  }

  const args = record.arguments;
  if (!args || typeof args !== "object") {
    return null;
  }

  const argumentRecord = args as Record<string, unknown>;
  const locationQuery = typeof argumentRecord.locationQuery === "string" ? argumentRecord.locationQuery : "";
  const useIpLocation = Boolean(argumentRecord.useIpLocation);
  const daysRaw = argumentRecord.days;
  const days = typeof daysRaw === "number" && Number.isFinite(daysRaw) ? Math.round(daysRaw) : 3;
  const includeLifestyleAdvice = Boolean(argumentRecord.includeLifestyleAdvice);

  const clampedDays = Math.min(5, Math.max(1, days));

  return {
    tool: "weather",
    arguments: {
      locationQuery,
      useIpLocation,
      days: clampedDays,
      includeLifestyleAdvice
    }
  };
};
