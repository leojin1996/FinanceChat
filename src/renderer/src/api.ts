import { DEFAULT_SETTINGS } from "../../shared/settings";
import type { FinanceChatApi } from "../../preload";

const noopUnsubscribe = (): (() => void) => () => undefined;

export const api: FinanceChatApi =
  window.financeChat ??
  ({
    window: {
      setTitle: async () => undefined
    },
    settings: {
      get: async () => DEFAULT_SETTINGS,
      update: async (settings) => ({ ...DEFAULT_SETTINGS, ...settings })
    },
    ollama: {
      health: async () => ({
        running: false,
        chatModelAvailable: false,
        embeddingModelAvailable: false,
        models: [],
        error: "Electron preload bridge is unavailable."
      })
    },
    conversations: {
      list: async () => [],
      get: async () => null,
      delete: async () => []
    },
    documents: {
      list: async () => [],
      import: async () => [],
      delete: async () => []
    },
    knowledge: {
      search: async () => []
    },
    chat: {
      send: async () => {
        throw new Error("Electron preload bridge is unavailable.");
      },
      stop: async () => undefined,
      onToken: noopUnsubscribe,
      onTrace: noopUnsubscribe,
      onDone: noopUnsubscribe,
      onError: noopUnsubscribe
    }
  } satisfies FinanceChatApi);
