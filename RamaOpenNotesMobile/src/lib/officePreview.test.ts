import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { previewOfficeDocument } from "./officePreview.ts";

const archive = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, value]) => [name, strToU8(value)])));

test("previews readable Word paragraphs and decodes XML entities", () => {
  const bytes = archive({
    "word/document.xml": "<w:document><w:body><w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p><w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>",
  });
  assert.deepEqual(previewOfficeDocument("notes.docx", bytes), {
    kind: "document",
    paragraphs: ["Hello & welcome", "Second paragraph"],
  });
});

test("previews workbook sheet names, shared strings, and cell positions", () => {
  const bytes = archive({
    "xl/workbook.xml": '<workbook xmlns:r="r"><sheets><sheet name="Summary" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml": "<sst><si><t>Item</t></si><si><t>Count</t></si><si><t>Apples</t></si></sst>",
    "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>4</v></c></row></sheetData></worksheet>',
  });
  assert.deepEqual(previewOfficeDocument("data.xlsx", bytes), {
    kind: "workbook",
    sheets: [{ name: "Summary", rows: [["Item", "Count"], ["Apples", "4"]] }],
  });
});

test("previews presentation slides in numeric order", () => {
  const bytes = archive({
    "ppt/slides/slide2.xml": "<p:sld><a:p><a:r><a:t>Second</a:t></a:r></a:p></p:sld>",
    "ppt/slides/slide1.xml": "<p:sld><a:p><a:r><a:t>First</a:t></a:r></a:p></p:sld>",
  });
  assert.deepEqual(previewOfficeDocument("deck.pptx", bytes), {
    kind: "presentation",
    slides: [
      { title: "Slide 1", paragraphs: ["First"] },
      { title: "Slide 2", paragraphs: ["Second"] },
    ],
  });
});

test("rejects unsupported office formats", () => {
  assert.throws(() => previewOfficeDocument("old.doc", new Uint8Array()), /not supported/);
});
