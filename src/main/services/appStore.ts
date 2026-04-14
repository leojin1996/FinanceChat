import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DEFAULT_SETTINGS, normalizeSettings } from "../../shared/settings";
import type { Conversation, DocumentRecord, SourceType, Settings, VectorChunk } from "../../shared/types";

const readJson = async <T>(filePath: string, fallback: T): Promise<T> => {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return fallback;
    }
    throw error;
  }
};

const writeJson = async (filePath: string, value: unknown): Promise<void> => {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
};

const readJsonl = async <T>(filePath: string): Promise<T[]> => {
  try {
    const raw = await readFile(filePath, "utf8");
    return raw
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as T);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
};

const writeJsonl = async (filePath: string, values: unknown[]): Promise<void> => {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, values.map((value) => JSON.stringify(value)).join("\n") + (values.length ? "\n" : ""), "utf8");
};

export class AppStore {
  private readonly dataRoot: string;

  constructor(dataRoot: string) {
    this.dataRoot = dataRoot;
  }

  get root(): string {
    return this.dataRoot;
  }

  get conversationsDir(): string {
    return join(this.dataRoot, "conversations");
  }

  get documentsDir(): string {
    return join(this.dataRoot, "documents");
  }

  get vectorsDir(): string {
    return join(this.dataRoot, "vectors");
  }

  async init(): Promise<void> {
    await Promise.all([
      mkdir(this.conversationsDir, { recursive: true }),
      mkdir(this.documentsDir, { recursive: true }),
      mkdir(this.vectorsDir, { recursive: true })
    ]);
    const settings = await this.getSettings();
    await this.saveSettings(settings);
  }

  settingsPath(): string {
    return join(this.dataRoot, "settings.json");
  }

  vectorPath(type: SourceType): string {
    return join(this.vectorsDir, `${type === "memory" ? "memory" : "documents"}.jsonl`);
  }

  conversationPath(id: string): string {
    return join(this.conversationsDir, `${id}.json`);
  }

  documentMetaPath(): string {
    return join(this.documentsDir, "index.json");
  }

  documentDir(id: string): string {
    return join(this.documentsDir, id);
  }

  async getSettings(): Promise<Settings> {
    return normalizeSettings(await readJson<Partial<Settings>>(this.settingsPath(), DEFAULT_SETTINGS));
  }

  async saveSettings(settings: Settings): Promise<Settings> {
    const normalized = normalizeSettings(settings);
    await writeJson(this.settingsPath(), normalized);
    return normalized;
  }

  async updateSettings(settings: Partial<Settings>): Promise<Settings> {
    const next = normalizeSettings({ ...(await this.getSettings()), ...settings });
    await writeJson(this.settingsPath(), next);
    return next;
  }

  async listConversations(): Promise<Conversation[]> {
    let files: string[];
    try {
      files = await readdir(this.conversationsDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return [];
      }
      throw error;
    }

    const conversations = await Promise.all(
      files
        .filter((file) => file.endsWith(".json"))
        .map((file) => readJson<Conversation | null>(join(this.conversationsDir, file), null))
    );

    return conversations
      .filter((conversation): conversation is Conversation => Boolean(conversation))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async getConversation(id: string): Promise<Conversation | null> {
    return readJson<Conversation | null>(this.conversationPath(id), null);
  }

  async saveConversation(conversation: Conversation): Promise<Conversation> {
    await writeJson(this.conversationPath(conversation.id), conversation);
    return conversation;
  }

  async deleteConversation(id: string): Promise<void> {
    await rm(this.conversationPath(id), { force: true });
    await this.removeVectorChunks("memory", id);
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    return readJson<DocumentRecord[]>(this.documentMetaPath(), []);
  }

  async saveDocument(document: DocumentRecord): Promise<DocumentRecord> {
    const documents = await this.listDocuments();
    const next = [document, ...documents.filter((item) => item.id !== document.id)].sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt)
    );
    await writeJson(this.documentMetaPath(), next);
    return document;
  }

  async deleteDocument(id: string): Promise<void> {
    const documents = await this.listDocuments();
    await writeJson(
      this.documentMetaPath(),
      documents.filter((document) => document.id !== id)
    );
    await rm(this.documentDir(id), { recursive: true, force: true });
    await this.removeVectorChunks("document", id);
  }

  async getVectorChunks(type: SourceType): Promise<VectorChunk[]> {
    return readJsonl<VectorChunk>(this.vectorPath(type));
  }

  async appendVectorChunks(type: SourceType, chunks: VectorChunk[]): Promise<void> {
    const existing = await this.getVectorChunks(type);
    await writeJsonl(this.vectorPath(type), [...existing, ...chunks]);
  }

  async replaceVectorChunks(type: SourceType, sourceId: string, chunks: VectorChunk[]): Promise<void> {
    const existing = await this.getVectorChunks(type);
    await writeJsonl(
      this.vectorPath(type),
      existing.filter((chunk) => chunk.sourceId !== sourceId).concat(chunks)
    );
  }

  async removeVectorChunks(type: SourceType, sourceId: string): Promise<void> {
    const existing = await this.getVectorChunks(type);
    await writeJsonl(
      this.vectorPath(type),
      existing.filter((chunk) => chunk.sourceId !== sourceId)
    );
  }
}
