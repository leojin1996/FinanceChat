import type { ToolDecision, ToolDecisionWeather } from "../../shared/types";

const WEATHER_PATTERNS = [
  /天气/u,
  /气温/u,
  /温度/u,
  /下雨/u,
  /降雨/u,
  /带伞/u,
  /雨伞/u,
  /空气质量/u,
  /\bweather\b/i,
  /\bforecast\b/i,
  /\btemperature\b/i,
  /\bumbrella\b/i,
  /\bair quality\b/i,
  /\baqi\b/i
];

const CHINESE_LOCATION_CUES = ["天气", "气温", "温度", "下雨", "降雨", "带伞", "雨伞", "空气质量"];

const trimChineseLocation = (raw: string): string => {
  return raw
    .normalize("NFKC")
    .trim()
    .replace(/^[，。！？、,.!?/\s]+/gu, "")
    .replace(/^(?:请问|想问(?:下)?|帮我(?:看|查)(?:下|一下)?|看看|查下|查一下|告诉我|想知道|我想知道|问下)/u, "")
    .replace(/^(?:今天|明天|后天|本周|这周|周末|最近|现在|目前)+/u, "")
    .replace(/^(?:我在|在)/u, "")
    .replace(/[，。！？、,.!?/\s]+/gu, "")
    .replace(/(?:今天|明天|后天|本周|这周|周末|最近|现在|目前|情况|适合|要不要|需要|怎么|怎么样|如何|会不会|要|会|吗|呢|呀|啊|的)+$/u, "")
    .trim();
};

const extractChineseLocation = (message: string): string | null => {
  let cueIndex = Number.POSITIVE_INFINITY;
  for (const cue of CHINESE_LOCATION_CUES) {
    const index = message.indexOf(cue);
    if (index >= 0 && index < cueIndex) {
      cueIndex = index;
    }
  }

  if (!Number.isFinite(cueIndex) || cueIndex <= 0) {
    return null;
  }

  const candidate = trimChineseLocation(message.slice(0, cueIndex));
  if (!candidate) {
    return null;
  }

  return /^[\p{Script=Han}]{2,16}$/u.test(candidate) ? candidate : null;
};

const trimEnglishLocation = (raw: string): string => {
  return raw
    .trim()
    .replace(/\b(?:today|tomorrow|tonight|now|currently|this week|next few days)\b/gi, "")
    .replace(/[?!. ,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
};

const extractEnglishLocation = (message: string): string | null => {
  const byPreposition =
    message.match(/\b(?:weather|forecast|temperature|air quality)\s+(?:in|for)\s+([A-Za-z][A-Za-z\s.'-]{1,40})/i) ??
    message.match(/\b(?:in|for)\s+([A-Za-z][A-Za-z\s.'-]{1,40})\s+(?:weather|forecast|temperature|air quality|umbrella)\b/i);
  const leadingPlace =
    byPreposition?.[1] ??
    message.match(/^([A-Za-z][A-Za-z\s.'-]{1,40})\s+(?:weather|forecast|temperature|umbrella|air quality)\b/i)?.[1];

  if (!leadingPlace) {
    return null;
  }

  const candidate = trimEnglishLocation(leadingPlace);
  if (!candidate) {
    return null;
  }

  return /^[A-Za-z][A-Za-z\s.'-]{1,40}$/.test(candidate) ? candidate : null;
};

const inferForecastDays = (message: string): number => {
  return /(这周|本周|未来几天|未来一周|\bthis week\b|\bnext few days\b)/i.test(message) ? 5 : 3;
};

export const inferWeatherToolDecision = (message: string): ToolDecisionWeather | null => {
  const trimmed = message.trim();
  if (!trimmed || !WEATHER_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return null;
  }

  const locationQuery = extractChineseLocation(trimmed) ?? extractEnglishLocation(trimmed) ?? "";

  return {
    tool: "weather",
    arguments: {
      locationQuery,
      useIpLocation: !locationQuery,
      days: inferForecastDays(trimmed),
      includeLifestyleAdvice: true
    }
  };
};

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
