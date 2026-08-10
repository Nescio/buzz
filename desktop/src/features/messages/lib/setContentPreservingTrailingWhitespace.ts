import type { Editor } from "@tiptap/core";
import { Selection } from "@tiptap/pm/state";

/**
 * Replace the editor's content from a markdown string and put the caret at the
 * end, without losing trailing whitespace.
 *
 * Markdown treats trailing whitespace in a block as insignificant, so a plain
 * `setContent("@Name ")` round-trip yields `"@Name"`. The composer, however,
 * uses that trailing space to *terminate* a mention: `detectPrefixQuery` only
 * treats `@Name` as committed when a space follows it. Dropping the space
 * leaves the caret inside an unterminated mention, which re-opens the mention
 * autocomplete — on every send, over the top of the arriving reply.
 *
 * `replacePlainTextRange` avoids this class of bug by never re-parsing; this
 * restores the same guarantee for the one path that still has to.
 *
 * Everything happens in a single command chain so the programmatic update stays
 * out of the user-edit observers (autocomplete/reconciliation).
 */
export function setContentPreservingTrailingWhitespace(
  editor: Editor,
  markdown: string,
  { emitUpdate = true, focusEnd = false }: SetContentOptions = {},
): void {
  const trailingWhitespace = /\s+$/.exec(markdown)?.[0];

  let chain = editor.chain().setContent(markdown, { emitUpdate });

  if (trailingWhitespace) {
    chain = chain.command(({ tr }) => {
      // Selection.atEnd resolves the last valid text position, so this holds
      // for any block structure rather than assuming a trailing paragraph.
      tr.insertText(trailingWhitespace, Selection.atEnd(tr.doc).from);
      return true;
    });
  }

  // One chain = one transaction, so restoring the whitespace cannot surface as
  // a second update to the user-edit observers.
  if (focusEnd) chain = chain.focus("end");

  chain.run();
}

export type SetContentOptions = {
  /** Mirrors Tiptap's own flag; `false` keeps programmatic writes out of the
   *  user-edit observers (autocomplete/reconciliation). */
  emitUpdate?: boolean;
  /** Move the caret to the end of the restored content. */
  focusEnd?: boolean;
};
