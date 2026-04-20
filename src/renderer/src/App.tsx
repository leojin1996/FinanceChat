import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  CheckCircle2,
  Copy,
  Database,
  FilePlus2,
  Globe2,
  History,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings as SettingsIcon,
  ShieldCheck,
  Square,
  Trash2
} from "lucide-react";
import { api } from "./api";
import { renderAssistantMarkdown } from "./renderAssistantMarkdown";
import { createTranslator, translate } from "../../shared/i18n";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../shared/settings";
import type {
  Conversation,
  DocumentRecord,
  Language,
  Message,
  OllamaHealth,
  Settings,
  ToolTraceEntry
} from "../../shared/types";
import "./styles.css";

type View = "onboarding" | "chat" | "history" | "settings";
type StarterPromptGroupLabelKey =
  | "chat.exampleGroup.market"
  | "chat.exampleGroup.fundamentals"
  | "chat.exampleGroup.news"
  | "chat.exampleGroup.strategy";

type StarterPromptGroup = {
  labelKey: StarterPromptGroupLabelKey;
  prompts: string[];
};

const emptyHealth: OllamaHealth = {
  running: false,
  chatModelAvailable: false,
  embeddingModelAvailable: false,
  models: []
};

const nowIso = () => new Date().toISOString();

const formatTime = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));

const sourceName = (source: Message["sources"] extends (infer T)[] | undefined ? T : never) =>
  String(source.metadata.name ?? source.metadata.title ?? source.sourceId);

const createLocalMessage = (role: "user" | "assistant", content: string): Message => ({
  id: crypto.randomUUID(),
  role,
  content,
  createdAt: nowIso()
});

const starterPromptGroupsByLanguage: Record<Language, StarterPromptGroup[]> = {
  "zh-CN": [
    {
      labelKey: "chat.exampleGroup.market",
      prompts: ["今天大盘怎么看？", "看看沪深300最近走势", "贵州茅台资金流怎么样"]
    },
    {
      labelKey: "chat.exampleGroup.fundamentals",
      prompts: ["帮我分析一下贵州茅台的基本面", "看下宁德时代最新财报重点", "招商银行估值贵不贵"]
    },
    {
      labelKey: "chat.exampleGroup.news",
      prompts: ["看看宁德时代最近三天的消息面", "最近有哪些白酒板块催化", "北向资金最近在买什么"]
    },
    {
      labelKey: "chat.exampleGroup.strategy",
      prompts: ["给我一份稳健型投资建议", "如果我偏长期持有，怎么配 A 股"]
    }
  ],
  "en-US": [
    {
      labelKey: "chat.exampleGroup.market",
      prompts: ["What is the market doing today?", "Show me the recent CSI 300 trend", "How is Kweichow Moutai fund flow looking?"]
    },
    {
      labelKey: "chat.exampleGroup.fundamentals",
      prompts: [
        "Analyze Kweichow Moutai's fundamentals",
        "Highlight the latest CATL earnings takeaways",
        "Is China Merchants Bank expensive right now?"
      ]
    },
    {
      labelKey: "chat.exampleGroup.news",
      prompts: [
        "Summarize CATL news from the last 3 days",
        "What are the latest catalysts for baijiu stocks?",
        "What has northbound capital been buying recently?"
      ]
    },
    {
      labelKey: "chat.exampleGroup.strategy",
      prompts: ["Give me a conservative investment suggestion", "How would you build a long-term A-share allocation?"]
    }
  ]
};

const getStarterPromptGroups = (language: Language) =>
  starterPromptGroupsByLanguage[language] ?? starterPromptGroupsByLanguage["en-US"];

function StatusPill({ health, settings, t }: { health: OllamaHealth; settings: Settings; t: (key: string) => string }) {
  const ready = health.running && health.chatModelAvailable && health.embeddingModelAvailable;
  return (
    <div className={`status-pill ${ready ? "status-pill-ready" : "status-pill-warn"}`}>
      <span className="status-dot" />
      <span>{ready ? t("status.localReady") : t("status.pillWarn")}</span>
      <strong>{settings.chatModel}</strong>
    </div>
  );
}

