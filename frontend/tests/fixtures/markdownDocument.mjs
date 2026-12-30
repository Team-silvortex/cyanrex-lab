import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import MarkdownDocument from "../../src/components/MarkdownDocument.tsx";
import { parseMarkdownDocument } from "../../src/features/learning/markdownReader.ts";

const root = createRoot(document.querySelector("#root"));
window.renderDocument = ({ markdown, language }) => {
  const { blocks } = parseMarkdownDocument(markdown, "meetings/notes.md");
  flushSync(() => root.render(React.createElement(MarkdownDocument, { blocks, language })));
};
