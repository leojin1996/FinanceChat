import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, shell } from "electron";
import { is } from "@electron-toolkit/utils";
import { AppStore } from "./services/appStore";
import { AkshareToolsClient } from "./services/akshareToolsClient";
import { ChatService } from "./services/chatService";
import { FundamentalAnalyzerToolsClient } from "./services/fundamentalAnalyzerToolsClient";
import { KnowledgeService } from "./services/knowledgeService";
import { NewsAggregatorToolsClient } from "./services/newsAggregatorToolsClient";
import { OllamaClient } from "./services/ollamaClient";
import { WeatherToolsClient } from "./services/weatherToolsClient";
import { WebSearchToolsClient } from "./services/webSearchToolsClient";
import { createToolsRuntimeService } from "./services/toolsRuntimeService";
import { translate } from "../shared/i18n";
import { registerIpc } from "./ipc";

let mainWindow: BrowserWindow | null = null;
const currentDir = dirname(fileURLToPath(import.meta.url));
const toolsRuntime = createToolsRuntimeService(app);

const createWindow = async (windowTitle: string): Promise<void> => {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 980,
    minHeight: 720,
    title: windowTitle,
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: "#f9f9fe",
    webPreferences: {
      preload: join(currentDir, "../preload/index.mjs"),
      sandbox: false,
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler((details: Electron.HandlerDetails) => {
    void shell.openExternal(details.url);
    return { action: "deny" };
  });

  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    await mainWindow.loadFile(join(currentDir, "../renderer/index.html"));
  }
};

app.whenReady().then(async () => {
  const dataRoot = process.env.FINANCECHAT_USER_DATA_DIR ?? join(app.getPath("userData"), "FinanceChat");
  const store = new AppStore(dataRoot);
  await store.init();

  const ollama = new OllamaClient();
  await toolsRuntime.start();
  const weatherTools = toolsRuntime.baseUrl
    ? new WeatherToolsClient({ baseUrl: toolsRuntime.baseUrl })
    : undefined;
  const akshareTools = toolsRuntime.baseUrl
    ? new AkshareToolsClient({ baseUrl: toolsRuntime.baseUrl })
    : undefined;
  const fundamentalAnalyzerTools = toolsRuntime.baseUrl
    ? new FundamentalAnalyzerToolsClient({ baseUrl: toolsRuntime.baseUrl })
    : undefined;
  const newsAggregatorTools = toolsRuntime.baseUrl
    ? new NewsAggregatorToolsClient({ baseUrl: toolsRuntime.baseUrl })
    : undefined;
  const webSearchTools = toolsRuntime.baseUrl
    ? new WebSearchToolsClient({ baseUrl: toolsRuntime.baseUrl })
    : undefined;
  const knowledge = new KnowledgeService(store, ollama);
  const chat = new ChatService(
    store,
    ollama,
    knowledge,
    ollama,
    weatherTools,
    akshareTools,
    fundamentalAnalyzerTools,
    newsAggregatorTools,
    webSearchTools
  );
  registerIpc({ store, ollama, knowledge, chat });

  const initialSettings = await store.getSettings();
  await createWindow(translate(initialSettings.language, "app.name"));

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void store.getSettings().then((s) => createWindow(translate(s.language, "app.name")));
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("will-quit", () => {
  toolsRuntime.stop();
});
