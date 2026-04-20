import type {
  AkshareToolArguments,
  FundamentalAnalyzerToolArguments,
  NewsAggregatorToolArguments,
  ToolDecision,
  ToolDecisionWeather
} from "../../shared/types";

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

const FUNDAMENTAL_PATTERNS = [
  /基本面/u,
  /基本面分析/u,
  /财务分析/u,
  /财务状况/u,
  /估值/u,
  /\bfundamental(?:s)?\b/i,
  /\bvaluation\b/i,
  /\bfinancial analysis\b/i
];

const NEWS_PATTERNS = [
  /消息面/u,
  /新闻面/u,
  /最近新闻/u,
  /新闻/u,
  /资讯/u,
  /舆情/u,
  /催化/u,
  /利好/u,
  /利空/u,
  /\bnews\b/i
];

const AKSHARE_PATTERNS = [
  /行情面/u,
  /行情/u,
  /报价/u,
  /最新价/u,
  /股价/u,
  /走势/u,
  /K线/u,
  /k线/u,
  /日线/u,
  /周线/u,
  /月线/u,
  /历史行情/u,
  /资金流/u,
  /主力资金/u,
  /\bquote\b/i,
  /\bprice\b/i,
  /\bhistory\b/i,
  /\btrend\b/i,
  /\bchart\b/i,
  /\bfund flow\b/i
];

const COMMON_REQUEST_PREFIX_PATTERN =
  /^(?:请问|想问(?:下)?|帮我(?:做|看|查|分析|聚合|梳理)(?:下|一下)?|帮忙(?:做|看|查|分析|聚合|梳理)(?:下|一下)?|看看|查下|查一下|分析下|分析一下|告诉我|想知道|我想知道|给我|替我|麻烦你|请|可以(?:帮我)?|能不能(?:帮我)?)/u;
const COMMON_REQUEST_SUFFIX_PATTERN = /(?:怎么样|如何|怎么看|咋样|分析|看下|看一下|查下|查一下|一下|情况|吗|呢|呀|啊)+$/u;
const TEMPORAL_OR_QUALIFIER_PATTERN =
  /(?:最近|近期|近来|最新|当前|目前|现在|今日|今天|昨日|昨天|近(?:一|二|三|四|五|六|七|八|九|十|两|\d+)(?:天|日|周|个月|月)|过去(?:一|二|三|四|五|六|七|八|九|十|两|\d+)(?:天|日|周|个月|月))/gu;
const FUNDAMENTAL_TOPIC_PATTERN =
  /(?:的)?(?:基本面分析|基本面|财务分析|财务状况|财务质量|估值分析|估值|fundamental(?:s)?|valuation|financial analysis)/giu;
const NEWS_TOPIC_PATTERN = /(?:的)?(?:消息面|新闻面|最近新闻|新闻|资讯|舆情|催化|利好|利空|news)/giu;
const AKSHARE_TOPIC_PATTERN =
  /(?:的)?(?:行情面|行情|报价|最新价|股价|走势|K线|k线|日线|周线|月线|历史行情|资金流|主力资金|quote|price|history|trend|chart|fund flow)/giu;
const BROAD_MARKET_TARGET_PATTERN =
  /^(?:大盘|A股|a股|市场|股市|指数|沪深|沪深300|上证|上证指数|深证|深证成指|创业板|科创板)$/u;
const BROAD_A_SHARE_MARKET_PATTERN =
  /(?:(?:A股|a股|两市|沪深两市|全市场).*(?:大盘|市场|股市|资金流|怎么看|如何|走势|行情)|(?:大盘|市场|股市).*(?:A股|a股|两市|沪深两市|全市场))/u;
const NAMED_INDEX_PATTERN =
  /(?:上证指数|上证综指|深证成指|创业板指|沪深300|上证50|科创50|北证50|中证(?:500|800|1000))/u;
const INDUSTRY_BOARD_TARGET_PATTERN = /(.+?)行业板块$/u;
const CONCEPT_BOARD_TARGET_PATTERN = /(.+?)概念板块$/u;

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

const trimFinanceTarget = (raw: string, topicPattern: RegExp): string => {
  return raw
    .normalize("NFKC")
    .trim()
    .replace(/^[，。！？、,.!?/\s]+/gu, "")
    .replace(COMMON_REQUEST_PREFIX_PATTERN, "")
    .replace(topicPattern, "")
    .replace(TEMPORAL_OR_QUALIFIER_PATTERN, "")
    .replace(COMMON_REQUEST_SUFFIX_PATTERN, "")
    .replace(/[，。！？、,.!?/\s]+/gu, "")
    .trim();
};

const extractStockCode = (message: string): string | null => {
  const match = message.match(/(?:^|[^0-9])([0-9]{6})(?:[^0-9]|$)/);
  return match?.[1] ?? null;
};

export const inferFundamentalAnalyzerToolArguments = (message: string): FundamentalAnalyzerToolArguments | null => {
  const trimmed = message.trim();
  if (!trimmed || !FUNDAMENTAL_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return null;
  }

  const stockCode = extractStockCode(trimmed);
  if (stockCode) {
    return {
      query: stockCode,
      market: "cn_stock"
    };
  }

  const target = trimFinanceTarget(trimmed, FUNDAMENTAL_TOPIC_PATTERN);
  if (!target) {
    return null;
  }

  return {
    query: target,
    market: "cn_stock"
  };
};

