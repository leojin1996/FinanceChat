export type Language = "zh-CN" | "en-US";

export type Role = "system" | "user" | "assistant";

export type DocumentType = "txt" | "md" | "pdf" | "docx" | "csv" | "json" | "xlsx" | "unsupported";

export type SourceType = "document" | "memory";

export interface RetrievedSource {
  id: string;
  sourceType: SourceType;
  sourceId: string;
  text: string;
  score: number;
  metadata: Record<string, string | number | boolean | null | undefined>;
}

export interface Message {
  id: string;
  role: Role;
  content: string;
  thinking?: string;
  createdAt: string;
  sources?: RetrievedSource[];
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: Message[];
}

export interface DocumentRecord {
  id: string;
  name: string;
  type: Exclude<DocumentType, "unsupported">;
  status: "indexing" | "ready" | "failed";
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
  error?: string;
}

export interface VectorChunk {
  id: string;
  sourceType: SourceType;
  sourceId: string;
  text: string;
  embedding: number[];
  metadata: Record<string, string | number | boolean | null | undefined>;
}

export interface RankedVectorChunk extends VectorChunk {
  score: number;
}

export interface Settings {
  language: Language;
  chatModel: string;
  embeddingModel: string;
  systemPrompt: string;
  temperature: number;
  topP: number;
  topK: number;
  contextWindow: number;
  memoryEnabled: boolean;
  knowledgeEnabled: boolean;
  onboarded: boolean;
}

export interface OllamaHealth {
  running: boolean;
  chatModelAvailable: boolean;
  embeddingModelAvailable: boolean;
  models: string[];
  error?: string;
}

export interface WeatherToolArguments {
  locationQuery: string;
  useIpLocation: boolean;
  days: number;
  includeLifestyleAdvice: boolean;
}

export type ToolDecisionNone = { tool: "none" };

export type ToolDecisionWeather = {
  tool: "weather";
  arguments: WeatherToolArguments;
};

export type ToolDecision = ToolDecisionNone | ToolDecisionWeather;

export interface WeatherResolvedLocation {
  city: string;
  region?: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  source: "user-input" | "ip-geolocation";
}

export interface WeatherCurrentConditions {
  temperatureC: number;
  apparentTemperatureC?: number;
  weatherCode: number;
  windSpeedKph?: number;
  isDay: boolean;
}

export interface WeatherForecastDay {
  date: string;
  weatherCode: number;
  tempMinC: number;
  tempMaxC: number;
  precipitationProbabilityMax?: number;
}

export interface WeatherAirQuality {
  aqi?: number;
  pm2_5?: number;
  pm10?: number;
  category?: string;
}

export interface WeatherToolResult {
  resolvedLocation: WeatherResolvedLocation;
  current: WeatherCurrentConditions;
  forecast: WeatherForecastDay[];
  airQuality?: WeatherAirQuality;
}

export interface WeatherToolError {
  code: string;
  message: string;
}

export type WeatherToolResponse =
  | { ok: true; result: WeatherToolResult }
  | { ok: false; error: WeatherToolError };

export interface ChatSendRequest {
  requestId: string;
  conversationId?: string;
  content: string;
  memoryEnabled: boolean;
  knowledgeEnabled: boolean;
}

export interface ChatSendResult {
  requestId: string;
  conversationId: string;
  userMessage: Message;
  assistantMessage: Message;
}

export interface ChatTokenEvent {
  requestId: string;
  conversationId: string;
  messageId: string;
  kind: "content" | "thinking";
  token: string;
}

export interface ChatDoneEvent {
  requestId: string;
  conversationId: string;
  message: Message;
}

export interface ChatErrorEvent {
  requestId: string;
  conversationId?: string;
  message: string;
}

export interface DocumentImportResult {
  document: DocumentRecord;
}

export interface KnowledgeSearchRequest {
  query: string;
  limit?: number;
}