function Sidebar({
  view,
  setView,
  t,
  onNewChat
}: {
  view: View;
  setView: (view: View) => void;
  t: (key: string) => string;
  onNewChat: () => void;
}) {
  const items = [
    { key: "chat" as const, icon: MessageSquare, label: t("nav.chat") },
    { key: "history" as const, icon: History, label: t("nav.history") },
    { key: "settings" as const, icon: SettingsIcon, label: t("nav.settings") }
  ];

  return (
    <aside className="sidebar">
      <div className="brand-lockup">
        <div className="brand-mark" aria-hidden>
          <MessageSquare size={22} strokeWidth={2.25} />
        </div>
        <div>
          <h1>{t("app.name")}</h1>
          <p>{t("app.tagline")}</p>
        </div>
      </div>
      <button className="primary-button new-chat-button" onClick={onNewChat}>
        <Plus size={16} />
        {t("chat.new")}
      </button>
      <nav className="nav-list">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              className={`nav-item ${view === item.key ? "active" : ""}`}
              onClick={() => setView(item.key)}
            >
              <Icon size={18} />
              {item.label}
            </button>
          );
        })}
      </nav>
      <div className="privacy-note">
        <ShieldCheck size={18} />
        <span>{t("sidebar.privacyNote")}</span>
      </div>
    </aside>
  );
}

function OnboardingPage({
  t,
  settings,
  health,
  onStart
}: {
  t: (key: string) => string;
  settings: Settings;
  health: OllamaHealth;
  onStart: () => void;
}) {
  return (
    <main className="onboarding-shell">
      <section className="onboarding-copy">
        <StatusPill health={health} settings={settings} t={t} />
        <h2>{t("onboarding.title")}</h2>
        <p>{t("onboarding.subtitle")}</p>
        <div className="onboarding-actions">
          <button className="primary-button" onClick={onStart}>
            {t("onboarding.start")}
          </button>
          <span>{health.running ? t("status.localReady") : t("settings.ollamaHelp")}</span>
        </div>
      </section>
      <section className="onboarding-visual" aria-label="Local desk">
        <img
          src="https://images.unsplash.com/photo-1518005020951-eccb494ad742?auto=format&fit=crop&w=900&q=80"
          alt="Minimal illuminated desk with a computer"
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
        <div className="visual-fallback">
          <Database size={42} />
          <strong>Local memory</strong>
          <span>bge-m3 vector index</span>
        </div>
      </section>
    </main>
  );
}

function Sources({ message, t }: { message: Message; t: (key: string) => string }) {
  if (!message.sources?.length) {
    return null;
  }

  return (
    <div className="sources">
      <span>{t("sources.title")}</span>
      {message.sources.slice(0, 4).map((source) => (
        <button key={source.id} title={source.text}>
          {source.sourceType === "document" ? <BookOpen size={13} /> : <Database size={13} />}
          {sourceName(source)}
          <em>{source.score.toFixed(2)}</em>
        </button>
      ))}
    </div>
  );
}

function ToolTrace({ entries, t }: { entries: ToolTraceEntry[]; t: (key: string) => string }) {
  if (!entries.length) {
    return null;
  }

  return (
    <div className="tool-trace">
      <div className="tool-trace-header">{t("chat.toolTrace")}</div>
      {entries.map((entry) => (
        <div key={entry.id} className={`tool-trace-entry tool-trace-${entry.step}`}>
          <div className="tool-trace-meta">
            <strong>{entry.toolName ?? entry.step}</strong>
            <span>Round {entry.round}</span>
          </div>
          {entry.summary ? <p>{entry.summary}</p> : null}
          {entry.argumentsJson ? <pre>{entry.argumentsJson}</pre> : null}
          {entry.resultJson ? <pre>{entry.resultJson}</pre> : null}
          {entry.error ? <p className="tool-trace-error">{entry.error}</p> : null}
        </div>
      ))}
    </div>
  );
}