const inferNewsDays = (message: string): number => {
  if (/(今天|今日|\btoday\b)/i.test(message)) {
    return 1;
  }
  if (/(近(?:三|3)(?:天|日)|(?:三|3)(?:天|日))/u.test(message)) {
    return 3;
  }
  if (/(近(?:五|5)(?:天|日)|(?:五|5)(?:天|日))/u.test(message)) {
    return 5;
  }
  if (/(近(?:一|1)?周|最近一周|近(?:七|7)天|(?:七|7)天|本周)/u.test(message)) {
    return 7;
  }
  if (/(近(?:两|2)周|(?:两|2)周|14天)/u.test(message)) {
    return 14;
  }
  if (/(近(?:一|1)?个月|最近一个月|近30天|30天)/u.test(message)) {
    return 30;
  }
  return 7;
};

const inferNewsScope = (message: string, target: string): NewsAggregatorToolArguments["scope"] => {
  if (BROAD_MARKET_TARGET_PATTERN.test(target) || /(?:A股|a股|大盘|市场|股市)/u.test(message)) {
    return "market";
  }
  return "stock";
};

export const inferNewsAggregatorToolArguments = (message: string): NewsAggregatorToolArguments | null => {
  const trimmed = message.trim();
  if (!trimmed || !NEWS_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return null;
  }

  const stockCode = extractStockCode(trimmed);
  if (stockCode) {
    return {
      query: stockCode,
      scope: "stock",
      days: inferNewsDays(trimmed),
      limit: 10
    };
  }

  const target = trimFinanceTarget(trimmed, NEWS_TOPIC_PATTERN);
  if (!target) {
    return null;
  }

  const scope = inferNewsScope(trimmed, target);
  if (scope === "stock" && BROAD_MARKET_TARGET_PATTERN.test(target)) {
    return null;
  }

  return {
    query: target,
    scope,
    days: inferNewsDays(trimmed),
    limit: 10
  };
};

const inferAkshareAction = (message: string): AkshareToolArguments["action"] => {
  if (/(资金流|主力资金|fund flow)/i.test(message)) {
    return "fund_flow";
  }
  if (/(走势|K线|k线|日线|周线|月线|历史行情|\bhistory\b|\btrend\b|\bchart\b)/i.test(message)) {
    return "history";
  }
  return "quote";
};

const buildAkshareArguments = (
  market: AkshareToolArguments["market"],
  action: AkshareToolArguments["action"],
  query: string,
  limit: number
): AkshareToolArguments => ({
  market,
  action,
  query,
  startDate: "",
  endDate: "",
  period: "daily",
  adjust: "none",
  reportType: "balance_sheet",
  limit
});

const inferBoardAkshareArguments = (target: string): AkshareToolArguments | null => {
  const normalizedTarget = target.trim();
  const industryMatch = normalizedTarget.match(INDUSTRY_BOARD_TARGET_PATTERN);
  if (industryMatch?.[1]?.trim()) {
    return buildAkshareArguments("industry_board", "history", industryMatch[1].trim(), 20);
  }

  const conceptMatch = normalizedTarget.match(CONCEPT_BOARD_TARGET_PATTERN);
  if (conceptMatch?.[1]?.trim()) {
    return buildAkshareArguments("concept_board", "history", conceptMatch[1].trim(), 20);
  }

  return null;
};

export const inferAkshareToolArguments = (message: string): AkshareToolArguments | null => {
  const trimmed = message.trim();
  const hasAkshareSignal = AKSHARE_PATTERNS.some((pattern) => pattern.test(trimmed));
  const hasBroadMarketSignal = BROAD_A_SHARE_MARKET_PATTERN.test(trimmed);
  if (!trimmed || (!hasAkshareSignal && !hasBroadMarketSignal)) {
    return null;
  }

  const stockCode = extractStockCode(trimmed);
  if (stockCode) {
    const action = inferAkshareAction(trimmed);
    return buildAkshareArguments("stock", action, stockCode, action === "history" ? 20 : 10);
  }

  const target = trimFinanceTarget(trimmed, AKSHARE_TOPIC_PATTERN);
  if (NAMED_INDEX_PATTERN.test(trimmed) || (target && NAMED_INDEX_PATTERN.test(target))) {
    return null;
  }

  if (hasBroadMarketSignal) {
    return buildAkshareArguments("stock", "market_fund_flow", "", 10);
  }

  if (!target) {
    return null;
  }

  const boardArguments = inferBoardAkshareArguments(target);
  if (boardArguments) {
    return boardArguments;
  }

  if (BROAD_MARKET_TARGET_PATTERN.test(target) || /(?:大盘|指数)/u.test(target)) {
    return null;
  }

  const action = inferAkshareAction(trimmed);
  return buildAkshareArguments("stock", action, target, action === "history" ? 20 : 10);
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
