import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import mammoth from "mammoth";
import pdfParse from "pdf-parse";
import readXlsxFile from "read-excel-file/universal";
import type { DocumentType } from "../../shared/types";

const supportedTypes = new Set(["txt", "md", "pdf", "docx", "csv", "json", "xlsx"]);

export const detectDocumentType = (filePath: string): DocumentType => {
  const extension = extname(filePath).replace(".", "").toLowerCase();
  return supportedTypes.has(extension) ? (extension as DocumentType) : "unsupported";
};

const formatJson = async (filePath: string): Promise<string> => {
  const raw = await readFile(filePath, "utf8");
  return JSON.stringify(JSON.parse(raw), null, 2);
};

const parseXlsx = async (filePath: string): Promise<string> => {
  const buffer = await readFile(filePath);
  const arrayBuffer = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(arrayBuffer).set(buffer);
  const result = (await readXlsxFile(arrayBuffer)) as unknown;
  const sheets = Array.isArray(result) && result.every((item) => item && typeof item === "object" && "data" in item)
    ? (result as Array<{ sheet: string; data: unknown[][] }>)
    : [{ sheet: "Sheet1", data: result as unknown[][] }];

  return sheets
    .map((sheet) =>
      [`# ${sheet.sheet}`, ...sheet.data.map((row) => row.map((cell) => (cell == null ? "" : String(cell))).join("\t"))].join(
        "\n"
      )
    )
    .join("\n\n");
};

export const parseDocument = async (filePath: string): Promise<string> => {
  const type = detectDocumentType(filePath);

  if (type === "unsupported") {
    throw new Error(`Unsupported document type: ${filePath}`);
  }

  if (type === "txt" || type === "md" || type === "csv") {
    return readFile(filePath, "utf8");
  }

  if (type === "json") {
    return formatJson(filePath);
  }

  if (type === "xlsx") {
    return parseXlsx(filePath);
  }

  if (type === "docx") {
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value;
  }

  const buffer = await readFile(filePath);
  const result = await pdfParse(buffer);
  return result.text;
};
