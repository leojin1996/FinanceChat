import { describe, expect, it, vi } from "vitest";
import { createToolRegistry } from "@main/services/toolRegistry";

describe("toolRegistry", () => {
  it("exposes weather and akshare as Ollama function tool definitions", () => {
    const registry = createToolRegistry({
      weather: {
        callWeather: vi.fn()
      },
      akshare: {
        callAkshare: vi.fn()
      }
    });

    expect(registry.listDefinitions()).toEqual([
      {
        type: "function",
        function: {
          name: "weather.get_weather",
          description: expect.stringContaining("weather"),
          parameters: expect.objectContaining({
            type: "object",
            required: ["locationQuery", "useIpLocation", "days", "includeLifestyleAdvice"]
          })
        }
      },
      {
        type: "function",
        function: {
          name: "akshare.query_market_data",
          description: expect.stringContaining("AkShare"),
          parameters: expect.objectContaining({
            type: "object",
            required: ["market", "action", "query", "startDate", "endDate", "period", "adjust", "reportType", "limit"]
          })
        }
      }
    ]);
  });

  it("normalizes and executes weather tool arguments", async () => {
    const callWeather = vi.fn(async () => ({
      ok: true as const,
      result: {
        resolvedLocation: {
          city: "Beijing",
          region: "Beijing",
          country: "China",
          latitude: 39.9075,
          longitude: 116.39723,
          timezone: "Asia/Shanghai",
          source: "user-input" as const
        },
        current: {
          temperatureC: 15.1,
          weatherCode: 0,
          isDay: false
        },
        forecast: []
      }
    }));
    const registry = createToolRegistry({
      weather: {
        callWeather
      },
      akshare: {
        callAkshare: vi.fn()
      }
    });

    const result = await registry.execute(
      "weather.get_weather",
      {
        locationQuery: "Beijing",
        days: 6,
        useIpLocation: false
      },
      new AbortController().signal
    );

    expect(callWeather).toHaveBeenCalledWith(
      {
        locationQuery: "Beijing",
        useIpLocation: false,
        days: 5,
        includeLifestyleAdvice: true
      },
      expect.any(AbortSignal)
    );
    expect(result.summary).toContain("Beijing");
  });

  it("fails unknown tools safely", async () => {
    const registry = createToolRegistry({
      weather: {
        callWeather: vi.fn()
      },
      akshare: {
        callAkshare: vi.fn()
      }
    });

    await expect(registry.execute("finance.get_quote", {}, undefined)).rejects.toThrow("Unknown tool");
  });

  it("normalizes and executes akshare tool arguments", async () => {
    const callAkshare = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "贵州茅台 近 2 条日线",
        market: "stock" as const,
        action: "history" as const,
        resolvedQuery: "600519",
        upstream: "ak.stock_zh_a_hist",
        columns: ["日期", "收盘"],
        rows: [{ 日期: "2026-04-14", 收盘: 1500.12 }],
        rowCount: 2,
        sampled: true,
        timeRange: {
          startDate: "20260401",
          endDate: "20260415",
          period: "daily" as const
        }
      }
    }));
    const registry = createToolRegistry({
      weather: {
        callWeather: vi.fn()
      },
      akshare: {
        callAkshare
      }
    });

    const result = await registry.execute(
      "akshare.query_market_data",
      {
        market: "stock",
        action: "history",
        query: " 贵州茅台 ",
        startDate: "2026-04-01",
        endDate: "2026/04/15",
        period: "daily",
        adjust: "bogus",
        reportType: "bogus",
        limit: 100
      },
      new AbortController().signal
    );

    expect(callAkshare).toHaveBeenCalledWith(
      {
        market: "stock",
        action: "history",
        query: "贵州茅台",
        startDate: "20260401",
        endDate: "20260415",
        period: "daily",
        adjust: "none",
        reportType: "balance_sheet",
        limit: 50
      },
      expect.any(AbortSignal)
    );
    expect(result.summary).toContain("贵州茅台");
  });

  it("rejects invalid akshare market and action combinations", async () => {
    const registry = createToolRegistry({
      weather: {
        callWeather: vi.fn()
      },
      akshare: {
        callAkshare: vi.fn()
      }
    });

    await expect(
      registry.execute(
        "akshare.query_market_data",
        {
          market: "etf",
          action: "market_fund_flow"
        },
        undefined
      )
    ).rejects.toThrow("Unsupported AkShare market/action combination");
  });

  it("exposes fundamental analyzer as an Ollama function tool definition", () => {
    const registry = createToolRegistry({
      weather: {
        callWeather: vi.fn()
      },
      akshare: {
        callAkshare: vi.fn()
      },
      fundamentalAnalyzer: {
        callFundamentalAnalyzer: vi.fn()
      }
    });

    expect(registry.listDefinitions()).toContainEqual({
      type: "function",
      function: {
        name: "fundamental_analyzer.analyze_company",
        description: expect.stringContaining("fundamental"),
        parameters: expect.objectContaining({
          type: "object",
          required: ["query", "market"]
        })
      }
    });
  });

  it("normalizes and executes fundamental analyzer tool arguments", async () => {
    const callFundamentalAnalyzer = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "贵州茅台基本面稳健，但估值偏高。",
        market: "cn_stock" as const,
        analysisVersion: "v1_cn_stock",
        resolvedCompany: {
          name: "贵州茅台",
          code: "600519",
          tsCode: "600519.SH",
          exchange: "SSE",
          industry: "白酒"
        },
        sourceBreakdown: {
          companyProfile: "tushare",
          valuation: "akshare"
        },
        companyProfile: {},
        scorecard: {
          financialQuality: { score: 5 as const, reason: "现金流充沛" },
          profitability: { score: 5 as const, reason: "盈利能力强" },
          growth: { score: 4 as const, reason: "增长放缓但稳定" },
          valuation: { score: 2 as const, reason: "估值较高" },
          risk: { score: 4 as const, reason: "财务风险较低" },
          overall: { score: 4 as const, reason: "基本面强但价格不便宜" }
        },
        financialQuality: {},
        profitability: {},
        growth: {},
        valuation: {},
        peerComparison: {},
        riskFlags: [],
        conclusion: {
          oneLineVerdict: "值得长期跟踪，但需关注买入估值。",
          highlights: [],
          coreRisks: [],
          watchItems: []
        }
      }
    }));
    const registry = createToolRegistry({
      weather: {
        callWeather: vi.fn()
      },
      akshare: {
        callAkshare: vi.fn()
      },
      fundamentalAnalyzer: {
        callFundamentalAnalyzer
      }
    });

    const result = await registry.execute(
      "fundamental_analyzer.analyze_company",
      {
        query: " 贵州茅台 "
      },
      new AbortController().signal
    );

    expect(callFundamentalAnalyzer).toHaveBeenCalledWith(
      {
        query: "贵州茅台",
        market: "cn_stock"
      },
      expect.any(AbortSignal)
    );
    expect(result.summary).toContain("贵州茅台");
  });

  it("exposes news aggregator as an Ollama function tool definition", () => {
    const registry = createToolRegistry({
      newsAggregator: {
        callNewsAggregator: vi.fn()
      }
    });

    expect(registry.listDefinitions()).toContainEqual({
      type: "function",
      function: {
        name: "news_aggregator.aggregate_news",
        description: expect.stringContaining("news"),
        parameters: expect.objectContaining({
          type: "object",
          required: ["query", "scope", "days", "limit"]
        })
      }
    });
  });

  it("normalizes and executes news aggregator tool arguments", async () => {
    const callNewsAggregator = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "贵州茅台近 3 天新闻情绪偏中性。",
        query: "贵州茅台",
        scope: "stock" as const,
        days: 3,
        sentimentOverview: {
          positive: 1,
          negative: 0,
          neutral: 1,
          temperature: "偏多" as const
        },
        coreEvents: [
          {
            title: "贵州茅台发布经营消息",
            url: "https://example.com/news",
            source: "example.com",
            content: "公司经营保持稳定。",
            publishedDate: "2026-04-15",
            sentiment: "弱利好" as const,
            score: 0.91
          }
        ],
        storylines: ["白酒需求稳定"],
        watchItems: ["后续关注批价变化"],
        sourcesUsed: ["Tavily"],
        notes: ["情绪仅基于标题和摘要关键词。"]
      }
    }));
    const registry = createToolRegistry({
      newsAggregator: {
        callNewsAggregator
      }
    });

    const result = await registry.execute(
      "news_aggregator.aggregate_news",
      {
        query: " 贵州茅台 ",
        scope: "stock",
        days: 60,
        limit: 100
      },
      new AbortController().signal
    );

    expect(callNewsAggregator).toHaveBeenCalledWith(
      {
        query: "贵州茅台",
        scope: "stock",
        days: 30,
        limit: 20
      },
      expect.any(AbortSignal)
    );
    expect(result.summary).toContain("贵州茅台");
  });

  it("exposes web search as an Ollama function tool definition", () => {
    const registry = createToolRegistry({
      webSearch: {
        callWebSearch: vi.fn()
      }
    });

    expect(registry.listDefinitions()).toContainEqual({
      type: "function",
      function: {
        name: "web_search.search",
        description: expect.stringContaining("web"),
        parameters: expect.objectContaining({
          type: "object",
          required: ["query", "topic", "limit"]
        })
      }
    });
  });

  it("normalizes and executes web search tool arguments", async () => {
    const callWebSearch = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "「x」检索到 1 条结果。",
        query: "x",
        topic: "general" as const,
        results: [{ title: "T", url: "https://example.com", content: "c" }],
        sourcesUsed: ["Tavily"],
        notes: []
      }
    }));
    const registry = createToolRegistry({
      webSearch: {
        callWebSearch
      }
    });

    const result = await registry.execute(
      "web_search.search",
      {
        query: "  hello ",
        topic: "finance",
        limit: 99
      },
      new AbortController().signal
    );

    expect(callWebSearch).toHaveBeenCalledWith(
      {
        query: "hello",
        topic: "finance",
        limit: 20
      },
      expect.any(AbortSignal)
    );
    expect(result.summary).toContain("检索");
  });
});
