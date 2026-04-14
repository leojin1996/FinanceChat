import { describe, expect, it } from "vitest";
import { parseToolDecisionJson } from "@main/services/toolDecision";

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
