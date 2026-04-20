import type { Language } from "./types";

export type I18nKey =
  | "app.name"
  | "nav.onboarding"
  | "nav.chat"
  | "nav.history"
  | "nav.settings"
  | "status.localReady"
  | "status.localOffline"
  | "status.pillWarn"
  | "app.tagline"
  | "sidebar.privacyNote"
  | "chat.toolTrace"
  | "chat.retrySoon"
  | "chat.composerHint"
  | "onboarding.title"
  | "onboarding.subtitle"
  | "onboarding.start"
  | "chat.placeholder"
  | "chat.emptyTitle"
  | "chat.emptySubtitle"
  | "chat.guidedGreeting"
  | "chat.guidedCapabilities"
  | "chat.guidedHandoff"
  | "chat.exampleGroup.market"
  | "chat.exampleGroup.fundamentals"
  | "chat.exampleGroup.news"
  | "chat.exampleGroup.strategy"
  | "chat.new"
  | "chat.memory"
  | "chat.knowledge"
  | "chat.stop"
  | "chat.copy"
  | "chat.retry"
  | "chat.assistantLabel"
  | "history.title"
  | "history.search"
  | "history.empty"
  | "settings.title"
  | "settings.model"
  | "settings.embedding"
  | "settings.language"
  | "settings.systemPrompt"
  | "settings.documents"
  | "settings.import"
  | "settings.temperature"
  | "settings.topP"
  | "settings.topK"
  | "settings.contextWindow"
  | "settings.save"
  | "settings.saved"
  | "settings.ollamaHelp"
  | "sources.title"
  | "errors.ollama"
  | "test.englishOnly";

