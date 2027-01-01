// A formatted answer, for reading and printing. Works on the server.

import { Fragment, type ReactNode } from 'react';
import { plainDoc, safeLink, toDoc, type FormatNode } from '@/lib/rich-text';

function inline(nodes: FormatNode[] = []): ReactNode {
  return nodes.map((n, i) => {
    if (n.type === 'hardBreak') return <br key={i} />;
    let out: ReactNode = n.text;
    for (const m of n.marks ?? []) {
      if (m.type === 'bold') out = <strong>{out}</strong>;
      else if (m.type === 'italic') out = <em>{out}</em>;
      else if (m.type === 'underline') out = <u>{out}</u>;
      else if (m.type === 'strike') out = <s>{out}</s>;
      else if (m.type === 'link' && safeLink(m.attrs?.href)) out = <a href={m.attrs.href} target="_blank" rel="noreferrer">{out}</a>;
    }
    return <Fragment key={i}>{out}</Fragment>;
  });
}

function block(n: FormatNode, key: number): ReactNode {
  const inside = () => (n.content ?? []).map(block);
  switch (n.type) {
    case 'paragraph': return <p key={key}>{n.content?.length ? inline(n.content) : <br />}</p>;
    case 'heading': {
      const H = (['h3', 'h4', 'h5'] as const)[Math.min(3, Number(n.attrs?.level) || 1) - 1];
      return <H key={key}>{inline(n.content)}</H>;
    }
    case 'blockquote': return <blockquote key={key}>{inside()}</blockquote>;
    case 'bulletList': return <ul key={key}>{inside()}</ul>;
    case 'orderedList': return <ol key={key} start={Number(n.attrs?.start) || 1}>{inside()}</ol>;
    case 'taskList': return <ul key={key} data-type="taskList">{inside()}</ul>;
    case 'listItem': return <li key={key}>{inside()}</li>;
    case 'taskItem': return (
      <li key={key} data-checked={n.attrs?.checked === true}>
        <label><input type="checkbox" checked={n.attrs?.checked === true} readOnly disabled aria-label={n.attrs?.checked ? 'Ticked' : 'Not ticked'} /></label>
        <div>{inside()}</div>
      </li>
    );
    default: return null;
  }
}

export function RichText({ text, rich, className = '' }: { text: string; rich?: boolean; className?: string }) {
  return <div className={`rich ${className}`}>{((rich ? toDoc : plainDoc)(text).content ?? []).map(block)}</div>;
}
