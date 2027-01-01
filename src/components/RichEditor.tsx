'use client';

// The writing box of an assessment. Saves through `onChange` as text with small marks (lib/rich-text).

import { Extension, InputRule, wrappingInputRule, type Editor } from '@tiptap/core';
import { Fragment, Slice, type ResolvedPos } from '@tiptap/pm/model';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { fromDoc, plainDoc, safeLink, toDoc, type FormatNode } from '@/lib/rich-text';

const inCheck = ($pos: ResolvedPos) => $pos.depth > 1 && $pos.node(-1).type.name === 'taskItem' && $pos.index(-1) === 0;
/** "[]" at the start of a line makes a checkbox at once; "[x]" a ticked one. */
const CheckItem = TaskItem.extend({
  addInputRules() {
    const box = wrappingInputRule({ find: /^\s*\[([ x])?\]$/, type: this.type, getAttributes: (m) => ({ checked: m[1] === 'x' }) });
    // In a checkbox already, drop the brackets instead of putting a list inside the list.
    return [new InputRule({ find: box.find, handler: (rule) => (inCheck(rule.state.doc.resolve(rule.range.from)) ? void rule.state.tr.delete(rule.range.from, rule.range.to) : box.handler(rule)) })];
  },
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      // A space typed after the brackets, out of habit.
      Space: () => {
        const { $from, empty } = this.editor.state.selection;
        return empty && !$from.parentOffset && inCheck($from);
      },
    };
  },
}).configure({ nested: true });

/** Pasted plain text, exactly as it is: one paragraph per line. */
const asLines = (e: Editor, text: string) => {
  const { paragraph } = e.schema.nodes;
  return new Slice(Fragment.from(text.replace(/\r\n?/g, '\n').split('\n').map((l) => paragraph.create(null, l ? e.schema.text(l) : null))), 1, 1);
};
const docOf = (text: string, rich?: boolean) => (rich ? toDoc : plainDoc)(text);

export function RichEditor({ value, rich, onChange, rows = 3, placeholder, ariaLabel }: {
  value: string;
  rich?: boolean;
  onChange: (text: string) => void;
  rows?: number;
  placeholder?: string;
  ariaLabel: string;
}) {
  const shown = useRef(value), ed = useRef<Editor | null>(null), box = useRef<HTMLDivElement>(null);
  const live = useRef({ onChange, askLink: () => {} });
  const [link, setLink] = useState<string | null>(null), [active, setActive] = useState(false);
  useEffect(() => {
    live.current = { onChange, askLink: () => setLink(String(ed.current?.getAttributes('link').href ?? '')) };
  });

  const [extensions] = useState(() => [
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false, codeBlock: false, horizontalRule: false, link: { openOnClick: false, autolink: true, isAllowedUri: (url) => safeLink(url) } }),
    TaskList,
    CheckItem,
    Placeholder.configure({ placeholder: placeholder ?? '' }),
    Extension.create({
      name: 'deskKeys',
      addKeyboardShortcuts() {
        return { 'Mod-k': () => { live.current.askLink(); return true; }, 'Mod-Shift-x': () => this.editor.commands.toggleStrike() };
      },
    }),
  ]);
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    extensions,
    content: docOf(value, rich),
    coreExtensionOptions: { clipboardTextSerializer: { blockSeparator: '\n' } },
    editorProps: {
      attributes: { class: 'rich', role: 'textbox', 'aria-multiline': 'true', 'aria-label': ariaLabel, spellcheck: 'true' },
      clipboardTextParser: (text) => asLines(ed.current!, text),
      handleClick: (_view, _pos, event) => {
        const href = (event.target as HTMLElement).closest('a')?.getAttribute('href');
        if (!safeLink(href) || !(event.metaKey || event.ctrlKey)) return false;
        window.open(href, '_blank', 'noopener,noreferrer');
        return true;
      },
    },
    onCreate: ({ editor: e }) => { ed.current = e; },
    onUpdate: ({ editor: e }) => {
      // Marks with no words, such as an empty bullet, are not an answer.
      const text = e.getText().trim() ? fromDoc(e.getJSON() as FormatNode) : '';
      shown.current = text;
      live.current.onChange(text);
    },
  });
  // Changed from outside, for example a draft that was discarded.
  useEffect(() => {
    if (!editor || value === shown.current) return;
    shown.current = value;
    editor.commands.setContent(docOf(value, rich), { emitUpdate: false });
  }, [value, rich, editor]);

  const applyLink = () => {
    const typed = link?.trim() ?? '', href = typed && !/^[a-z]+:/i.test(typed) ? `https://${typed}` : typed;
    setLink(null);
    if (!editor) return;
    const chain = editor.chain().focus();
    if (!href) chain.extendMarkRange('link').unsetLink().run();
    else if (!safeLink(href)) chain.run();
    else if (editor.state.selection.empty && !editor.isActive('link')) chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
    else chain.extendMarkRange('link').setLink({ href }).run();
  };
  const height = { minHeight: `calc(${rows} * 1.625 * 15px + 18px)` };
  return (
    <div
      ref={box}
      className="field-input rich-field"
      onFocus={() => setActive(true)}
      onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) { setActive(false); setLink(null); } }}
    >
      {editor ? <EditorContent editor={editor} className="rich-body" style={height} onClick={(e) => { if (e.target === e.currentTarget) editor.commands.focus('end'); }} /> : <div className="rich-body whitespace-pre-wrap" style={height}>{rich ? '' : value}</div>}
      {/* Below the text, so that the line clicked on stays where it is. */}
      {editor && active && (link === null ? <Toolbar editor={editor} onLink={() => live.current.askLink()} /> : (
        <div className="rich-tools no-print">
          <input
            autoFocus
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); applyLink(); }
              if (e.key === 'Escape') { e.preventDefault(); setLink(null); editor.commands.focus(); }
            }}
            placeholder="Paste a link, or leave empty to remove"
            aria-label="Link address"
            inputMode="url"
            autoCapitalize="off"
          />
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={applyLink}>Done</button>
        </div>
      ))}
    </div>
  );
}

