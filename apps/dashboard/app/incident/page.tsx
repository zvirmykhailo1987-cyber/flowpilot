// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import type { ReactNode } from "react";
import { rcaMarkdown } from "../../lib/data";

/** A small Markdown subset (headings, lists, code blocks, inline code, paragraphs, tables as text): enough for docs/RCA-001.md. */
function render(md: string): ReactNode[] {
  const out: ReactNode[] = [];
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let k = 0;
  const inline = (t: string) => t.split(/(`[^`]+`)/).map((p, i) => (p.startsWith("`") ? <code key={i}>{p.slice(1, -1)}</code> : p.replace(/\*\*/g, "")));
  while (k < lines.length) {
    const l = lines[k] as string;
    if (l.startsWith("```")) {
      const buf: string[] = [];
      k++;
      while (k < lines.length && !(lines[k] as string).startsWith("```")) buf.push(lines[k++] as string);
      out.push(<pre key={k}>{buf.join("\n")}</pre>);
    } else if (l.startsWith("# ")) out.push(<h1 key={k}>{inline(l.slice(2))}</h1>);
    else if (l.startsWith("## ")) out.push(<h2 key={k}>{inline(l.slice(3))}</h2>);
    else if (/^(- |\d+\. )/.test(l)) {
      const items: string[] = [];
      while (k < lines.length && /^(- |\d+\. )/.test(lines[k] as string)) items.push((lines[k++] as string).replace(/^(- |\d+\. )/, ""));
      k--;
      out.push(<ul key={k}>{items.map((x, i) => <li key={i}>{inline(x)}</li>)}</ul>);
    } else if (l.startsWith("|")) {
      const rows: string[][] = [];
      while (k < lines.length && (lines[k] as string).startsWith("|")) {
        const cells = (lines[k++] as string).split("|").slice(1, -1).map((c) => c.trim());
        if (!cells.every((c) => /^-+$/.test(c))) rows.push(cells);
      }
      k--;
      out.push(<table key={k}><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => (i === 0 ? <th key={j}>{inline(c)}</th> : <td key={j}>{inline(c)}</td>))}</tr>)}</tbody></table>);
    } else if (l.trim()) out.push(<p key={k}>{inline(l)}</p>);
    k++;
  }
  return out;
}

export default function Incident() {
  const md = rcaMarkdown();
  return <div className="md">{md ? render(md) : <p>docs/RCA-001.md is missing.</p>}</div>;
}