const dictionaries: Record<Language, Partial<Record<I18nKey, string>>> = {
  "zh-CN": {
    "app.name": "理财智能助手",
    "nav.onboarding": "欢迎",
    "nav.chat": "聊天",
    "nav.history": "历史",
    "nav.settings": "设置",
    "status.localReady": "本地引擎就绪",
    "status.localOffline": "本地引擎未连接",
    "status.pillWarn": "请检查 Ollama 连接",
    "app.tagline": "本地 AI",
    "sidebar.privacyNote": "仅连接本机 Ollama",
    "chat.toolTrace": "工具调用",
    "chat.retrySoon": "将随会话重新生成接口开放后启用",
    "chat.composerHint": "Enter 发送 · Shift+Enter 换行",
    "onboarding.title": "把私密智能留在你的 Mac 上",
    "onboarding.subtitle": "连接本机 Ollama，使用 gemma4:e2b 对话，并用 bge-m3 建立长期记忆和本地知识库。",
    "onboarding.start": "开始使用",
    "chat.placeholder": "输入问题，或让知识库参与回答...",
    "chat.emptyTitle": "理财智能助手",
    "chat.emptySubtitle": "私密智能，运行在你的本机硅片上。",
    "chat.guidedGreeting": "我是您的智能理财助手，专注 A 股市场。",
    "chat.guidedCapabilities": "我可以帮你查看个股信息、分析基本面和财报、梳理行情与消息面，并根据你的目标整理投资思路。",
    "chat.guidedHandoff": "你可以直接输入问题，也可以先点下面的示例。",
    "chat.exampleGroup.market": "行情观察",
    "chat.exampleGroup.fundamentals": "基本面 / 财报",
    "chat.exampleGroup.news": "消息面 / 资金面",
    "chat.exampleGroup.strategy": "策略 / 组合",
    "chat.new": "新对话",
    "chat.memory": "长期记忆",
    "chat.knowledge": "知识库",
    "chat.stop": "停止",
    "chat.copy": "复制",
    "chat.retry": "重新生成",
    "chat.assistantLabel": "理财智能助手",
    "history.title": "历史对话",
    "history.search": "搜索会话或消息",
    "history.empty": "还没有历史。发起一段对话后会出现在这里。",
    "settings.title": "系统设置",
    "settings.model": "聊天模型",
    "settings.embedding": "Embedding 模型",
    "settings.language": "语言",
    "settings.systemPrompt": "系统提示词",
    "settings.documents": "本地知识库",
    "settings.import": "导入文件",
    "settings.temperature": "创造性",
    "settings.topP": "Top P",
    "settings.topK": "Top K",
    "settings.contextWindow": "上下文窗口",
    "settings.save": "保存设置",
    "settings.saved": "已保存",
    "settings.ollamaHelp": "请先启动 Ollama，并确认已安装 gemma4:e2b 与 bge-m3:latest。",
    "sources.title": "引用来源",
    "errors.ollama": "无法连接本机 Ollama。"
  },
  "en-US": {
    "app.name": "FinanceChat",
    "nav.onboarding": "Welcome",
    "nav.chat": "Chat",
    "nav.history": "History",
    "nav.settings": "Settings",
    "status.localReady": "Local engine ready",
    "status.localOffline": "Local engine offline",
    "status.pillWarn": "Check Ollama connection",
    "app.tagline": "Local AI",
    "sidebar.privacyNote": "Ollama on localhost only",
    "chat.toolTrace": "Tool trace",
    "chat.retrySoon": "Available when regenerate is supported",
    "chat.composerHint": "Enter to send · Shift+Enter for newline",
    "onboarding.title": "Keep private intelligence on your Mac",
    "onboarding.subtitle": "Connect local Ollama, chat with gemma4:e2b, and build memory plus a local knowledge base with bge-m3.",
    "onboarding.start": "Start",
    "chat.placeholder": "Ask anything, or let the knowledge base join...",
    "chat.emptyTitle": "FinanceChat",
    "chat.emptySubtitle": "Private intelligence, running natively on your silicon.",
    "chat.guidedGreeting": "Hello, I'm the FinanceHub investment assistant, focused on the A-share market.",
    "chat.guidedCapabilities": "I can help you review stocks, analyze fundamentals and financials, track market and news signals, and organize investment ideas around your goals.",
    "chat.guidedHandoff": "You can type your own question, or start with one of these examples.",
    "chat.exampleGroup.market": "Market Pulse",
    "chat.exampleGroup.fundamentals": "Fundamentals / Earnings",
    "chat.exampleGroup.news": "News / Fund Flows",
    "chat.exampleGroup.strategy": "Strategy / Portfolio",
    "chat.new": "New chat",
    "chat.memory": "Memory",
    "chat.knowledge": "Knowledge",
    "chat.stop": "Stop",
    "chat.copy": "Copy",
    "chat.retry": "Regenerate",
    "chat.assistantLabel": "FinanceChat",
    "history.title": "Conversation History",
    "history.search": "Search conversations or messages",
    "history.empty": "No history yet. Start a chat and it will appear here.",
    "settings.title": "System Settings",
    "settings.model": "Chat model",
    "settings.embedding": "Embedding model",
    "settings.language": "Language",
    "settings.systemPrompt": "System prompt",
    "settings.documents": "Local knowledge base",
    "settings.import": "Import files",
    "settings.temperature": "Temperature",
    "settings.topP": "Top P",
    "settings.topK": "Top K",
    "settings.contextWindow": "Context window",
    "settings.save": "Save settings",
    "settings.saved": "Saved",
    "settings.ollamaHelp": "Start Ollama and confirm gemma4:e2b plus bge-m3:latest are installed.",
    "sources.title": "Sources",
    "errors.ollama": "Cannot connect to local Ollama.",
    "test.englishOnly": "English only"
  }
};

export const translate = (language: Language, key: string): string => {
  const typedKey = key as I18nKey;
  return dictionaries[language][typedKey] ?? dictionaries["en-US"][typedKey] ?? key;
};

export const createTranslator = (language: Language) => (key: string) => translate(language, key);
