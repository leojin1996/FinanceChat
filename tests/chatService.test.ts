import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AppStore } from "@main/services/appStore";
import { ChatService } from "@main/services/chatService";
import type {
  AkshareToolArguments,
  FundamentalAnalyzerToolArguments,
  NewsAggregatorToolArguments,
  RetrievedSource,
  WebSearchToolArguments,
  WeatherToolArguments
} from "@shared/types";

describe("ChatService", () => {
  const createStore = async (): Promise<AppStore> => {
    const root = await mkdtemp(join(tmpdir(), "financechat-chat-"));
    const store = new AppStore(root);
    await store.init();
    return store;
  };

  it("non-weather prompt keeps normal path and indexes memory", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () => '{"tool":"none"}');
    const source: RetrievedSource = {
      id: "doc-1:0",
      sourceType: "document",
      sourceId: "doc-1",
      text: "The launch readiness note says Ollama must be healthy.",
      score: 0.91,
      metadata: { name: "launch.md" }
    };
    const indexMemory = vi.fn(async () => undefined);
    const streamChat = vi.fn(async (input) => {
      input.onToken({ kind: "thinking", token: "Checking local notes" });
      input.onToken({ kind: "content", token: "Ready" });
      input.onToken({ kind: "content", token: "." });
      return {
        content: "Ready.",
        thinking: "Checking local notes"
      };
    });
    const callWeather = vi.fn();

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [source],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );
    const tokens: Array<{ kind: "thinking" | "content"; token: string }> = [];

    const result = await service.send(
      {
        requestId: "req-1",
        content: "Check launch readiness",
        memoryEnabled: true,
        knowledgeEnabled: true
      },
      {
        onToken: (event) => tokens.push({ kind: event.kind, token: event.token })
      }
    );

    const saved = await store.getConversation(result.conversationId);
    expect(tokens).toEqual([
      { kind: "thinking", token: "Checking local notes" },
      { kind: "content", token: "Ready" },
      { kind: "content", token: "." }
    ]);
    expect(result.assistantMessage.content).toBe("Ready.");
    expect(result.assistantMessage.thinking).toBe("Checking local notes");
    expect(result.assistantMessage.sources).toEqual([source]);
    expect(saved?.messages).toHaveLength(2);
    expect(saved?.messages[1]?.thinking).toBe("Checking local notes");
    expect(indexMemory).toHaveBeenCalledWith(
      result.conversationId,
      "Check launch readiness",
      expect.stringContaining("Ready."),
      expect.any(Object)
    );
    expect(decisionChatOnce).toHaveBeenCalledTimes(1);
    expect(callWeather).not.toHaveBeenCalled();
  });

  it("weather prompt triggers tool call, two-stage flow, and skips memory indexing", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () =>
      JSON.stringify({
        tool: "weather",
        arguments: {
          locationQuery: "Shanghai",
          useIpLocation: false,
          days: 3,
          includeLifestyleAdvice: true
        }
      })
    );
    const streamChat = vi.fn(async (input) => {
      input.onToken({ kind: "content", token: "Bring" });
      input.onToken({ kind: "content", token: " an umbrella." });
      return { content: "Bring an umbrella." };
    });
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn(async () => ({
      ok: true as const,
      result: {
        resolvedLocation: {
          city: "Shanghai",
          country: "China",
          latitude: 31.23,
          longitude: 121.47,
          timezone: "Asia/Shanghai",
          source: "user-input" as const
        },
        current: {
          temperatureC: 20,
          weatherCode: 61,
          isDay: true
        },
        forecast: [
          {
            date: "2026-04-14",
            weatherCode: 61,
            tempMinC: 18,
            tempMaxC: 24
          }
        ]
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-2",
      content: "上海今天要带伞吗？",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(result.assistantMessage.content).toBe("Bring an umbrella.");
    expect(decisionChatOnce).toHaveBeenCalledTimes(1);
    expect(callWeather).toHaveBeenCalledWith(
      {
        locationQuery: "Shanghai",
        useIpLocation: false,
        days: 3,
        includeLifestyleAdvice: true
      },
      expect.any(AbortSignal)
    );
    expect(streamChat).toHaveBeenCalledTimes(1);
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("invalid tool decision JSON falls back to normal path safely", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () => "{not-json");
    const streamChat = vi.fn(async () => ({ content: "Fallback normal answer." }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-3",
      content: "hello there",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(result.assistantMessage.content).toBe("Fallback normal answer.");
    expect(callWeather).not.toHaveBeenCalled();
    expect(indexMemory).toHaveBeenCalledTimes(1);
    expect(streamChat).toHaveBeenCalledTimes(1);
  });

  it("weather-like prompt falls back to heuristic weather routing when model returns none", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () => '{"tool":"none"}');
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async (input) => {
      expect(input.messages[0]?.content).toContain("Weather tool data (ground truth; do not invent beyond this):");
      return { content: "北京当前晴朗。" };
    });
    const indexMemory = vi.fn(async () => undefined);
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
        forecast: [
          {
            date: "2026-04-14",
            weatherCode: 3,
            tempMinC: 10.8,
            tempMaxC: 18.8
          }
        ]
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-weather-heuristic-none",
      content: "北京天气怎么样",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(result.assistantMessage.content).toBe("北京当前晴朗。");
    expect(search).toHaveBeenCalledWith(
      "北京天气怎么样",
      expect.any(Object),
      expect.objectContaining({
        memoryEnabled: false,
        knowledgeEnabled: true
      })
    );
    expect(callWeather).toHaveBeenCalledWith(
      {
        locationQuery: "北京",
        useIpLocation: false,
        days: 3,
        includeLifestyleAdvice: true
      },
      expect.any(AbortSignal)
    );
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("weather-like prompt still uses heuristic routing when decision stage throws", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () => {
      throw new Error("routing failed");
    });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "记得带伞。" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn(async () => ({
      ok: true as const,
      result: {
        resolvedLocation: {
          city: "Shanghai",
          country: "China",
          latitude: 31.23,
          longitude: 121.47,
          timezone: "Asia/Shanghai",
          source: "ip-geolocation" as const
        },
        current: {
          temperatureC: 20,
          weatherCode: 61,
          isDay: true
        },
        forecast: [
          {
            date: "2026-04-14",
            weatherCode: 61,
            tempMinC: 18,
            tempMaxC: 24
          }
        ]
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-weather-heuristic-error",
      content: "今天要带伞吗？",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(result.assistantMessage.content).toBe("记得带伞。");
    expect(search).toHaveBeenCalledWith(
      "今天要带伞吗？",
      expect.any(Object),
      expect.objectContaining({
        memoryEnabled: false,
        knowledgeEnabled: true
      })
    );
    expect(callWeather).toHaveBeenCalledWith(
      {
        locationQuery: "",
        useIpLocation: true,
        days: 3,
        includeLifestyleAdvice: true
      },
      expect.any(AbortSignal)
    );
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("runs a native tool loop and returns the post-tool model answer", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              type: "function",
              function: {
                index: 0,
                name: "weather.get_weather",
                arguments: {
                  locationQuery: "Beijing",
                  useIpLocation: false,
                  days: 3,
                  includeLifestyleAdvice: true
                }
              }
            }
          ]
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "北京现在 15.1C，空气质量较差。"
        }
      });
    const decisionChatOnce = vi.fn(async () => '{"tool":"none"}');
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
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

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: decisionChatOnce,
        chatWithTools
      } as never,
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop",
      content: "北京天气怎么样",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callWeather).toHaveBeenCalledTimes(1);
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("北京现在 15.1C，空气质量较差。");
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("runs a native tool loop with akshare and returns the post-tool model answer", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              type: "function",
              function: {
                index: 0,
                name: "akshare.query_market_data",
                arguments: {
                  market: "stock",
                  action: "quote",
                  query: "贵州茅台",
                  startDate: "",
                  endDate: "",
                  period: "daily",
                  adjust: "none",
                  reportType: "balance_sheet",
                  limit: 10
                } satisfies AkshareToolArguments
              }
            }
          ]
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "贵州茅台最新报价已返回。"
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "贵州茅台报价摘要",
        market: "stock" as const,
        action: "quote" as const,
        resolvedQuery: "600519",
        upstream: "ak.stock_zh_a_spot_em",
        columns: ["代码", "名称", "最新价"],
        rows: [{ 代码: "600519", 名称: "贵州茅台", 最新价: 1500.12 }],
        rowCount: 1,
        sampled: false
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-akshare",
      content: "看看贵州茅台最新报价",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callAkshare).toHaveBeenCalledWith(
      {
        market: "stock",
        action: "quote",
        query: "贵州茅台",
        startDate: "",
        endDate: "",
        period: "daily",
        adjust: "none",
        reportType: "balance_sheet",
        limit: 10
      },
      expect.any(AbortSignal)
    );
    expect(callWeather).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("贵州茅台最新报价已返回。");
  });

  it("runs a native tool loop with the fundamental analyzer and returns the post-tool model answer", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              type: "function",
              function: {
                index: 0,
                name: "fundamental_analyzer.analyze_company",
                arguments: {
                  query: "贵州茅台",
                  market: "cn_stock"
                } satisfies FundamentalAnalyzerToolArguments
              }
            }
          ]
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "贵州茅台基本面扎实，但当前估值偏高。"
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn();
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
          financialQuality: { score: 5 as const, reason: "现金流和利润质量好" },
          profitability: { score: 5 as const, reason: "ROE与毛利率领先" },
          growth: { score: 4 as const, reason: "增长趋稳" },
          valuation: { score: 2 as const, reason: "估值高于同行" },
          risk: { score: 4 as const, reason: "红旗较少" },
          overall: { score: 4 as const, reason: "基本面强但估值贵" }
        },
        financialQuality: {},
        profitability: {},
        growth: {},
        valuation: {},
        peerComparison: {},
        riskFlags: [],
        conclusion: {
          oneLineVerdict: "值得跟踪，但需要更好的价格。",
          highlights: [],
          coreRisks: [],
          watchItems: []
        }
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-fundamental",
      content: "帮我做一下贵州茅台的基本面分析",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callFundamentalAnalyzer).toHaveBeenCalledWith(
      {
        query: "贵州茅台",
        market: "cn_stock"
      },
      expect.any(AbortSignal)
    );
    expect(callWeather).not.toHaveBeenCalled();
    expect(callAkshare).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("贵州茅台基本面扎实，但当前估值偏高。");
  });

  it("returns a fallback answer when the post-tool Ollama summary call fails", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              type: "function",
              function: {
                index: 0,
                name: "fundamental_analyzer.analyze_company",
                arguments: {
                  query: "贵州茅台",
                  market: "cn_stock"
                } satisfies FundamentalAnalyzerToolArguments
              }
            }
          ]
        }
      })
      .mockRejectedValueOnce(
        new Error(
          "Ollama chat failed: 500 {\"error\":\"model runner has unexpectedly stopped, this may be due to resource limitations or an internal error\"}"
        )
      );
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn();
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
          financialQuality: { score: 5 as const, reason: "现金流和利润质量好" },
          profitability: { score: 5 as const, reason: "ROE与毛利率领先" },
          growth: { score: 4 as const, reason: "增长趋稳" },
          valuation: { score: 2 as const, reason: "估值高于同行" },
          risk: { score: 4 as const, reason: "红旗较少" },
          overall: { score: 4 as const, reason: "基本面强但估值贵" }
        },
        financialQuality: {},
        profitability: {},
        growth: {},
        valuation: {},
        peerComparison: {},
        riskFlags: [],
        conclusion: {
          oneLineVerdict: "值得跟踪，但需要更好的价格。",
          highlights: [],
          coreRisks: [],
          watchItems: []
        }
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-post-tool-fallback",
      content: "帮我分析一下贵州茅台的基本面",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callFundamentalAnalyzer).toHaveBeenCalledWith(
      {
        query: "贵州茅台",
        market: "cn_stock"
      },
      expect.any(AbortSignal)
    );
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe(
      "工具调用已完成，但模型总结阶段失败。最后工具状态：贵州茅台基本面稳健，但估值偏高。"
    );
    expect(result.assistantMessage.toolTrace?.at(-1)).toMatchObject({
      step: "agent_loop_completed",
      round: 2,
      error:
        "Ollama chat failed: 500 {\"error\":\"model runner has unexpectedly stopped, this may be due to resource limitations or an internal error\"}"
    });
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("short-circuits to a deterministic fallback when a heuristic tool call returns a failure payload", async () => {
    const store = await createStore();
    const chatWithTools = vi.fn().mockResolvedValueOnce({
      message: {
        role: "assistant",
        content: "您好！请问您有什么需要我帮助的吗？"
      }
    });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn();
    const callFundamentalAnalyzer = vi.fn(async () => ({
      ok: false as const,
      error: {
        code: "fundamental_analyzer_upstream_transport_error",
        message: "upstream proxy failure"
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-failure-short-circuit",
      content: "帮我分析一下贵州茅台的基本面",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(1);
    expect(callFundamentalAnalyzer).toHaveBeenCalledWith(
      {
        query: "贵州茅台",
        market: "cn_stock"
      },
      expect.any(AbortSignal)
    );
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe(
      "暂时无法获取贵州茅台的基本面数据：基本面工具当前无法连接上游数据源。请稍后重试。"
    );
    expect(result.assistantMessage.toolTrace?.at(-1)).toMatchObject({
      step: "agent_loop_completed",
      round: 1,
      summary: "Fundamental analyzer failed: fundamental_analyzer_upstream_transport_error",
      error: "fundamental_analyzer_upstream_transport_error: upstream proxy failure"
    });
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("falls back to the tool summary when the post-tool model answer is only a generic follow-up", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              type: "function",
              function: {
                index: 0,
                name: "fundamental_analyzer.analyze_company",
                arguments: {
                  query: "贵州茅台",
                  market: "cn_stock"
                } satisfies FundamentalAnalyzerToolArguments
              }
            }
          ]
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "What would you like to know about this information?"
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn();
    const callFundamentalAnalyzer = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "贵州茅台需要更谨慎评估，相对同行来看估值偏高，安全边际有限。",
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
          valuation: "tushare",
          income: "tushare"
        },
        companyProfile: {},
        scorecard: {
          financialQuality: { score: 5 as const, reason: "现金流和利润质量好" },
          profitability: { score: 5 as const, reason: "ROE与毛利率领先" },
          growth: { score: 4 as const, reason: "增长趋稳" },
          valuation: { score: 2 as const, reason: "估值高于同行" },
          risk: { score: 4 as const, reason: "红旗较少" },
          overall: { score: 4 as const, reason: "基本面强但估值贵" }
        },
        financialQuality: {},
        profitability: {},
        growth: {},
        valuation: {},
        peerComparison: {},
        riskFlags: [],
        conclusion: {
          oneLineVerdict: "值得跟踪，但需要更好的价格。",
          highlights: [],
          coreRisks: [],
          watchItems: []
        }
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-generic-follow-up-fallback",
      content: "帮我分析一下贵州茅台的基本面",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callFundamentalAnalyzer).toHaveBeenCalledWith(
      {
        query: "贵州茅台",
        market: "cn_stock"
      },
      expect.any(AbortSignal)
    );
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe(
      "我已经根据工具结果整理出直接结论：贵州茅台需要更谨慎评估，相对同行来看估值偏高，安全边际有限。"
    );
    expect(result.assistantMessage.toolTrace?.at(-1)).toMatchObject({
      step: "agent_loop_completed",
      round: 2,
      summary: "贵州茅台需要更谨慎评估，相对同行来看估值偏高，安全边际有限。",
      error: "post_tool_generic_follow_up"
    });
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("falls back to heuristic fundamental analyzer routing in the native tool loop when the model skips the tool", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "我需要更多上下文来分析。"
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "贵州茅台基本面分析已经返回。"
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn();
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
          financialQuality: { score: 5 as const, reason: "现金流和利润质量好" },
          profitability: { score: 5 as const, reason: "ROE与毛利率领先" },
          growth: { score: 4 as const, reason: "增长趋稳" },
          valuation: { score: 2 as const, reason: "估值高于同行" },
          risk: { score: 4 as const, reason: "红旗较少" },
          overall: { score: 4 as const, reason: "基本面强但估值贵" }
        },
        financialQuality: {},
        profitability: {},
        growth: {},
        valuation: {},
        peerComparison: {},
        riskFlags: [],
        conclusion: {
          oneLineVerdict: "值得跟踪，但需要更好的价格。",
          highlights: [],
          coreRisks: [],
          watchItems: []
        }
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-fundamental-heuristic",
      content: "帮我分析一下贵州茅台的基本面",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callFundamentalAnalyzer).toHaveBeenCalledWith(
      {
        query: "贵州茅台",
        market: "cn_stock"
      },
      expect.any(AbortSignal)
    );
    expect(callWeather).not.toHaveBeenCalled();
    expect(callAkshare).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("贵州茅台基本面分析已经返回。");
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("falls back to heuristic news aggregation routing in the native tool loop when the model skips the tool", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "我需要更多上下文来分析消息面。"
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "贵州茅台近一周消息面已经返回。"
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn();
    const callFundamentalAnalyzer = vi.fn();
    const callNewsAggregator = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "贵州茅台近 7 天新闻情绪偏中性。",
        query: "贵州茅台",
        scope: "stock" as const,
        days: 7,
        sentimentOverview: {
          positive: 1,
          negative: 1,
          neutral: 2,
          temperature: "中性" as const
        },
        coreEvents: [],
        storylines: ["市场继续关注批价与渠道反馈"],
        watchItems: ["关注后续公告"],
        sourcesUsed: ["Tavily"],
        notes: []
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer },
      { callNewsAggregator }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-news-heuristic",
      content: "帮我看下贵州茅台最近消息面",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callNewsAggregator).toHaveBeenCalledWith(
      {
        query: "贵州茅台",
        scope: "stock",
        days: 7,
        limit: 10
      },
      expect.any(AbortSignal)
    );
    expect(callWeather).not.toHaveBeenCalled();
    expect(callAkshare).not.toHaveBeenCalled();
    expect(callFundamentalAnalyzer).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("贵州茅台近一周消息面已经返回。");
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("falls back to heuristic market-data routing in the native tool loop when the model skips the tool", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "我需要更多上下文来分析行情。"
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "贵州茅台最新行情已经返回。"
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "贵州茅台报价摘要",
        market: "stock" as const,
        action: "quote" as const,
        resolvedQuery: "600519",
        upstream: "ak.stock_zh_a_spot_em",
        columns: ["代码", "名称", "最新价"],
        rows: [{ 代码: "600519", 名称: "贵州茅台", 最新价: 1500.12 }],
        rowCount: 1,
        sampled: false
      }
    }));
    const callFundamentalAnalyzer = vi.fn();
    const callNewsAggregator = vi.fn();

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer },
      { callNewsAggregator }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-akshare-heuristic",
      content: "看看贵州茅台最新行情",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callAkshare).toHaveBeenCalledWith(
      {
        market: "stock",
        action: "quote",
        query: "贵州茅台",
        startDate: "",
        endDate: "",
        period: "daily",
        adjust: "none",
        reportType: "balance_sheet",
        limit: 10
      },
      expect.any(AbortSignal)
    );
    expect(callWeather).not.toHaveBeenCalled();
    expect(callFundamentalAnalyzer).not.toHaveBeenCalled();
    expect(callNewsAggregator).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("贵州茅台最新行情已经返回。");
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("falls back to broad-market AkShare routing in the native tool loop when the model skips the tool", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "我需要更多上下文来分析大盘。"
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "A股大盘资金流已经返回。"
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "A股市场资金流摘要",
        market: "stock" as const,
        action: "market_fund_flow" as const,
        resolvedQuery: "A股市场",
        upstream: "ak.stock_market_fund_flow",
        columns: ["日期", "主力净流入-净额"],
        rows: [{ 日期: "2026-04-17", "主力净流入-净额": 123456789 }],
        rowCount: 1,
        sampled: false
      }
    }));
    const callFundamentalAnalyzer = vi.fn();
    const callNewsAggregator = vi.fn();

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer },
      { callNewsAggregator }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-akshare-market-heuristic",
      content: "A股大盘怎么看",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callAkshare).toHaveBeenCalledWith(
      {
        market: "stock",
        action: "market_fund_flow",
        query: "",
        startDate: "",
        endDate: "",
        period: "daily",
        adjust: "none",
        reportType: "balance_sheet",
        limit: 10
      },
      expect.any(AbortSignal)
    );
    expect(callWeather).not.toHaveBeenCalled();
    expect(callFundamentalAnalyzer).not.toHaveBeenCalled();
    expect(callNewsAggregator).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("A股大盘资金流已经返回。");
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("falls back to board-history AkShare routing in the native tool loop when the model skips the tool", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "我需要更多上下文来分析板块。"
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "小金属行业板块走势已经返回。"
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "小金属行业板块近阶段走势摘要",
        market: "industry_board" as const,
        action: "history" as const,
        resolvedQuery: "小金属",
        upstream: "ak.stock_board_industry_hist_em",
        columns: ["日期", "收盘"],
        rows: [{ 日期: "2026-04-17", 收盘: 1024.5 }],
        rowCount: 1,
        sampled: false,
        timeRange: {
          startDate: "",
          endDate: "",
          period: "daily" as const
        }
      }
    }));
    const callFundamentalAnalyzer = vi.fn();
    const callNewsAggregator = vi.fn();

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer },
      { callNewsAggregator }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-akshare-board-heuristic",
      content: "看看小金属行业板块走势",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callAkshare).toHaveBeenCalledWith(
      {
        market: "industry_board",
        action: "history",
        query: "小金属",
        startDate: "",
        endDate: "",
        period: "daily",
        adjust: "none",
        reportType: "balance_sheet",
        limit: 20
      },
      expect.any(AbortSignal)
    );
    expect(callWeather).not.toHaveBeenCalled();
    expect(callFundamentalAnalyzer).not.toHaveBeenCalled();
    expect(callNewsAggregator).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("小金属行业板块走势已经返回。");
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("runs a native tool loop with the news aggregator and returns the post-tool model answer", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              type: "function",
              function: {
                index: 0,
                name: "news_aggregator.aggregate_news",
                arguments: {
                  query: "贵州茅台",
                  scope: "stock",
                  days: 3,
                  limit: 10
                } satisfies NewsAggregatorToolArguments
              }
            }
          ]
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "贵州茅台近三天消息面偏中性，关注批价变化。"
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn();
    const callFundamentalAnalyzer = vi.fn();
    const callNewsAggregator = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "贵州茅台近 3 天新闻情绪偏中性。",
        query: "贵州茅台",
        scope: "stock" as const,
        days: 3,
        sentimentOverview: {
          positive: 0,
          negative: 0,
          neutral: 1,
          temperature: "中性" as const
        },
        coreEvents: [
          {
            title: "贵州茅台经营保持稳定",
            url: "https://example.com/news",
            source: "example.com",
            content: "公司经营保持稳定。",
            publishedDate: "2026-04-15",
            sentiment: "中性" as const,
            score: 0.88
          }
        ],
        storylines: ["市场关注批价变化"],
        watchItems: ["关注后续渠道价格"],
        sourcesUsed: ["Tavily"],
        notes: ["情绪仅基于标题和摘要关键词。"]
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer },
      { callNewsAggregator }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-news",
      content: "帮我聚合一下贵州茅台最近消息面",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callNewsAggregator).toHaveBeenCalledWith(
      {
        query: "贵州茅台",
        scope: "stock",
        days: 3,
        limit: 10
      },
      expect.any(AbortSignal)
    );
    expect(callWeather).not.toHaveBeenCalled();
    expect(callAkshare).not.toHaveBeenCalled();
    expect(callFundamentalAnalyzer).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("贵州茅台近三天消息面偏中性，关注批价变化。");
  });

  it("runs a native tool loop with web search and returns the post-tool model answer", async () => {
    const store = await createStore();
    const chatWithTools = vi
      .fn()
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "",
          toolCalls: [
            {
              type: "function",
              function: {
                index: 0,
                name: "web_search.search",
                arguments: {
                  query: "Python 3.13 release date",
                  topic: "general",
                  limit: 5
                } satisfies WebSearchToolArguments
              }
            }
          ]
        }
      })
      .mockResolvedValueOnce({
        message: {
          role: "assistant",
          content: "Python 3.13 was released in October 2024 (verify at python.org)."
        }
      });
    const search = vi.fn(async () => []);
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    const callAkshare = vi.fn();
    const callFundamentalAnalyzer = vi.fn();
    const callNewsAggregator = vi.fn();
    const callWebSearch = vi.fn(async () => ({
      ok: true as const,
      result: {
        summary: "检索到若干网页摘要。",
        query: "Python 3.13 release date",
        topic: "general" as const,
        results: [
          {
            title: "What's New",
            url: "https://docs.python.org/3/whatsnew/3.13.html",
            content: "Released October 7, 2024."
          }
        ],
        sourcesUsed: ["Tavily"],
        notes: []
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search,
        indexMemory
      },
      {
        chatOnce: vi.fn(async () => '{"tool":"none"}'),
        chatWithTools
      } as never,
      { callWeather },
      { callAkshare },
      { callFundamentalAnalyzer },
      { callNewsAggregator },
      { callWebSearch }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-web-search",
      content: "When was Python 3.13 released? Search the web.",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(2);
    expect(callWebSearch).toHaveBeenCalledWith(
      {
        query: "Python 3.13 release date",
        topic: "general",
        limit: 5
      },
      expect.any(AbortSignal)
    );
    expect(callNewsAggregator).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("Python 3.13 was released in October 2024 (verify at python.org).");
  });

  it("uses the native tool loop for non-weather prompts and still indexes memory when no tool is needed", async () => {
    const store = await createStore();
    const chatWithTools = vi.fn(async () => ({
      message: {
        role: "assistant" as const,
        content: "Launch looks ready from local notes."
      }
    }));
    const decisionChatOnce = vi.fn(async () => '{"tool":"none"}');
    const streamChat = vi.fn(async () => ({ content: "legacy path" }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      {
        chatOnce: decisionChatOnce,
        chatWithTools
      } as never,
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-native-tool-loop-no-tool",
      content: "Check launch readiness",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(chatWithTools).toHaveBeenCalledTimes(1);
    expect(decisionChatOnce).not.toHaveBeenCalled();
    expect(streamChat).not.toHaveBeenCalled();
    expect(callWeather).not.toHaveBeenCalled();
    expect(result.assistantMessage.content).toBe("Launch looks ready from local notes.");
    expect(indexMemory).toHaveBeenCalledWith(
      result.conversationId,
      "Check launch readiness",
      expect.stringContaining("Launch looks ready from local notes."),
      expect.any(Object)
    );
  });

  it("rethrows abort when cancelled during tool decision stage", async () => {
    const store = await createStore();
    const streamChat = vi.fn(async () => ({ content: "Should never stream." }));
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn();
    let decisionStartedResolve: (() => void) | null = null;
    const decisionStarted = new Promise<void>((resolve) => {
      decisionStartedResolve = resolve;
    });
    const decisionChatOnce = vi.fn(
      (input: { signal?: AbortSignal }) =>
        new Promise<string>((resolve, reject) => {
          decisionStartedResolve?.();
          input.signal?.addEventListener(
            "abort",
            () => {
              const error = new Error("Decision aborted");
              error.name = "AbortError";
              reject(error);
            },
            { once: true }
          );
          setTimeout(() => resolve('{"tool":"none"}'), 200);
        })
    );

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const sendPromise = service.send({
      requestId: "req-abort-decision",
      content: "Need weather now",
      memoryEnabled: true,
      knowledgeEnabled: true
    });
    await decisionStarted;
    service.stop("req-abort-decision");

    await expect(sendPromise).rejects.toMatchObject({ name: "AbortError" });
    expect(streamChat).not.toHaveBeenCalled();
    expect(callWeather).not.toHaveBeenCalled();
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("rethrows abort when cancelled during weather tool call stage", async () => {
    const store = await createStore();
    const streamChat = vi.fn(async () => ({ content: "Should never stream." }));
    const indexMemory = vi.fn(async () => undefined);
    let weatherCallStartedResolve: (() => void) | null = null;
    const weatherCallStarted = new Promise<void>((resolve) => {
      weatherCallStartedResolve = resolve;
    });
    const decisionChatOnce = vi.fn(async () =>
      JSON.stringify({
        tool: "weather",
        arguments: {
          locationQuery: "Shanghai",
          useIpLocation: false,
          days: 2,
          includeLifestyleAdvice: true
        }
      })
    );
    const callWeather = vi.fn(
      (_args: WeatherToolArguments, signal?: AbortSignal): Promise<never> =>
        new Promise((_, reject) => {
          weatherCallStartedResolve?.();
          signal?.addEventListener(
            "abort",
            () => {
              const error = new Error("Weather call aborted");
              error.name = "AbortError";
              reject(error);
            },
            { once: true }
          );
          setTimeout(
            () =>
              reject({
                ok: false,
                error: { code: "unexpected_completion", message: "unexpected completion path" }
              }),
            200
          );
        })
    );

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const sendPromise = service.send({
      requestId: "req-abort-tool",
      content: "Will it rain in Shanghai?",
      memoryEnabled: true,
      knowledgeEnabled: true
    });
    await weatherCallStarted;
    service.stop("req-abort-tool");

    await expect(sendPromise).rejects.toMatchObject({ name: "AbortError" });
    expect(streamChat).not.toHaveBeenCalled();
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("continues final stage when weather tool times out with failure payload", async () => {
    const store = await createStore();
    const decisionChatOnce = vi.fn(async () =>
      JSON.stringify({
        tool: "weather",
        arguments: {
          locationQuery: "Shanghai",
          useIpLocation: false,
          days: 3,
          includeLifestyleAdvice: true
        }
      })
    );
    const streamChat = vi.fn(async (input) => {
      expect(input.messages[0]?.content).toContain("Weather tool status: failed.");
      expect(input.messages[0]?.content).toContain("weather_tool_timeout");
      return { content: "Realtime weather is unavailable right now." };
    });
    const indexMemory = vi.fn(async () => undefined);
    const callWeather = vi.fn(async () => ({
      ok: false as const,
      error: {
        code: "weather_tool_timeout",
        message: "Weather service request timed out."
      }
    }));

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [],
        indexMemory
      },
      { chatOnce: decisionChatOnce },
      { callWeather }
    );

    const result = await service.send({
      requestId: "req-weather-timeout-payload",
      content: "Shanghai weather?",
      memoryEnabled: true,
      knowledgeEnabled: true
    });

    expect(result.assistantMessage.content).toBe("Realtime weather is unavailable right now.");
    expect(streamChat).toHaveBeenCalledTimes(1);
    expect(callWeather).toHaveBeenCalledTimes(1);
    expect(indexMemory).not.toHaveBeenCalled();
  });

  it("creates a conversation, streams tokens, attaches sources, and indexes memory", async () => {
    const root = await mkdtemp(join(tmpdir(), "financechat-chat-"));
    const store = new AppStore(root);
    await store.init();

    const source: RetrievedSource = {
      id: "doc-1:0",
      sourceType: "document",
      sourceId: "doc-1",
      text: "The launch readiness note says Ollama must be healthy.",
      score: 0.91,
      metadata: { name: "launch.md" }
    };
    const indexMemory = vi.fn(async () => undefined);
    const streamChat = vi.fn(async (input) => {
      expect(input.messages[0].content).toContain("launch.md");
      expect(input.options.num_ctx).toBe(2048);
      input.onToken({ kind: "thinking", token: "Checking local notes" });
      input.onToken({ kind: "content", token: "Ready" });
      input.onToken({ kind: "content", token: "." });
      return {
        content: "Ready.",
        thinking: "Checking local notes"
      };
    });

    const service = new ChatService(
      store,
      { streamChat },
      {
        search: async () => [source],
        indexMemory
      },
      { chatOnce: async () => '{"tool":"none"}' }
    );
    const tokens: Array<{ kind: "thinking" | "content"; token: string }> = [];

    const result = await service.send(
      {
        requestId: "req-1",
        content: "Check launch readiness",
        memoryEnabled: true,
        knowledgeEnabled: true
      },
      {
        onToken: (event) => tokens.push({ kind: event.kind, token: event.token })
      }
    );

    const saved = await store.getConversation(result.conversationId);
    expect(tokens).toEqual([
      { kind: "thinking", token: "Checking local notes" },
      { kind: "content", token: "Ready" },
      { kind: "content", token: "." }
    ]);
    expect(result.assistantMessage.content).toBe("Ready.");
    expect(result.assistantMessage.thinking).toBe("Checking local notes");
    expect(result.assistantMessage.sources).toEqual([source]);
    expect(saved?.messages).toHaveLength(2);
    expect(saved?.messages[1]?.thinking).toBe("Checking local notes");
    expect(indexMemory).toHaveBeenCalledWith(
      result.conversationId,
      "Check launch readiness",
      expect.stringContaining("Ready."),
      expect.any(Object)
    );
  });
});
