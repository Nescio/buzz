/**
 * Regression test for the "Keep addressed agents active" post-send popover.
 *
 * When the persistent-agent audience is enabled, `resolvePostSendContent()`
 * returns the agent mentions **with a trailing space** — e.g. `"@Honey "` —
 * and `clearComposer` applies that string via `setContentAndFocusEnd`.
 *
 * That used to be a bare `setContent(markdown).focus("end")` chain. `setContent`
 * re-parses the string as **markdown**, and markdown treats trailing whitespace
 * in a paragraph as insignificant — so the space was dropped. `focus("end")`
 * then correctly placed the caret at the end of the document, which was now
 * immediately after the `y` of `@Honey`, i.e. *inside an unterminated mention
 * token*.
 *
 * `detectPrefixQuery` only treats a mention as committed when the candidate
 * ends in a space and matches a known name. Without that space it reports an
 * in-progress query, so the mention autocomplete opens on every send — over
 * the top of the agent's arriving reply.
 *
 * The sibling insertion path, `replacePlainTextRange`, already avoids this: its
 * contract is to insert verbatim "including any trailing space — without a
 * markdown re-parse". This test pins the same guarantee for the post-send path.
 *
 * Related: #4979 (missing space, and the manual-spacebar workaround it forces),
 * #2707 (caret slips into the agent's name and typing breaks the tag).
 */

import test from "node:test";
import assert from "node:assert/strict";

import { JSDOM } from "jsdom";

// ── DOM bootstrap ────────────────────────────────────────────────────
// ProseMirror needs a real document; the repo has no global jsdom setup, so
// each test that needs a DOM builds one (see MessageComposerDraftImagePersist).
const dom = new JSDOM("<!doctype html><html><body></body></html>");
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;
globalThis.Node = dom.window.Node;
globalThis.DOMParser = dom.window.DOMParser;
globalThis.MutationObserver = dom.window.MutationObserver;
// `navigator` is getter-only on modern Node — define, don't assign.
if (!Object.getOwnPropertyDescriptor(globalThis, "navigator")?.value) {
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
  });
}
// Tiptap's focus() defers through rAF (delayedFocus); jsdom has none.
globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

const { Editor } = await import("@tiptap/core");
const { default: StarterKit } = await import("@tiptap/starter-kit");
const { Markdown } = await import("tiptap-markdown");

import { detectPrefixQuery } from "@/shared/lib/detectPrefixQuery.ts";
import { setContentPreservingTrailingWhitespace } from "./setContentPreservingTrailingWhitespace.ts";

// Mirrors useRichTextEditor's composer configuration.
function makeEditor() {
  return new Editor({
    element: document.createElement("div"),
    extensions: [
      StarterKit.configure({
        hardBreak: { keepMarks: true },
        heading: false,
        trailingNode: false,
        link: false,
      }),
      Markdown,
    ],
    content: "",
  });
}

function plainText(editor) {
  const { doc } = editor.state;
  return doc.textBetween(0, doc.content.size, "\n", "\n");
}

function textBeforeCaret(editor) {
  const { doc, selection } = editor.state;
  return doc.textBetween(
    0,
    Math.min(selection.anchor, doc.content.size),
    "\n",
    "\n",
  );
}

// The exact shape resolvePostSendContent() produces for one agent.
const POST_SEND_CONTENT = "@Honey ";
const KNOWN_NAMES = ["honey", "monitor buzz changes", "fizz"];

test("post-send content keeps the trailing space that terminates the mention", () => {
  const editor = makeEditor();
  setContentPreservingTrailingWhitespace(editor, POST_SEND_CONTENT);

  assert.equal(
    plainText(editor),
    POST_SEND_CONTENT,
    "the markdown round-trip dropped the trailing space, leaving the mention unterminated",
  );
  editor.destroy();
});

test("caret after a send does not sit inside an unterminated mention", () => {
  const editor = makeEditor();
  setContentPreservingTrailingWhitespace(editor, POST_SEND_CONTENT);

  const before = textBeforeCaret(editor);
  const query = detectPrefixQuery("@", before, before.length, KNOWN_NAMES);

  assert.equal(
    query,
    null,
    `mention autocomplete opened after send (query=${JSON.stringify(query?.query)}); ` +
      `text before caret was ${JSON.stringify(before)}`,
  );
  editor.destroy();
});

// Guard rail: proves the assertion above is meaningful rather than vacuous —
// the same detector DOES fire when the terminating space is genuinely absent.
test("detectPrefixQuery still fires for a genuinely in-progress mention", () => {
  const query = detectPrefixQuery("@", "@Hon", 4, KNOWN_NAMES);
  assert.ok(query, "a half-typed mention should still open the autocomplete");
  assert.equal(query.query, "Hon");
});
