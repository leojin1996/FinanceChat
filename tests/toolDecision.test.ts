import { describe, expect, it } from "vitest";
import {
  inferAkshareToolArguments,
  inferFundamentalAnalyzerToolArguments,
  inferNewsAggregatorToolArguments,
  inferWeatherToolDecision,
  parseToolDecisionJson
} from "@main/services/toolDecision";

describe("parseToolDecisionJson", () => {
  it("parses plain JSON object", () => {
    const out = parseToolDecisionJson('{"tool":"none"}');
    expect(out).toEqual({ tool: "none" });
  });

  it("parses JSON wrapped with reasoning text", () => {
    const raw = [
      "I should call weather tool.",
      'Decision: {"tool":"weather","arguments":{"locationQuery":"Beijing","useIpLocation":false,"days":3,"includeLifestyleAdvice":true}}',
      "done."
    ].join("\n");
    const out = parseToolDecisionJson(raw);
    expect(out).toEqual({
      tool: "weather",
      arguments: {
        locationQuery: "Beijing",
        useIpLocation: false,
        days: 3,
        includeLifestyleAdvice: true
      }
    });
  });

  it("parses fenced JSON", () => {
    const out = parseToolDecisionJson(
      '```json\n{"tool":"weather","arguments":{"locationQuery":"Shanghai","useIpLocation":false,"days":6,"includeLifestyleAdvice":false}}\n```'
    );
    expect(out).toEqual({
      tool: "weather",
      arguments: {
        locationQuery: "Shanghai",
        useIpLocation: false,
        days: 5,
        includeLifestyleAdvice: false
      }
    });
  });
});

describe("inferWeatherToolDecision", () => {
  it("infers a named Chinese city for obvious weather prompts", () => {
    expect(inferWeatherToolDecision("北京天气怎么样")).toEqual({
      tool: "weather",
      arguments: {
        locationQuery: "北京",
        useIpLocation: false,
        days: 3,
        includeLifestyleAdvice: true
      }
    });
  });

  it("falls back to IP location when no place is named", () => {
    expect(inferWeatherToolDecision("今天要带伞吗？")).toEqual({
      tool: "weather",
      arguments: {
        locationQuery: "",
        useIpLocation: true,
        days: 3,
        includeLifestyleAdvice: true
      }
    });
  });

  it("ignores unrelated prompts", () => {
    expect(inferWeatherToolDecision("总结一下这个季度的财报重点")).toBeNull();
  });
});

describe("inferFundamentalAnalyzerToolArguments", () => {
  it("extracts a Chinese company name for fundamental prompts", () => {
    expect(inferFundamentalAnalyzerToolArguments("帮我分析一下贵州茅台的基本面")).toEqual({
      query: "贵州茅台",
      market: "cn_stock"
    });
  });

  it("extracts a six-digit stock code for valuation prompts", () => {
    expect(inferFundamentalAnalyzerToolArguments("看看 600519 的估值")).toEqual({
      query: "600519",
      market: "cn_stock"
    });
  });
});

describe("inferNewsAggregatorToolArguments", () => {
  it("extracts a stock query for Chinese news prompts", () => {
    expect(inferNewsAggregatorToolArguments("帮我看下贵州茅台最近消息面")).toEqual({
      query: "贵州茅台",
      scope: "stock",
      days: 7,
      limit: 10
    });
  });
});

describe("inferAkshareToolArguments", () => {
  it("maps latest market prompts to stock quote lookups", () => {
    expect(inferAkshareToolArguments("看看贵州茅台最新行情")).toEqual({
      market: "stock",
      action: "quote",
      query: "贵州茅台",
      startDate: "",
      endDate: "",
      period: "daily",
      adjust: "none",
      reportType: "balance_sheet",
      limit: 10
    });
  });

  it("maps trend prompts to stock history lookups", () => {
    expect(inferAkshareToolArguments("看看贵州茅台最近走势")).toEqual({
      market: "stock",
      action: "history",
      query: "贵州茅台",
      startDate: "",
      endDate: "",
      period: "daily",
      adjust: "none",
      reportType: "balance_sheet",
      limit: 20
    });
  });

  it("maps capital-flow prompts to stock fund flow lookups", () => {
    expect(inferAkshareToolArguments("看看贵州茅台资金流")).toEqual({
      market: "stock",
      action: "fund_flow",
      query: "贵州茅台",
      startDate: "",
      endDate: "",
      period: "daily",
      adjust: "none",
      reportType: "balance_sheet",
      limit: 10
    });
  });

  it("keeps vague broad-market prompts unresolved", () => {
    expect(inferAkshareToolArguments("今天大盘怎么看")).toBeNull();
  });

  it("maps broad A-share market prompts to market fund flow lookups", () => {
    expect(inferAkshareToolArguments("A股大盘怎么看")).toEqual({
      market: "stock",
      action: "market_fund_flow",
      query: "",
      startDate: "",
      endDate: "",
      period: "daily",
      adjust: "none",
      reportType: "balance_sheet",
      limit: 10
    });
  });

  it("maps explicit industry board prompts to board history lookups", () => {
    expect(inferAkshareToolArguments("看看小金属行业板块走势")).toEqual({
      market: "industry_board",
      action: "history",
      query: "小金属",
      startDate: "",
      endDate: "",
      period: "daily",
      adjust: "none",
      reportType: "balance_sheet",
      limit: 20
    });
  });

  it("maps explicit concept board prompts to board history lookups", () => {
    expect(inferAkshareToolArguments("看看绿色电力概念板块行情")).toEqual({
      market: "concept_board",
      action: "history",
      query: "绿色电力",
      startDate: "",
      endDate: "",
      period: "daily",
      adjust: "none",
      reportType: "balance_sheet",
      limit: 20
    });
  });

  it("keeps named index prompts unresolved until index market support exists", () => {
    expect(inferAkshareToolArguments("看看上证指数走势")).toBeNull();
  });
});
