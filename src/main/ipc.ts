import { BrowserWindow, dialog, ipcMain } from "electron";
import type { AppStore } from "./services/appStore";
import type { ChatService } from "./services/chatService";
import type { KnowledgeService } from "./services/knowledgeService";
import type { OllamaClient } from "./services/ollamaClient";
import type { ChatSendRequest, Settings } from "../shared/types";

export interface IpcServices {
  store: AppStore;
  ollama: OllamaClient;
  knowledge: KnowledgeService;
  chat: ChatService;
}

export const registerIpc = ({ store, ollama, knowledge, chat }: IpcServices): void => {
  ipcMain.handle("window.setTitle", (event, title: unknown) => {
    if (typeof title !== "string") {
      return;
    }
    const trimmed = title.trim();
    if (!trimmed || trimmed.length > 128) {
      return;
    }
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.setTitle(trimmed);
  });

  ipcMain.handle("settings.get", async () => store.getSettings());
  ipcMain.handle("settings.update", async (_event, settings: Partial<Settings>) => store.updateSettings(settings));

  ipcMain.handle("ollama.health", async () => ollama.health(await store.getSettings()));

  ipcMain.handle("conversations.list", async () => store.listConversations());
  ipcMain.handle("conversations.get", async (_event, id: string) => store.getConversation(id));
  ipcMain.handle("conversations.delete", async (_event, id: string) => {
    await store.deleteConversation(id);
    return store.listConversations();
  });

  ipcMain.handle("documents.list", async () => store.listDocuments());
  ipcMain.handle("documents.delete", async (_event, id: string) => {
    await store.deleteDocument(id);
    return store.listDocuments();
  });
  ipcMain.handle("documents.import", async (_event, paths?: string[]) => {
    const settings = await store.getSettings();
    let selectedPaths = paths ?? [];

    if (!selectedPaths.length) {
      const result = await dialog.showOpenDialog({
        title: "Import local knowledge",
        properties: ["openFile", "multiSelections"],
        filters: [
          {
            name: "Documents",
            extensions: ["txt", "md", "pdf", "docx", "csv", "json", "xlsx"]
          }
        ]
      });
      selectedPaths = result.canceled ? [] : result.filePaths;
    }

    const documents = [];
    for (const filePath of selectedPaths) {
      documents.push(await knowledge.importDocument(filePath, settings));
    }
    return documents;
  });

  ipcMain.handle("knowledge.search", async (_event, query: string, limit?: number) => {
    const settings = await store.getSettings();
    return knowledge.search(query, settings, {
      memoryEnabled: settings.memoryEnabled,
      knowledgeEnabled: settings.knowledgeEnabled,
      documentLimit: limit ?? 6,
      memoryLimit: limit ?? 4
    });
  });

  ipcMain.handle("chat.stop", async (_event, requestId: string) => {
    chat.stop(requestId);
  });

  ipcMain.handle("chat.send", async (event, request: ChatSendRequest) =>
    chat.send(request, {
      onToken: (payload) => event.sender.send("chat.token", payload),
      onTrace: (payload) => event.sender.send("chat.trace", payload),
      onDone: (payload) => event.sender.send("chat.done", payload),
      onError: (payload) => event.sender.send("chat.error", payload)
    })
  );
};
