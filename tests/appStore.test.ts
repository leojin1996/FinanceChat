import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AppStore } from "@main/services/appStore";
import type { Conversation, VectorChunk } from "@shared/types";

describe("AppStore", () => {
  it("persists settings and conversations across store instances", async () => {
    const root = await mkdtemp(join(tmpdir(), "financechat-store-"));
    const first = new AppStore(root);
    await first.init();

    await first.updateSettings({ language: "en-US", temperature: 1.2 });
    const conversation: Conversation = {
      id: "conv-1",
      title: "Launch plan",
      createdAt: "2026-04-14T08:00:00.000Z",
      updatedAt: "2026-04-14T08:00:00.000Z",
      messages: [
        {
          id: "m1",
          role: "user",
          content: "Remember this launch plan",
          createdAt: "2026-04-14T08:00:00.000Z"
        }
      ]
    };
    await first.saveConversation(conversation);

    const second = new AppStore(root);
    await second.init();

    await expect(second.getSettings()).resolves.toMatchObject({ language: "en-US", temperature: 1.2 });
    await expect(second.getConversation("conv-1")).resolves.toMatchObject({ title: "Launch plan" });
  });

  it("removes memory vectors when deleting a conversation", async () => {
    const root = await mkdtemp(join(tmpdir(), "financechat-store-"));
    const store = new AppStore(root);
    await store.init();

    const vector: VectorChunk = {
      id: "memory-1",
      sourceType: "memory",
      sourceId: "conv-1",
      text: "remembered message",
      embedding: [1, 0],
      metadata: { title: "Launch plan" }
    };

    await store.saveConversation({
      id: "conv-1",
      title: "Launch plan",
      createdAt: "2026-04-14T08:00:00.000Z",
      updatedAt: "2026-04-14T08:00:00.000Z",
      messages: []
    });
    await store.appendVectorChunks("memory", [vector]);
    await store.deleteConversation("conv-1");

    await expect(store.getConversation("conv-1")).resolves.toBeNull();
    await expect(store.getVectorChunks("memory")).resolves.toEqual([]);
  });
});
