import { describe, expect, it } from "vitest";
import { translate } from "@shared/i18n";

describe("i18n", () => {
  it("returns Chinese copy by default", () => {
    expect(translate("zh-CN", "nav.chat")).toBe("聊天");
  });

  it("includes translations for homepage example group labels", () => {
    expect(translate("zh-CN", "chat.exampleGroup.market")).toBe("行情观察");
    expect(translate("en-US", "chat.exampleGroup.strategy")).toBe("Strategy / Portfolio");
  });

  it("falls back to English and then the key when a translation is missing", () => {
    expect(translate("zh-CN", "test.englishOnly")).toBe("English only");
    expect(translate("en-US", "missing.key")).toBe("missing.key");
  });
});