export function MessageBlock({
  message,
  t,
  showTypingIndicator
}: {
  message: Message;
  t: (key: string) => string;
  showTypingIndicator?: boolean;
}) {
  if (message.role === "user") {
    return (
      <article className="message-row user-row">
        <div className="user-message">
          <p>{message.content}</p>
          <time>{formatTime(message.createdAt)}</time>
        </div>
      </article>
    );
  }

  return (
      <article className="message-row assistant-row">
        <div className="assistant-label">
          <span className="assistant-name">{t("chat.assistantLabel")}</span>
          <time>{formatTime(message.createdAt)}</time>
        </div>
      <div className="assistant-message">
        {message.thinking ? (
          <div className="assistant-thinking">
            <p>{message.thinking}</p>
          </div>
        ) : null}
        {message.content ? (
          <div className="assistant-markdown">{renderAssistantMarkdown(message.content)}</div>
        ) : !message.thinking ? (
          message.toolTrace?.length ? null : showTypingIndicator ? (
            <div className="typing-indicator" role="status" aria-live="polite" aria-busy="true">
              <span className="typing-dot" />
              <span className="typing-dot" />
              <span className="typing-dot" />
            </div>
          ) : (
            <p className="assistant-placeholder">…</p>
          )
        ) : null}
        <ToolTrace entries={message.toolTrace ?? []} t={t} />
        <Sources message={message} t={t} />
        <div className="message-actions">
          <button type="button" onClick={() => navigator.clipboard.writeText(message.content)}>
            <Copy size={14} />
            {t("chat.copy")}
          </button>
          <button type="button" disabled title={t("chat.retrySoon")}>
            <RotateCcw size={14} />
            {t("chat.retry")}
          </button>
        </div>
      </div>
    </article>
  );
}

function GuidedEmptyChat({
  t,
  language,
  onSelectPrompt,
  isSending
}: {
  t: (key: string) => string;
  language: Language;
  onSelectPrompt: (prompt: string) => void;
  isSending: boolean;
}) {
  const starterPromptGroups = getStarterPromptGroups(language);

  return (
    <div className="guided-empty-chat">
      <article className="message-row assistant-row">
        <div className="assistant-label">
          <span className="assistant-name">{t("chat.assistantLabel")}</span>
        </div>
        <div className="assistant-message guided-empty-card">
          <p className="guided-empty-greeting">{t("chat.guidedGreeting")}</p>
          <p>{t("chat.guidedCapabilities")}</p>
          <p className="guided-empty-handoff">{t("chat.guidedHandoff")}</p>
          <div className="guided-starter-groups">
            {starterPromptGroups.map((group) => (
              <section key={group.labelKey} className="guided-starter-group">
                <h3 className="guided-starter-group-title">{t(group.labelKey)}</h3>
                <div className="guided-starter-prompts">
                  {group.prompts.map((prompt) => (
                    <button
                      key={`${group.labelKey}-${prompt}`}
                      type="button"
                      disabled={isSending}
                      onClick={() => onSelectPrompt(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      </article>
    </div>
  );
}

function ChatPage({
  t,
  settings,
  health,
  currentConversation,
  messages,
  onSend,
  onStop,
  onImport,
  isSending
}: {
  t: (key: string) => string;
  settings: Settings;
  health: OllamaHealth;
  currentConversation: Conversation | null;
  messages: Message[];
  onSend: (content: string) => void;
  onStop: () => void;
  onImport: () => void;
  isSending: boolean;
}) {
  const [input, setInput] = useState("");
  const streamRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === "assistant") {
        return messages[i].id;
      }
    }
    return undefined;
  }, [messages]);

  const adjustTextareaHeight = () => {
    const el = textareaRef.current;
    if (!el) {
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  useEffect(() => {
    adjustTextareaHeight();
  }, [input]);

  useEffect(() => {
    const el = streamRef.current;
    if (!el) {
      return;
    }
    const top = el.scrollHeight;
    if (typeof el.scrollTo === "function") {
      el.scrollTo({ top, behavior: "smooth" });
    } else {
      el.scrollTop = top;
    }
  }, [messages]);

  const sendCurrent = () => {
    if (!input.trim() || isSending) {
      return;
    }
    onSend(input.trim());
    setInput("");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    sendCurrent();
  };

  return (
    <main className="page chat-page">
      <header className="page-header chat-page-header">
        <div>
          <StatusPill health={health} settings={settings} t={t} />
          <h2>{currentConversation?.title ?? t("chat.emptyTitle")}</h2>
          <p className="chat-subtitle">
            {currentConversation ? formatTime(currentConversation.updatedAt) : t("chat.emptySubtitle")}
          </p>
        </div>
        <button type="button" className="secondary-button chat-import-btn" onClick={onImport}>
          <FilePlus2 size={16} />
          {t("settings.import")}
        </button>
      </header>

      <div className="chat-column">
        <section ref={streamRef} className="chat-stream">
          {messages.length === 0 ? (
            <GuidedEmptyChat
              t={t}
              language={settings.language}
              onSelectPrompt={onSend}
              isSending={isSending}
            />
          ) : (
            messages.map((message) => (
              <MessageBlock
                key={message.id}
                message={message}
                t={t}
                showTypingIndicator={
                  isSending &&
                  message.role === "assistant" &&
                  message.id === lastAssistantId &&
                  !message.content &&
                  !message.thinking &&
                  !(message.toolTrace?.length)
                }
              />
            ))
          )}
        </section>

        <form className="composer" onSubmit={submit}>
        <div className="composer-toggles">
          <span className={settings.memoryEnabled ? "toggle-on" : ""}>{t("chat.memory")}</span>
          <span className={settings.knowledgeEnabled ? "toggle-on" : ""}>{t("chat.knowledge")}</span>
          <span className="composer-hint">{t("chat.composerHint")}</span>
        </div>
        <div className="composer-row">
          <button type="button" className="icon-button" onClick={onImport} aria-label={t("settings.import")}>
            <FilePlus2 size={18} />
          </button>
          <textarea
            ref={textareaRef}
            value={input}
            rows={1}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                sendCurrent();
              }
            }}
            placeholder={t("chat.placeholder")}
            aria-label={t("chat.placeholder")}
          />
          {isSending ? (
            <button type="button" className="send-button stop" onClick={onStop} aria-label={t("chat.stop")}>
              <Square size={18} />
            </button>
          ) : (
            <button type="submit" className="send-button" aria-label="Send">
              <Send size={18} />
            </button>
          )}
        </div>
      </form>
      </div>
    </main>
  );
}

function HistoryPage({
  t,
  conversations,
  onOpen,
  onDelete
}: {
  t: (key: string) => string;
  conversations: Conversation[];
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) {
      return conversations;
    }
    return conversations.filter((conversation) =>
      [conversation.title, ...conversation.messages.map((message) => message.content)]
        .join(" ")
        .toLowerCase()
        .includes(clean)
    );
  }, [conversations, query]);

  return (
    <main className="page">
      <header className="page-header">
        <div>
          <p className="eyebrow">LOCAL ARCHIVE</p>
          <h2>{t("history.title")}</h2>
        </div>
      </header>
      <label className="search-box">
        <Search size={18} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("history.search")} />
      </label>
      <section className="history-list">
        {filtered.length === 0 ? (
          <p className="empty-copy">{t("history.empty")}</p>
        ) : (
          filtered.map((conversation) => (
            <article className="history-item" key={conversation.id}>
              <button onClick={() => onOpen(conversation.id)}>
                <strong>{conversation.title}</strong>
                <span>{conversation.messages.at(-1)?.content.slice(0, 120) ?? ""}</span>
                <time>{formatTime(conversation.updatedAt)}</time>
              </button>
              <button className="danger-button" onClick={() => onDelete(conversation.id)} aria-label="Delete">
                <Trash2 size={16} />
              </button>
            </article>
          ))
        )}
      </section>
    </main>
  );
}

