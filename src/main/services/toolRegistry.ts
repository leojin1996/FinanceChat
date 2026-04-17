import type {
  AkshareAction,
  AkshareAdjust,
  AkshareMarket,
  AksharePeriod,
  AkshareReportType,
  AkshareToolArguments,
  AkshareToolResponse,
  FundamentalAnalyzerMarket,
  FundamentalAnalyzerToolArguments,
  FundamentalAnalyzerToolResponse,
  NewsAggregatorScope,
  NewsAggregatorToolArguments,
  NewsAggregatorToolResponse,
  WebSearchToolArguments,
  WebSearchToolResponse,
  WebSearchTopic,
  WeatherToolArguments,
  WeatherToolResponse
} from "../../shared/types";

export interface OllamaFunctionToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, unknown>;
      required: string[];
    };
  };
}

export interface ToolExecutionResult<TResult = unknown, TArgs = unknown> {
  toolName: string;
  args: TArgs;
  result: TResult;
  summary: string;
}

export interface ToolRegistry {
  listDefinitions(): OllamaFunctionToolDefinition[];
  execute(name: string, rawArgs: unknown, signal?: AbortSignal): Promise<ToolExecutionResult>;
}

export interface ToolRegistryDependencies {
  weather?: {
    callWeather(args: WeatherToolArguments, signal?: AbortSignal): Promise<WeatherToolResponse>;
  };
  akshare?: {
    callAkshare(args: AkshareToolArguments, signal?: AbortSignal): Promise<AkshareToolResponse>;
  };
  fundamentalAnalyzer?: {
    callFundamentalAnalyzer(
      args: FundamentalAnalyzerToolArguments,
      signal?: AbortSignal
    ): Promise<FundamentalAnalyzerToolResponse>;
  };
  newsAggregator?: {
    callNewsAggregator(
      args: NewsAggregatorToolArguments,
      signal?: AbortSignal
    ): Promise<NewsAggregatorToolResponse>;
  };
  webSearch?: {
    callWebSearch(args: WebSearchToolArguments, signal?: AbortSignal): Promise<WebSearchToolResponse>;
  };
}

