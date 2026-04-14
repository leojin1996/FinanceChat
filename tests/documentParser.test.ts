// @vitest-environment node

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { detectDocumentType, parseDocument } from "@main/services/documentParser";

const minimalXlsx = (): Buffer => {
  const files = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?>
      <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
        <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      </Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
      </Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets><sheet name="Metrics" sheetId="1" r:id="rId1"/></sheets>
      </workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
      </Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1" t="inlineStr"><is><t>name</t></is></c>
            <c r="B1" t="inlineStr"><is><t>value</t></is></c>
          </row>
          <row r="2">
            <c r="A2" t="inlineStr"><is><t>tokens</t></is></c>
            <c r="B2"><v>128</v></c>
          </row>
        </sheetData>
      </worksheet>`)
  };
  return Buffer.from(zipSync(files));
};

describe("document parser", () => {
  it("detects supported file types case-insensitively", () => {
    expect(detectDocumentType("notes.MD")).toBe("md");
    expect(detectDocumentType("table.xlsx")).toBe("xlsx");
    expect(detectDocumentType("archive.zip")).toBe("unsupported");
  });

  it("extracts readable text from txt, markdown, csv, json, and xlsx", async () => {
    const dir = await mkdtemp(join(tmpdir(), "financechat-parser-"));
    const txt = join(dir, "note.txt");
    const md = join(dir, "note.md");
    const csv = join(dir, "data.csv");
    const json = join(dir, "data.json");
    const xlsx = join(dir, "data.xlsx");

    await writeFile(txt, "plain local knowledge", "utf8");
    await writeFile(md, "# Heading\n\nMarkdown knowledge", "utf8");
    await writeFile(csv, "name,value\nlatency,42", "utf8");
    await writeFile(json, JSON.stringify({ topic: "memory", enabled: true }), "utf8");

    await writeFile(xlsx, minimalXlsx());

    await expect(parseDocument(txt)).resolves.toContain("plain local knowledge");
    await expect(parseDocument(md)).resolves.toContain("Markdown knowledge");
    await expect(parseDocument(csv)).resolves.toContain("latency");
    await expect(parseDocument(json)).resolves.toContain('"topic": "memory"');
    await expect(parseDocument(xlsx)).resolves.toContain("tokens");
  });
});