function SettingsPage({
  t,
  settings,
  health,
  documents,
  onSave,
  onImport,
  onDeleteDocument
}: {
  t: (key: string) => string;
  settings: Settings;
  health: OllamaHealth;
  documents: DocumentRecord[];
  onSave: (settings: Partial<Settings>) => void;
  onImport: () => void;
  onDeleteDocument: (id: string) => void;
}) {
  const [draft, setDraft] = useState(settings);
  const [saved, setSaved] = useState(false);

  useEffect(() => setDraft(settings), [settings]);

  const save = () => {
    onSave(draft);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1200);
  };

  return (
    <main className="page settings-page">
      <header className="page-header">
        <div>
          <p className="eyebrow">SYSTEM CORE</p>
          <h2>{t("settings.title")}</h2>
          <p>{health.running ? health.models.join(" / ") : t("settings.ollamaHelp")}</p>
        </div>
        <StatusPill health={health} settings={settings} t={t} />
      </header>

      <section className="settings-grid">
        <div className="settings-section">
          <h3>{t("settings.model")}</h3>
          <label>
            {t("settings.model")}
            <input value={draft.chatModel} onChange={(event) => setDraft({ ...draft, chatModel: event.target.value })} />
          </label>
          <label>
            {t("settings.embedding")}
            <input
              value={draft.embeddingModel}
              onChange={(event) => setDraft({ ...draft, embeddingModel: event.target.value })}
            />
          </label>
          <label>
            {t("settings.language")}
            <select
              value={draft.language}
              onChange={(event) => setDraft({ ...draft, language: event.target.value as Settings["language"] })}
            >
              <option value="zh-CN">中文</option>
              <option value="en-US">English</option>
            </select>
          </label>
          <label>
            {t("settings.systemPrompt")}
            <textarea
              rows={5}
              value={draft.systemPrompt}
              onChange={(event) => setDraft({ ...draft, systemPrompt: event.target.value })}
            />
          </label>
        </div>

        <div className="settings-section">
          <h3>Parameters</h3>
          <label>
            {t("settings.temperature")}
            <input
              type="number"
              min="0"
              max="2"
              step="0.1"
              value={draft.temperature}
              onChange={(event) => setDraft({ ...draft, temperature: Number(event.target.value) })}
            />
          </label>
          <label>
            {t("settings.topP")}
            <input
              type="number"
              min="0.01"
              max="1"
              step="0.01"
              value={draft.topP}
              onChange={(event) => setDraft({ ...draft, topP: Number(event.target.value) })}
            />
          </label>
          <label>
            {t("settings.topK")}
            <input
              type="number"
              min="1"
              max="200"
              value={draft.topK}
              onChange={(event) => setDraft({ ...draft, topK: Number(event.target.value) })}
            />
          </label>
          <label>
            {t("settings.contextWindow")}
            <input
              type="number"
              min="2048"
              max="131072"
              value={draft.contextWindow}
              onChange={(event) => setDraft({ ...draft, contextWindow: Number(event.target.value) })}
            />
          </label>
          <label className="switch-row">
            <input
              type="checkbox"
              checked={draft.memoryEnabled}
              onChange={(event) => setDraft({ ...draft, memoryEnabled: event.target.checked })}
            />
            {t("chat.memory")}
          </label>
          <label className="switch-row">
            <input
              type="checkbox"
              checked={draft.knowledgeEnabled}
              onChange={(event) => setDraft({ ...draft, knowledgeEnabled: event.target.checked })}
            />
            {t("chat.knowledge")}
          </label>
          <button className="primary-button" onClick={save}>
            {saved ? <CheckCircle2 size={16} /> : <SettingsIcon size={16} />}
            {saved ? t("settings.saved") : t("settings.save")}
          </button>
        </div>
      </section>

      <section className="documents-section">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">RAG INDEX</p>
            <h3>{t("settings.documents")}</h3>
          </div>
          <button className="secondary-button" onClick={onImport}>
            <FilePlus2 size={16} />
            {t("settings.import")}
          </button>
        </div>
        <div className="document-list">
          {documents.length === 0 ? (
            <p className="empty-copy">TXT / MD / PDF / DOCX / CSV / JSON / XLSX</p>
          ) : (
            documents.map((document) => (
              <article className="document-item" key={document.id}>
                <div>
                  <strong>{document.name}</strong>
                  <span>
                    {document.type.toUpperCase()} / {document.status} / {document.chunkCount} chunks
                  </span>
                </div>
                <button className="danger-button" onClick={() => onDeleteDocument(document.id)} aria-label="Delete document">
                  <Trash2 size={16} />
                </button>
              </article>
            ))
          )}
        </div>
      </section>
    </main>
  );
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [health, setHealth] = useState<OllamaHealth>(emptyHealth);
  const [view, setView] = useState<View>("onboarding");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [currentConversation, setCurrentConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [pendingRequestId, setPendingRequestId] = useState<string | null>(null);
  const t = useMemo(() => createTranslator(settings.language), [settings.language]);

  useEffect(() => {
    const title = translate(settings.language, "app.name");
    document.title = title;
    void api.window.setTitle(title);
  }, [settings.language]);

  const refresh = async () => {
    const [nextSettings, nextHealth, nextConversations, nextDocuments] = await Promise.all([
      api.settings.get(),
      api.ollama.health(),
      api.conversations.list(),
      api.documents.list()
    ]);
    setSettings(nextSettings);
    setHealth(nextHealth);
    setConversations(nextConversations);
    setDocuments(nextDocuments);
    if (nextSettings.onboarded && view === "onboarding") {
      setView("chat");
    }
  };

  useEffect(() => {
    void refresh();
    const offToken = api.chat.onToken((event) => {
      setCurrentConversation((current) =>
        current && current.id === event.conversationId ? { ...current, updatedAt: nowIso() } : current
      );
      setMessages((current) => {
        const existing = current.find((message) => message.id === event.messageId);
        if (!existing) {
          return [
            ...current,
            {
              id: event.messageId,
              role: "assistant",
              content: event.kind === "content" ? event.token : "",
              thinking: event.kind === "thinking" ? event.token : undefined,
              createdAt: nowIso()
            }
          ];
        }
        return current.map((message) => {
          if (message.id !== event.messageId) {
            return message;
          }
          if (event.kind === "thinking") {
            return { ...message, thinking: `${message.thinking ?? ""}${event.token}` };
          }
          return { ...message, content: `${message.content}${event.token}` };
        });
      });
    });
    const offTrace = api.chat.onTrace((event) => {
      setCurrentConversation((current) =>
        current && current.id === event.conversationId ? { ...current, updatedAt: nowIso() } : current
      );
      setMessages((current) => {
        const existing = current.find((message) => message.id === event.messageId);
        if (!existing) {
          return [
            ...current,
            {
              id: event.messageId,
              role: "assistant",
              content: "",
              toolTrace: [event.entry],
              createdAt: nowIso()
            }
          ];
        }
        return current.map((message) =>
          message.id === event.messageId
            ? { ...message, toolTrace: [...(message.toolTrace ?? []), event.entry] }
            : message
        );
      });
    });
    const offDone = api.chat.onDone(() => {
      setPendingRequestId(null);
      void refresh();
    });
    const offError = api.chat.onError((event) => {
      setPendingRequestId(null);
      setMessages((current) => [...current, createLocalMessage("assistant", event.message)]);
    });
    return () => {
      offToken();
      offTrace();
      offDone();
      offError();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    const next = await api.settings.update({ onboarded: true });
    setSettings(next);
    setView("chat");
  };

  const newChat = () => {
    setCurrentConversation(null);
    setMessages([]);
    setView("chat");
  };

  const openConversation = async (id: string) => {
    const conversation = await api.conversations.get(id);
    if (conversation) {
      setCurrentConversation(conversation);
      setMessages(conversation.messages);
      setView("chat");
    }
  };

  const deleteConversation = async (id: string) => {
    const next = await api.conversations.delete(id);
    setConversations(next);
    if (currentConversation?.id === id) {
      newChat();
    }
  };

  const importDocuments = async () => {
    const imported = await api.documents.import();
    if (imported.length) {
      setDocuments(await api.documents.list());
    }
  };

  const deleteDocument = async (id: string) => {
    setDocuments(await api.documents.delete(id));
  };

  const saveSettings = async (partial: Partial<Settings>) => {
    const next = await api.settings.update(normalizeSettings(partial));
    setSettings(next);
    setHealth(await api.ollama.health());
  };

  const send = async (content: string) => {
    const requestId = crypto.randomUUID();
    setPendingRequestId(requestId);
    const optimisticUser = createLocalMessage("user", content);
    setMessages((current) => [...current, optimisticUser]);

    try {
      const result = await api.chat.send({
        requestId,
        conversationId: currentConversation?.id,
        content,
        memoryEnabled: settings.memoryEnabled,
        knowledgeEnabled: settings.knowledgeEnabled
      });
      const conversation = await api.conversations.get(result.conversationId);
      if (conversation) {
        setCurrentConversation(conversation);
        setMessages(conversation.messages);
      }
      setConversations(await api.conversations.list());
    } catch (error) {
      setMessages((current) => [
        ...current,
        createLocalMessage("assistant", error instanceof Error ? error.message : String(error))
      ]);
    } finally {
      setPendingRequestId(null);
    }
  };

  const stop = async () => {
    if (pendingRequestId) {
      await api.chat.stop(pendingRequestId);
      setPendingRequestId(null);
    }
  };

  if (!settings.onboarded && view === "onboarding") {
    return <OnboardingPage t={t} settings={settings} health={health} onStart={start} />;
  }

  return (
    <div className="app-shell">
      <Sidebar view={view} setView={setView} t={t} onNewChat={newChat} />
      {view === "chat" && (
        <ChatPage
          t={t}
          settings={settings}
          health={health}
          currentConversation={currentConversation}
          messages={messages}
          onSend={send}
          onStop={stop}
          onImport={importDocuments}
          isSending={Boolean(pendingRequestId)}
        />
      )}
      {view === "history" && (
        <HistoryPage t={t} conversations={conversations} onOpen={openConversation} onDelete={deleteConversation} />
      )}
      {view === "settings" && (
        <SettingsPage
          t={t}
          settings={settings}
          health={health}
          documents={documents}
          onSave={saveSettings}
          onImport={importDocuments}
          onDeleteDocument={deleteDocument}
        />
      )}
    </div>
  );
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(<App />);
}
