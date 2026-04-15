import { describe, expect, it } from "vitest";
import { inferWeatherToolDecision, parseToolDecisionJson } from "@main/services/toolDecision";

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
