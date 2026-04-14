import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { randomUUID } from "node:crypto";
import { chunkText } from "./chunking";
import { detectDocumentType, parseDocument } from "./documentParser";
import { rankVectorChunks } from "./vectorIndex";
import type { AppStore } from "./appStore";
import type { DocumentRecord, RankedVectorChunk, RetrievedSource, Settings, VectorChunk } from "../../shared/types";

export interface EmbeddingClient {
  embed(model: string, input: string | string[]): Promise<number[][]>;
}

export interface SearchOptions {
  memoryEnabled: boolean;
  knowledgeEnabled: boolean;
  documentLimit?: number;
  memoryLimit?: number;
}

const toRetrievedSource = (chunk: RankedVectorChunk): RetrievedSource => ({
  id: chunk.id,
  sourceType: chunk.sourceType,
  sourceId: chunk.sourceId,
  text: chunk.text,
  score: chunk.score,
  metadata: chunk.metadata
});

export class KnowledgeService {
  private readonly store: AppStore;
  private readonly embeddingClient: EmbeddingClient;

  constructor(store: AppStore, embeddingClient: EmbeddingClient) {
    this.store = store;
    this.embeddingClient = embeddingClient;
  }

  async importDocument(filePath: string, settings: Pick<Settings, "embeddingModel">): Promise<DocumentRecord> {
    const type = detectDocumentType(filePath);
    if (type === "unsupported") {
      throw new Error(`Unsupported document type: ${filePath}`);
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    const documentDir = this.store.documentDir(id);
    const originalName = basename(filePath);
    const document: DocumentRecord = {
      id,
      name: originalName,
      type,
      status: "indexing",
      chunkCount: 0,
      createdAt: now,
      updatedAt: now
    };

    await this.store.saveDocument(document);
    await mkdir(documentDir, { recursive: true });
    await copyFile(filePath, join(documentDir, originalName));

    try {
      const text = await parseDocument(filePath);
      const chunks = chunkText(text);
      const embeddings = chunks.length ? await this.embeddingClient.embed(settings.embeddingModel, chunks.map((chunk) => chunk.text)) : [];
      const vectorChunks: VectorChunk[] = chunks.map((chunk, index) => ({
        id: `${id}:${chunk.index}`,
        sourceType: "document",
        sourceId: id,
        text: chunk.text,
        embedding: embeddings[index] ?? [],
        metadata: {
          name: originalName,
          type,
          chunkIndex: chunk.index
        }
      }));

      await writeFile(join(documentDir, "chunks.jsonl"), vectorChunks.map((chunk) => JSON.stringify(chunk)).join("\n"), "utf8");
      await this.store.replaceVectorChunks("document", id, vectorChunks);

      const ready: DocumentRecord = {
        ...document,
        status: "ready",
        chunkCount: vectorChunks.length,
        updatedAt: new Date().toISOString()
      };
      return this.store.saveDocument(ready);
    } catch (error) {
      const failed: DocumentRecord = {
        ...document,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
        updatedAt: new Date().toISOString()
      };
      await this.store.saveDocument(failed);
      return failed;
    }
  }

  async indexMemory(
    conversationId: string,
    title: string,
    text: string,
    settings: Pick<Settings, "embeddingModel">
  ): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }

    const [embedding] = await this.embeddingClient.embed(settings.embeddingModel, trimmed);
    const chunk: VectorChunk = {
      id: `${conversationId}:${randomUUID()}`,
      sourceType: "memory",
      sourceId: conversationId,
      text: trimmed,
      embedding,
      metadata: {
        title
      }
    };
    await this.store.appendVectorChunks("memory", [chunk]);
  }

  async search(
    query: string,
    settings: Pick<Settings, "embeddingModel">,
    options: SearchOptions
  ): Promise<RetrievedSource[]> {
    const trimmed = query.trim();
    if (!trimmed || (!options.memoryEnabled && !options.knowledgeEnabled)) {
      return [];
    }

    const documentChunks = options.knowledgeEnabled ? await this.store.getVectorChunks("document") : [];
    const memoryChunks = options.memoryEnabled ? await this.store.getVectorChunks("memory") : [];
    if (documentChunks.length === 0 && memoryChunks.length === 0) {
      return [];
    }

    const [embedding] = await this.embeddingClient.embed(settings.embeddingModel, trimmed);
    const results: RankedVectorChunk[] = [];

    if (documentChunks.length > 0) {
      results.push(...rankVectorChunks(embedding, documentChunks, options.documentLimit ?? 6));
    }

    if (memoryChunks.length > 0) {
      results.push(...rankVectorChunks(embedding, memoryChunks, options.memoryLimit ?? 4));
    }

    return results.sort((left, right) => right.score - left.score).map(toRetrievedSource);
  }
}
