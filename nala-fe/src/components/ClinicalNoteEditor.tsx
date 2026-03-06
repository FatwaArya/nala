import { useEffect, useRef } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Link from '@tiptap/extension-link';
import { Mark, mergeAttributes, markInputRule } from '@tiptap/core';

// Custom extension to detect and style ICD-10 codes
const ICD10Code = Mark.create({
  name: 'icd10',

  addOptions() {
    return {
      HTMLAttributes: {
        class: 'icd10-link relative group inline-block text-nala-teal font-mono cursor-help border-b border-dotted border-nala-teal/30 hover:border-nala-teal transition-colors',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-icd10]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { 'data-icd10': '' }), 0];
  },

  addInputRules() {
    return [
      markInputRule({
        find: /\b([A-Z][0-9]{2}(?:\.[0-9]{1,2})?)\b$/g,
        type: this.type,
        getAttributes: (match) => ({
          'data-code': match[1],
        }),
      }),
    ];
  },
});

interface ClinicalNoteEditorProps {
  content: string;
  placeholder: string;
  readOnly?: boolean;
  /**
   * Optional AI suggestion shown as amber ghost text. Tab to accept, Escape to dismiss.
   */
  ghostText?: string;
  /**
   * Optional callback fired with HTML content, e.g. to persist changes.
   */
  onChangeHtml?: (html: string) => void;
  /**
   * Optional callback fired with plain text on blur, e.g. to request AI suggestions.
   */
  onBlurText?: (text: string) => void;
  /**
   * Called when user presses Tab to accept the ghost text.
   */
  onAcceptGhost?: () => void;
  /**
   * Called when user presses Escape to dismiss the ghost text.
   */
  onDismissGhost?: () => void;
}

export const ClinicalNoteEditor = ({
  content,
  placeholder,
  readOnly = false,
  ghostText,
  onChangeHtml,
  onBlurText,
  onAcceptGhost,
  onDismissGhost,
}: ClinicalNoteEditorProps) => {
  const acceptGhostRef = useRef<() => void>(() => {})

  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({
        placeholder,
      }),
      Link.configure({
        openOnClick: false,
      }),
      ICD10Code,
    ],
    content,
    editable: !readOnly,
    editorProps: {
      attributes: {
        class:
          'tiptap prose prose-sm focus:outline-none max-w-none text-gray-600 leading-relaxed font-normal min-h-[60px]',
      },
      handleBlur(view) {
        if (onBlurText) {
          const text = view.state.doc.textContent
          onBlurText(text)
        }
        return false
      },
      handleKeyDown(_view, event) {
        if (ghostText && event.key === 'Tab') {
          event.preventDefault()
          event.stopPropagation()
          acceptGhostRef.current()
          return true
        }
        if (ghostText && event.key === 'Escape') {
          event.preventDefault()
          onDismissGhost?.()
          return true
        }
        return false
      },
    },
    onUpdate({ editor: ed }) {
      if (onChangeHtml) {
        onChangeHtml(ed.getHTML())
      }
    },
  });

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!editor) return
    editor.setEditable(!readOnly)
  }, [editor, readOnly])

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!editor) return
    const current = editor.getHTML()
    if (current === content) return

    // Avoid clobbering the cursor while the provider is actively typing.
    if (editor.isFocused && !readOnly) return

    editor.commands.setContent(content || '', false)
  }, [editor, content, readOnly])

  useEffect(() => {
    acceptGhostRef.current = () => {
      if (!editor || !ghostText || !onAcceptGhost) return
      editor
        .chain()
        .focus()
        .setTextSelection(editor.state.doc.content.size)
        .insertContent(' ' + ghostText)
        .run()
      onChangeHtml?.(editor.getHTML())
      onAcceptGhost()
    }
  }, [editor, ghostText, onAcceptGhost, onChangeHtml])

  return (
    <div className="relative">
      <EditorContent editor={editor} />
      {ghostText && !readOnly && (
        <div className="mt-1.5 flex items-center gap-2">
          <span className="text-sm italic text-amber-600/90">
            {ghostText}
          </span>
          <span className="text-[10px] text-amber-600/70">Tab untuk terima · Esc untuk batal</span>
        </div>
      )}
      <style
        dangerouslySetInnerHTML={{
          __html: `
        .tiptap p.is-editor-empty:first-child::before {
          content: attr(data-placeholder);
          float: left;
          color: #adb5bd;
          pointer-events: none;
          height: 0;
          font-style: italic;
          font-size: 0.875rem;
        }
      `,
        }}
      />
    </div>
  );
};

