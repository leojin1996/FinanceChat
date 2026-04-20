import type { Message, RetrievedSource, Settings, WeatherToolResponse } from "../../shared/types";

export interface BuildChatMessagesInput {
  settings: Settings;
  recentMessages: Message[];
  retrievedSources: RetrievedSource[];
  maxContextChars?: number;
}

export interface OllamaChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  thinking?: string;
  tool_name?: string;
  tool_calls?: Array<{
    type: "function";
    function: {
      index?: number;
      name: string;
      arguments: unknown;
    };
  }>;
}

const sourceLabel = (source: RetrievedSource): string => {
  const name = source.metadata.name ?? source.metadata.title ?? source.sourceId;
  return `${source.sourceType}:${name}`;
};

const buildContextBlock = (sources: RetrievedSource[], budget: number): string => {
  let used = 0;
  const blocks: string[] = [];

  for (const [index, source] of sources.entries()) {
    const header = `[${index + 1}] ${sourceLabel(source)} score=${source.score.toFixed(3)}`;
    const remaining = budget - used - header.length - 2;
    if (remaining <= 0) {
      break;
    }
    const text = source.text.slice(0, remaining);
    used += header.length + text.length + 2;
    blocks.push(`${header}\n${text}`);
  }

  return blocks.join("\n\n");
};

export const buildChatMessages = ({
  settings,
  recentMessages,
  retrievedSources,
  maxContextChars = 12000
}: BuildChatMessagesInput): OllamaChatMessage[] => {
  const contextBlock = buildContextBlock(retrievedSources, maxContextChars);
  const systemParts = [
    settings.systemPrompt,
    `Reply in ${settings.language}.`,
    "Use local context as reference material only. If the answer is not supported by context, say what is uncertain."
  ];

  if (contextBlock) {
    systemParts.push(`Local context:\n${contextBlock}`);
  }

  const system: OllamaChatMessage = {
    role: "system",
    content: systemParts.join("\n\n")
  };

  return [
    system,
    ...recentMessages
      .filter((message) => message.role !== "system")
      .slice(-12)
      .map((message) => ({
        role: message.role,
        content: message.content
      }))
  ];
};

export const buildToolLoopMessages = ({
  settings,
  recentMessages,
  retrievedSources,
  maxContextChars = 12000
}: BuildChatMessagesInput): OllamaChatMessage[] => {
  const contextBlock = buildContextBlock(retrievedSources, maxContextChars);
  const systemParts = [
    settings.systemPrompt,
    `Reply in ${settings.language}.`,
    "You may use the available tools when they materially improve correctness.",
    "If a tool result is provided later in the conversation, treat it as authoritative evidence.",
    "After receiving a tool result, answer the user's original request directly.",
    "Do not reply with generic follow-up questions like 'What would you like to know about this information?' when the tool result already supports a direct answer.",
    "Use local context as reference material only. If the answer is not supported by context or tool results, say what is uncertain."
  ];

  if (contextBlock) {
    systemParts.push(`Local context:\n${contextBlock}`);
  }

  return [
    {
      role: "system",
      content: systemParts.join("\n\n")
    },
    ...recentMessages
      .filter((message) => message.role !== "system")
      .slice(-12)
      .map((message) => ({
        role: message.role,
        content: message.content
      }))
  ];
};

export const buildToolDecisionMessages = ({
  settings,
  userMessage
}: {
  settings: Settings;
  userMessage: string;
}): OllamaChatMessage[] => {
  const system: OllamaChatMessage = {
    role: "system",
    content: [
      "You are a routing model for a desktop assistant.",
      "Decide whether the user needs live weather data from a weather tool.",
      "If the user asks about current weather, forecast, umbrella, clothing, air quality, or similar, choose the weather tool.",
      "If the request is unrelated to weather, choose none.",
      "Respond with JSON only. No markdown fences. No commentary.",
      'Schema: {"tool":"none"} OR {"tool":"weather","arguments":{"locationQuery":string,"useIpLocation":boolean,"days":1-5,"includeLifestyleAdvice":boolean}}',
      "If the user names a city or place, set locationQuery to that text, useIpLocation=false.",
      "If the user does not specify a location, set locationQuery to an empty string and useIpLocation=true.",
      "Set includeLifestyleAdvice=true when practical guidance is appropriate.",
      `Write JSON keys in English. The final assistant answer will use ${settings.language}.`
    ].join("\n")
  };

  return [
    system,
    {
      role: "user",
      content: userMessage
    }
  ];
};