const MARKS: [string, string, ReactNode][] = [
  ['bold', 'Bold', <b key="b">B</b>],
  ['italic', 'Italic', <i key="i">I</i>],
  ['underline', 'Underline', <u key="u">U</u>],
  ['strike', 'Strikethrough', <s key="s">S</s>],
];
const BLOCKS: [string, string, string, Record<string, unknown> | undefined, (e: Editor) => void][] = [
  ['heading', 'Heading', 'H', { level: 1 }, (e) => e.chain().focus().toggleHeading({ level: 1 }).run()],
  ['heading', 'Subheading', 'h', { level: 2 }, (e) => e.chain().focus().toggleHeading({ level: 2 }).run()],
  ['bulletList', 'Bullets', '•', undefined, (e) => e.chain().focus().toggleBulletList().run()],
  ['orderedList', 'Numbered list', '1.', undefined, (e) => e.chain().focus().toggleOrderedList().run()],
  ['taskList', 'Checklist ([])', '☑', undefined, (e) => e.chain().focus().toggleTaskList().run()],
  ['blockquote', 'Quote', '❝', undefined, (e) => e.chain().focus().toggleBlockquote().run()],
];
function Toolbar({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      marks: MARKS.map(([m]) => e.isActive(m)),
      blocks: BLOCKS.map(([name, , , attrs]) => e.isActive(name, attrs)),
      link: e.isActive('link'),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const button = (label: string, pressed: boolean | undefined, face: ReactNode, run: () => void, disabled = false) => (
    <button key={label} type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={run}>{face}</button>
  );
  return (
    <div className="rich-tools no-print" role="toolbar" aria-label="Formatting">
      {MARKS.map(([m, label, face], i) => button(label, on.marks[i], face, () => editor.chain().focus().toggleMark(m).run()))}
      <span aria-hidden="true" />
      {BLOCKS.map(([, label, face, , run], i) => button(label, on.blocks[i], face, () => run(editor)))}
      <span aria-hidden="true" />
      {button('Link (⌘K)', on.link, 'Link', onLink)}
      {button('Undo', undefined, '↶', () => editor.chain().focus().undo().run(), !on.undo)}
      {button('Redo', undefined, '↷', () => editor.chain().focus().redo().run(), !on.redo)}
    </div>
  );
}
