import type { Settings } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  language: "zh-CN",
  chatModel: "gemma4:e2b",
  embeddingModel: "bge-m3:latest",
  systemPrompt:
    "你是 FinanceChat，一个运行在本机的私密 AI 助手。优先使用用户提供的上下文和本地知识库，不能确定时要直接说明不确定。",
  temperature: 0.7,
  topP: 0.9,
  topK: 40,
  contextWindow: 131072,
  memoryEnabled: true,
  knowledgeEnabled: true,
  onboarded: false
};

const clamp = (value: unknown, fallback: number, min: number, max: number): number => {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
};

export const normalizeSettings = (input: Partial<Settings> | null | undefined): Settings => {
  const source = input ?? {};

  return {
    ...DEFAULT_SETTINGS,
    ...source,
    language: source.language === "en-US" ? "en-US" : "zh-CN",
    chatModel: typeof source.chatModel === "string" && source.chatModel.trim() ? source.chatModel : DEFAULT_SETTINGS.chatModel,
    embeddingModel:
      typeof source.embeddingModel === "string" && source.embeddingModel.trim()
        ? source.embeddingModel
        : DEFAULT_SETTINGS.embeddingModel,
    systemPrompt:
      typeof source.systemPrompt === "string" && source.systemPrompt.trim()
        ? source.systemPrompt
        : DEFAULT_SETTINGS.systemPrompt,
    temperature: clamp(source.temperature, DEFAULT_SETTINGS.temperature, 0, 2),
    topP: clamp(source.topP, DEFAULT_SETTINGS.topP, 0.01, 1),
    topK: Math.round(clamp(source.topK, DEFAULT_SETTINGS.topK, 1, 200)),
    contextWindow: Math.round(clamp(source.contextWindow, DEFAULT_SETTINGS.contextWindow, 2048, 131072)),
    memoryEnabled: source.memoryEnabled ?? DEFAULT_SETTINGS.memoryEnabled,
    knowledgeEnabled: source.knowledgeEnabled ?? DEFAULT_SETTINGS.knowledgeEnabled,
    onboarded: source.onboarded ?? DEFAULT_SETTINGS.onboarded
  };
};