const formatWeatherToolPayload = (payload: WeatherToolResponse): string => {
  if (!payload.ok) {
    return [
      "Weather tool status: failed.",
      `Error code: ${payload.error.code}`,
      `Message: ${payload.error.message}`,
      "Tell the user real-time weather is unavailable and suggest naming a city if location was unclear."
    ].join("\n");
  }

  const { result } = payload;
  const lines: string[] = [
    "Weather tool data (ground truth; do not invent beyond this):",
    `Location: ${result.resolvedLocation.city}${result.resolvedLocation.region ? `, ${result.resolvedLocation.region}` : ""}, ${result.resolvedLocation.country}`,
    `Location source: ${result.resolvedLocation.source}`,
    `Timezone: ${result.resolvedLocation.timezone}`,
    `Coordinates: ${result.resolvedLocation.latitude}, ${result.resolvedLocation.longitude}`,
    "",
    "Current:",
    `- temperatureC: ${result.current.temperatureC}`,
    `- apparentTemperatureC: ${result.current.apparentTemperatureC ?? "n/a"}`,
    `- weatherCode (WMO): ${result.current.weatherCode}`,
    `- windSpeedKph: ${result.current.windSpeedKph ?? "n/a"}`,
    `- isDay: ${result.current.isDay}`,
    "",
    "Forecast (daily):"
  ];

  for (const day of result.forecast) {
    lines.push(
      `- ${day.date}: code=${day.weatherCode}, minC=${day.tempMinC}, maxC=${day.tempMaxC}, precipProbMax=${day.precipitationProbabilityMax ?? "n/a"}`
    );
  }

  if (result.airQuality) {
    lines.push("", "Air quality:");
    lines.push(`- aqi: ${result.airQuality.aqi ?? "n/a"}`);
    lines.push(`- pm2_5: ${result.airQuality.pm2_5 ?? "n/a"}`);
    lines.push(`- pm10: ${result.airQuality.pm10 ?? "n/a"}`);
    lines.push(`- category: ${result.airQuality.category ?? "n/a"}`);
  }

  lines.push(
    "",
    "Instructions:",
    "- Summarize current vs forecast clearly.",
    "- If lifestyle advice is appropriate, keep it grounded in the numbers above.",
    "- If some fields are missing, acknowledge gaps instead of guessing."
  );

  return lines.join("\n");
};

export interface BuildWeatherFinalMessagesInput {
  settings: Settings;
  recentMessages: Message[];
  retrievedSources: RetrievedSource[];
  weatherPayload: WeatherToolResponse;
  maxContextChars?: number;
}

export const buildWeatherFinalMessages = ({
  settings,
  recentMessages,
  retrievedSources,
  weatherPayload,
  maxContextChars = 12000
}: BuildWeatherFinalMessagesInput): OllamaChatMessage[] => {
  const contextBlock = buildContextBlock(retrievedSources, maxContextChars);
  const weatherBlock = formatWeatherToolPayload(weatherPayload);

  const systemParts = [
    settings.systemPrompt,
    `Reply in ${settings.language}.`,
    "The following weather block is authoritative. Do not invent weather details beyond it.",
    "Use local context as reference material only for non-weather topics. If the answer is not supported by context, say what is uncertain."
  ];

  if (contextBlock) {
    systemParts.push(`Local context:\n${contextBlock}`);
  }

  systemParts.push(weatherBlock);

  const system: OllamaChatMessage = {
    role: "system",
    content: systemParts.join("\n\n")
  };

  return [
    system,
    ...recentMessages
      .filter((message) => message.role !== "system")
      .slice(-12)
      .map((message) => ({
        role: message.role,
        content: message.content
      }))
  ];
};
