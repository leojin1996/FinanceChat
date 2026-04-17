import { contextBridge, ipcRenderer } from "electron";
import type {
  ChatDoneEvent,
  ChatErrorEvent,
  ChatSendRequest,
  ChatSendResult,
  ChatTraceEvent,
  ChatTokenEvent,
  Conversation,
  DocumentRecord,
  OllamaHealth,
  RetrievedSource,
  Settings
} from "../shared/types";

const on = <T>(channel: string, callback: (event: T) => void): (() => void) => {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.off(channel, listener);
};

const api = {
  window: {
    setTitle: (title: string): Promise<void> => ipcRenderer.invoke("window.setTitle", title)
  },
  settings: {
    get: (): Promise<Settings> => ipcRenderer.invoke("settings.get"),
    update: (settings: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke("settings.update", settings)
  },
  ollama: {
    health: (): Promise<OllamaHealth> => ipcRenderer.invoke("ollama.health")
  },
  conversations: {
    list: (): Promise<Conversation[]> => ipcRenderer.invoke("conversations.list"),
    get: (id: string): Promise<Conversation | null> => ipcRenderer.invoke("conversations.get", id),
    delete: (id: string): Promise<Conversation[]> => ipcRenderer.invoke("conversations.delete", id)
  },
  documents: {
    list: (): Promise<DocumentRecord[]> => ipcRenderer.invoke("documents.list"),
    import: (paths?: string[]): Promise<DocumentRecord[]> => ipcRenderer.invoke("documents.import", paths),
    delete: (id: string): Promise<DocumentRecord[]> => ipcRenderer.invoke("documents.delete", id)
  },
  knowledge: {
    search: (query: string, limit?: number): Promise<RetrievedSource[]> => ipcRenderer.invoke("knowledge.search", query, limit)
  },
  chat: {
    send: (request: ChatSendRequest): Promise<ChatSendResult> => ipcRenderer.invoke("chat.send", request),
    stop: (requestId: string): Promise<void> => ipcRenderer.invoke("chat.stop", requestId),
    onToken: (callback: (event: ChatTokenEvent) => void) => on("chat.token", callback),
    onTrace: (callback: (event: ChatTraceEvent) => void) => on("chat.trace", callback),
    onDone: (callback: (event: ChatDoneEvent) => void) => on("chat.done", callback),
    onError: (callback: (event: ChatErrorEvent) => void) => on("chat.error", callback)
  }
};

contextBridge.exposeInMainWorld("financeChat", api);

export type FinanceChatApi = typeof api;