const WEATHER_TOOL_NAME = "weather.get_weather";
const AKSHARE_TOOL_NAME = "akshare.query_market_data";
const FUNDAMENTAL_ANALYZER_TOOL_NAME = "fundamental_analyzer.analyze_company";
const NEWS_AGGREGATOR_TOOL_NAME = "news_aggregator.aggregate_news";
const WEB_SEARCH_TOOL_NAME = "web_search.search";
const DEFAULT_AKSHARE_ARGS: AkshareToolArguments = {
  market: "stock",
  action: "quote",
  query: "",
  startDate: "",
  endDate: "",
  period: "daily",
  adjust: "none",
  reportType: "balance_sheet",
  limit: 10
};
const DEFAULT_FUNDAMENTAL_ANALYZER_ARGS: FundamentalAnalyzerToolArguments = {
  query: "",
  market: "cn_stock"
};
const DEFAULT_NEWS_AGGREGATOR_ARGS: NewsAggregatorToolArguments = {
  query: "",
  scope: "topic",
  days: 7,
  limit: 10
};
const DEFAULT_WEB_SEARCH_ARGS: WebSearchToolArguments = {
  query: "",
  topic: "general",
  limit: 8
};
const AKSHARE_ACTIONS_BY_MARKET: Record<AkshareMarket, AkshareAction[]> = {
  stock: [
    "quote",
    "history",
    "intraday",
    "order_book",
    "fund_flow",
    "market_fund_flow",
    "financial_report",
    "financial_indicator",
    "earnings_report",
    "earnings_forecast"
  ],
  industry_board: ["list", "history"],
  concept_board: ["list", "history"],
  etf: ["quote", "history"],
  convertible_bond: ["quote"],
  futures: ["main_contracts", "history"],
  option: ["quote", "history"],
  forex: ["quote", "history"]
};
const AKSHARE_PERIODS = new Set<AksharePeriod>(["daily", "weekly", "monthly", "1m", "5m", "15m", "30m", "60m"]);
const AKSHARE_ADJUSTS = new Set<AkshareAdjust>(["none", "qfq", "hfq"]);
const AKSHARE_REPORT_TYPES = new Set<AkshareReportType>(["balance_sheet", "income_statement", "cash_flow"]);
const FUNDAMENTAL_ANALYZER_MARKETS = new Set<FundamentalAnalyzerMarket>(["cn_stock", "hk_stock", "us_stock"]);
const NEWS_AGGREGATOR_SCOPES = new Set<NewsAggregatorScope>(["stock", "sector", "market", "topic"]);
const WEB_SEARCH_TOPICS = new Set<WebSearchTopic>(["general", "finance"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const clampDays = (value: unknown): number => {
  const parsed = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 3;
  return Math.min(5, Math.max(1, parsed));
};

const clampLimit = (value: unknown): number => {
  const parsed = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : DEFAULT_AKSHARE_ARGS.limit;
  return Math.min(50, Math.max(1, parsed));
};

const clampNewsDays = (value: unknown): number => {
  const parsed =
    typeof value === "number" && Number.isFinite(value) ? Math.round(value) : DEFAULT_NEWS_AGGREGATOR_ARGS.days;
  return Math.min(30, Math.max(1, parsed));
};

const clampNewsLimit = (value: unknown): number => {
  const parsed =
    typeof value === "number" && Number.isFinite(value) ? Math.round(value) : DEFAULT_NEWS_AGGREGATOR_ARGS.limit;
  return Math.min(20, Math.max(1, parsed));
};

const clampWebLimit = (value: unknown): number => {
  const parsed =
    typeof value === "number" && Number.isFinite(value) ? Math.round(value) : DEFAULT_WEB_SEARCH_ARGS.limit;
  return Math.min(20, Math.max(1, parsed));
};

const normalizeCompactDate = (value: unknown): string => {
  if (typeof value !== "string") {
    return "";
  }
  const digits = value.replace(/\D/g, "");
  return digits.length === 8 ? digits : "";
};

const isAkshareMarket = (value: unknown): value is AkshareMarket =>
  typeof value === "string" && value in AKSHARE_ACTIONS_BY_MARKET;

const normalizePeriod = (value: unknown): AksharePeriod =>
  typeof value === "string" && AKSHARE_PERIODS.has(value as AksharePeriod)
    ? (value as AksharePeriod)
    : DEFAULT_AKSHARE_ARGS.period;

const normalizeAdjust = (value: unknown): AkshareAdjust =>
  typeof value === "string" && AKSHARE_ADJUSTS.has(value as AkshareAdjust)
    ? (value as AkshareAdjust)
    : DEFAULT_AKSHARE_ARGS.adjust;

const normalizeReportType = (value: unknown): AkshareReportType =>
  typeof value === "string" && AKSHARE_REPORT_TYPES.has(value as AkshareReportType)
    ? (value as AkshareReportType)
    : DEFAULT_AKSHARE_ARGS.reportType;

const normalizeWeatherArgs = (rawArgs: unknown): WeatherToolArguments => {
  if (!isRecord(rawArgs)) {
    return {
      locationQuery: "",
      useIpLocation: true,
      days: 3,
      includeLifestyleAdvice: true
    };
  }

  const locationQuery = typeof rawArgs.locationQuery === "string" ? rawArgs.locationQuery.trim() : "";
  const useIpLocation =
    typeof rawArgs.useIpLocation === "boolean" ? rawArgs.useIpLocation : locationQuery.length === 0;

  return {
    locationQuery,
    useIpLocation,
    days: clampDays(rawArgs.days),
    includeLifestyleAdvice:
      typeof rawArgs.includeLifestyleAdvice === "boolean" ? rawArgs.includeLifestyleAdvice : true
  };
};

const normalizeAkshareArgs = (rawArgs: unknown): AkshareToolArguments => {
  if (!isRecord(rawArgs)) {
    return DEFAULT_AKSHARE_ARGS;
  }

  const market = isAkshareMarket(rawArgs.market) ? rawArgs.market : DEFAULT_AKSHARE_ARGS.market;
  const action = typeof rawArgs.action === "string" ? rawArgs.action : DEFAULT_AKSHARE_ARGS.action;
  const supportedActions = AKSHARE_ACTIONS_BY_MARKET[market];
  if (!supportedActions.includes(action as AkshareAction)) {
    throw new Error("Unsupported AkShare market/action combination");
  }

  return {
    market,
    action: action as AkshareAction,
    query: typeof rawArgs.query === "string" ? rawArgs.query.trim() : "",
    startDate: normalizeCompactDate(rawArgs.startDate),
    endDate: normalizeCompactDate(rawArgs.endDate),
    period: normalizePeriod(rawArgs.period),
    adjust: normalizeAdjust(rawArgs.adjust),
    reportType: normalizeReportType(rawArgs.reportType),
    limit: clampLimit(rawArgs.limit)
  };
};

const normalizeFundamentalAnalyzerArgs = (rawArgs: unknown): FundamentalAnalyzerToolArguments => {
  if (!isRecord(rawArgs)) {
    return DEFAULT_FUNDAMENTAL_ANALYZER_ARGS;
  }

  const market =
    typeof rawArgs.market === "string" && FUNDAMENTAL_ANALYZER_MARKETS.has(rawArgs.market as FundamentalAnalyzerMarket)
      ? (rawArgs.market as FundamentalAnalyzerMarket)
      : DEFAULT_FUNDAMENTAL_ANALYZER_ARGS.market;

  return {
    query: typeof rawArgs.query === "string" ? rawArgs.query.trim() : "",
    market
  };
};

const normalizeNewsAggregatorArgs = (rawArgs: unknown): NewsAggregatorToolArguments => {
  if (!isRecord(rawArgs)) {
    return DEFAULT_NEWS_AGGREGATOR_ARGS;
  }

  const scope =
    typeof rawArgs.scope === "string" && NEWS_AGGREGATOR_SCOPES.has(rawArgs.scope as NewsAggregatorScope)
      ? (rawArgs.scope as NewsAggregatorScope)
      : DEFAULT_NEWS_AGGREGATOR_ARGS.scope;

  return {
    query: typeof rawArgs.query === "string" ? rawArgs.query.trim() : "",
    scope,
    days: clampNewsDays(rawArgs.days),
    limit: clampNewsLimit(rawArgs.limit)
  };
};

const normalizeWebSearchArgs = (rawArgs: unknown): WebSearchToolArguments => {
  if (!isRecord(rawArgs)) {
    return DEFAULT_WEB_SEARCH_ARGS;
  }

  const topic =
    typeof rawArgs.topic === "string" && WEB_SEARCH_TOPICS.has(rawArgs.topic as WebSearchTopic)
      ? (rawArgs.topic as WebSearchTopic)
      : DEFAULT_WEB_SEARCH_ARGS.topic;

  return {
    query: typeof rawArgs.query === "string" ? rawArgs.query.trim() : "",
    topic,
    limit: clampWebLimit(rawArgs.limit)
  };
};

const summarizeWeatherResult = (result: WeatherToolResponse): string => {
  if (!result.ok) {
    return `Weather lookup failed: ${result.error.code}`;
  }

  const location = result.result.resolvedLocation.city;
  const temperature = result.result.current.temperatureC;
  return `${location}: ${temperature}C`;
};

const summarizeAkshareResult = (result: AkshareToolResponse): string => {
  if (!result.ok) {
    return `AkShare lookup failed: ${result.error.code}`;
  }

  return result.result.summary;
};

const summarizeFundamentalAnalyzerResult = (result: FundamentalAnalyzerToolResponse): string => {
  if (!result.ok) {
    return `Fundamental analyzer failed: ${result.error.code}`;
  }

  return result.result.summary;
};

const summarizeNewsAggregatorResult = (result: NewsAggregatorToolResponse): string => {
  if (!result.ok) {
    return `News aggregator failed: ${result.error.code}`;
  }

  return result.result.summary;
};

const summarizeWebSearchResult = (result: WebSearchToolResponse): string => {
  if (!result.ok) {
    return `Web search failed: ${result.error.code}`;
  }

  return result.result.summary;
};

export const createToolRegistry = (deps: ToolRegistryDependencies): ToolRegistry => {
  const weatherDefinition: OllamaFunctionToolDefinition = {
    type: "function",
    function: {
      name: WEATHER_TOOL_NAME,
      description: "Get current weather, short forecast, and air quality for a city or approximate IP location.",
      parameters: {
        type: "object",
        properties: {
          locationQuery: {
            type: "string",
            description: "Named city or place to query. Use an empty string when falling back to approximate IP location."
          },
          useIpLocation: {
            type: "boolean",
            description: "Use approximate IP-based location when the user did not name a place."
          },
          days: {
            type: "integer",
            minimum: 1,
            maximum: 5,
            description: "How many forecast days to fetch."
          },
          includeLifestyleAdvice: {
            type: "boolean",
            description: "Whether the final assistant response should include practical clothing or umbrella advice."
          }
        },
        required: ["locationQuery", "useIpLocation", "days", "includeLifestyleAdvice"]
      }
    }
  };
  const akshareDefinition: OllamaFunctionToolDefinition = {
    type: "function",
    function: {
      name: AKSHARE_TOOL_NAME,
      description: "Use AkShare to query live or recent China market data across stocks, boards, ETFs, bonds, futures, options, and forex.",
      parameters: {
        type: "object",
        properties: {
          market: {
            type: "string",
            enum: Object.keys(AKSHARE_ACTIONS_BY_MARKET),
            description: "Which market or instrument family to query."
          },
          action: {
            type: "string",
            description: "The market-specific action to execute, such as quote, history, fund_flow, or financial_report."
          },
          query: {
            type: "string",
            description: "User-facing symbol, code, name, pair, or board name. Leave empty only for list-style actions."
          },
          startDate: {
            type: "string",
            description: "Optional start date in YYYYMMDD form."
          },
          endDate: {
            type: "string",
            description: "Optional end date in YYYYMMDD form."
          },
          period: {
            type: "string",
            enum: Array.from(AKSHARE_PERIODS),
            description: "Granularity for history-style actions."
          },
          adjust: {
            type: "string",
            enum: Array.from(AKSHARE_ADJUSTS),
            description: "Adjustment mode for stock or ETF history."
          },
          reportType: {
            type: "string",
            enum: Array.from(AKSHARE_REPORT_TYPES),
            description: "Financial statement type when action is financial_report."
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 50,
            description: "Maximum number of sampled rows to return."
          }
        },
        required: ["market", "action", "query", "startDate", "endDate", "period", "adjust", "reportType", "limit"]
      }
    }
  };
  const fundamentalAnalyzerDefinition: OllamaFunctionToolDefinition = {
    type: "function",
    function: {
      name: FUNDAMENTAL_ANALYZER_TOOL_NAME,
      description: "Perform structured company fundamental analysis for a stock using financial quality, growth, valuation, peers, and risk signals.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Company name or stock code to analyze."
          },
          market: {
            type: "string",
            enum: Array.from(FUNDAMENTAL_ANALYZER_MARKETS),
            description: "Target market. v1 supports cn_stock."
          }
        },
        required: ["query", "market"]
      }
    }
  };
  const newsAggregatorDefinition: OllamaFunctionToolDefinition = {
    type: "function",
    function: {
      name: NEWS_AGGREGATOR_TOOL_NAME,
      description:
        "Aggregate recent financial news, market sentiment, event-driven narratives, and public-opinion signals for a stock, sector, market, or topic.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Stock, company, sector, market, policy topic, or event keyword to search."
          },
          scope: {
            type: "string",
            enum: Array.from(NEWS_AGGREGATOR_SCOPES),
            description: "Type of news target: stock, sector, market, or topic."
          },
          days: {
            type: "integer",
            minimum: 1,
            maximum: 30,
            description: "How many recent days of news to search."
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 20,
            description: "Maximum Tavily news results to aggregate."
          }
        },
        required: ["query", "scope", "days", "limit"]
      }
    }
  };
  const webSearchDefinition: OllamaFunctionToolDefinition = {
    type: "function",
    function: {
      name: WEB_SEARCH_TOOL_NAME,
      description:
        "Search the public web for facts, definitions, documentation, or general current information. Prefer the specialized financial news tool (news_aggregator) for stock/sector/market sentiment and event narratives.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Search query in natural language."
          },
          topic: {
            type: "string",
            enum: Array.from(WEB_SEARCH_TOPICS),
            description: "Use 'finance' for markets/companies/policy-oriented web context; 'general' otherwise."
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 20,
            description: "Maximum number of search results to return."
          }
        },
        required: ["query", "topic", "limit"]
      }
    }
  };

  return {
    listDefinitions: () => {
      const definitions: OllamaFunctionToolDefinition[] = [];
      if (deps.weather) {
        definitions.push(weatherDefinition);
      }
      if (deps.akshare) {
        definitions.push(akshareDefinition);
      }
      if (deps.fundamentalAnalyzer) {
        definitions.push(fundamentalAnalyzerDefinition);
      }
      if (deps.newsAggregator) {
        definitions.push(newsAggregatorDefinition);
      }
      if (deps.webSearch) {
        definitions.push(webSearchDefinition);
      }
      return definitions;
    },
    async execute(name: string, rawArgs: unknown, signal?: AbortSignal): Promise<ToolExecutionResult> {
      if (name === WEATHER_TOOL_NAME && deps.weather) {
        const args = normalizeWeatherArgs(rawArgs);
        const result = await deps.weather.callWeather(args, signal);
        return {
          toolName: WEATHER_TOOL_NAME,
          args,
          result,
          summary: summarizeWeatherResult(result)
        };
      }

      if (name === AKSHARE_TOOL_NAME && deps.akshare) {
        const args = normalizeAkshareArgs(rawArgs);
        const result = await deps.akshare.callAkshare(args, signal);
        return {
          toolName: AKSHARE_TOOL_NAME,
          args,
          result,
          summary: summarizeAkshareResult(result)
        };
      }

      if (name === FUNDAMENTAL_ANALYZER_TOOL_NAME && deps.fundamentalAnalyzer) {
        const args = normalizeFundamentalAnalyzerArgs(rawArgs);
        const result = await deps.fundamentalAnalyzer.callFundamentalAnalyzer(args, signal);
        return {
          toolName: FUNDAMENTAL_ANALYZER_TOOL_NAME,
          args,
          result,
          summary: summarizeFundamentalAnalyzerResult(result)
        };
      }

      if (name === NEWS_AGGREGATOR_TOOL_NAME && deps.newsAggregator) {
        const args = normalizeNewsAggregatorArgs(rawArgs);
        const result = await deps.newsAggregator.callNewsAggregator(args, signal);
        return {
          toolName: NEWS_AGGREGATOR_TOOL_NAME,
          args,
          result,
          summary: summarizeNewsAggregatorResult(result)
        };
      }

      if (name === WEB_SEARCH_TOOL_NAME && deps.webSearch) {
        const args = normalizeWebSearchArgs(rawArgs);
        const result = await deps.webSearch.callWebSearch(args, signal);
        return {
          toolName: WEB_SEARCH_TOOL_NAME,
          args,
          result,
          summary: summarizeWebSearchResult(result)
        };
      }

      throw new Error(`Unknown tool: ${name}`);
    }
  };
};
