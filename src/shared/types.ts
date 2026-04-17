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
  toolTrace?: ToolTraceEntry[];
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

export type FundamentalAnalyzerMarket = "cn_stock" | "hk_stock" | "us_stock";

export interface FundamentalAnalyzerToolArguments {
  query: string;
  market?: FundamentalAnalyzerMarket;
}

export type NewsAggregatorScope = "stock" | "sector" | "market" | "topic";

export interface NewsAggregatorToolArguments {
  query: string;
  scope: NewsAggregatorScope;
  days: number;
  limit: number;
}

export type AkshareMarket =
  | "stock"
  | "industry_board"
  | "concept_board"
  | "etf"
  | "convertible_bond"
  | "futures"
  | "option"
  | "forex";

export type AkshareAction =
  | "quote"
  | "history"
  | "intraday"
  | "order_book"
  | "fund_flow"
  | "market_fund_flow"
  | "financial_report"
  | "financial_indicator"
  | "earnings_report"
  | "earnings_forecast"
  | "list"
  | "main_contracts";

export type AksharePeriod = "daily" | "weekly" | "monthly" | "1m" | "5m" | "15m" | "30m" | "60m";
export type AkshareAdjust = "none" | "qfq" | "hfq";
export type AkshareReportType = "balance_sheet" | "income_statement" | "cash_flow";

export interface AkshareToolArguments {
  market: AkshareMarket;
  action: AkshareAction;
  query: string;
  startDate: string;
  endDate: string;
  period: AksharePeriod;
  adjust: AkshareAdjust;
  reportType: AkshareReportType;
  limit: number;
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

export type AkshareToolRow = Record<string, string | number | boolean | null>;

export interface AkshareToolTimeRange {
  startDate?: string;
  endDate?: string;
  period?: AksharePeriod;
}

export interface AkshareToolResult {
  summary: string;
  market: AkshareMarket;
  action: AkshareAction;
  resolvedQuery: string;
  upstream: string;
  columns: string[];
  rows: AkshareToolRow[];
  rowCount: number;
  sampled: boolean;
  timeRange?: AkshareToolTimeRange;
  notes?: string[];
}

export interface AkshareToolError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type AkshareToolResponse =
  | { ok: true; result: AkshareToolResult }
  | { ok: false; error: AkshareToolError };

export interface FundamentalAnalyzerResolvedCompany {
  name: string;
  code: string;
  tsCode?: string;
  exchange?: string;
  industry?: string;
}

export interface FundamentalAnalyzerScore {
  score: 1 | 2 | 3 | 4 | 5;
  reason: string;
}

export interface FundamentalAnalyzerRiskFlag {
  severity: "low" | "medium" | "high";
  title: string;
  detail: string;
}

export interface FundamentalAnalyzerConclusion {
  oneLineVerdict: string;
  highlights: string[];
  coreRisks: string[];
  watchItems: string[];
}

export interface FundamentalAnalyzerToolResult {
  summary: string;
  market: FundamentalAnalyzerMarket;
  analysisVersion: string;
  resolvedCompany: FundamentalAnalyzerResolvedCompany;
  sourceBreakdown: Record<string, string>;
  companyProfile: Record<string, unknown>;
  scorecard: Record<string, FundamentalAnalyzerScore>;
  financialQuality: Record<string, unknown>;
  profitability: Record<string, unknown>;
  growth: Record<string, unknown>;
  valuation: Record<string, unknown>;
  peerComparison: Record<string, unknown>;
  riskFlags: FundamentalAnalyzerRiskFlag[];
  conclusion: FundamentalAnalyzerConclusion;
  notes?: string[];
}

export interface FundamentalAnalyzerToolError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type FundamentalAnalyzerToolResponse =
  | { ok: true; result: FundamentalAnalyzerToolResult }
  | { ok: false; error: FundamentalAnalyzerToolError };

export type NewsAggregatorSentiment = "强利好" | "弱利好" | "中性" | "弱利空" | "强利空";

export type NewsAggregatorTemperature = "极度恐慌" | "恐慌" | "偏空" | "中性" | "偏多" | "乐观" | "极度乐观";

export interface NewsAggregatorSentimentOverview {
  positive: number;
  negative: number;
  neutral: number;
  temperature: NewsAggregatorTemperature;
}

export interface NewsAggregatorEvent {
  title: string;
  url: string;
  source: string;
  content: string;
  publishedDate?: string;
  sentiment: NewsAggregatorSentiment;
  score?: number;
}

export interface NewsAggregatorToolResult {
  summary: string;
  query: string;
  scope: NewsAggregatorScope;
  days: number;
  sentimentOverview: NewsAggregatorSentimentOverview;
  coreEvents: NewsAggregatorEvent[];
  storylines: string[];
  watchItems: string[];
  sourcesUsed: string[];
  notes?: string[];
}

export interface NewsAggregatorToolError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type NewsAggregatorToolResponse =
  | { ok: true; result: NewsAggregatorToolResult }
  | { ok: false; error: NewsAggregatorToolError };

export type WebSearchTopic = "general" | "finance";

export interface WebSearchToolArguments {
  query: string;
  topic: WebSearchTopic;
  limit: number;
}

export interface WebSearchResultItem {
  title: string;
  url: string;
  content: string;
}

export interface WebSearchToolResult {
  summary: string;
  query: string;
  topic: WebSearchTopic;
  results: WebSearchResultItem[];
  sourcesUsed: string[];
  notes?: string[];
}

export interface WebSearchToolError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export type WebSearchToolResponse =
  | { ok: true; result: WebSearchToolResult }
  | { ok: false; error: WebSearchToolError };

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

export interface ToolTraceEntry {
  id: string;
  step: "model_tool_call_requested" | "tool_call_started" | "tool_call_succeeded" | "tool_call_failed" | "agent_loop_completed";
  toolName?: string;
  callId?: string;
  round: number;
  argumentsJson?: string;
  resultJson?: string;
  summary?: string;
  error?: string;
  createdAt: string;
}

export interface ChatTraceEvent {
  requestId: string;
  conversationId: string;
  messageId: string;
  entry: ToolTraceEntry;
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
