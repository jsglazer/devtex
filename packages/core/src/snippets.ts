/**
 * Snippet library: one `.tex` file per snippet in a folder (by default
 * iCloud Drive/DevTex/Snippets, so every Mac shares it). The file name is
 * the snippet's name (sub-folders group them: `Beamer/two-column.tex` →
 * "Beamer / two-column"), an optional first line `% description: …` is shown
 * in the picker, and `<cursor>` marks where the cursor (or the selected
 * text) goes. `|` is not used as the marker because it is common in LaTeX
 * (tabular column specs).
 */

export const SNIPPET_CURSOR = '<cursor>';

export interface Snippet {
  /** Display name: the path without `.tex`, `/` shown as " / ". */
  name: string;
  /** Path relative to the snippets folder. */
  path: string;
  description: string;
  /** Text to insert (description line removed); may contain `<cursor>`. */
  body: string;
}

const DESCRIPTION = /^%\s*description:\s*(.*)$/i;

export function parseSnippet(path: string, text: string): Snippet {
  const src = text.replace(/\r\n/g, '\n');
  const nl = src.indexOf('\n');
  const first = nl === -1 ? src : src.slice(0, nl);
  const d = DESCRIPTION.exec(first.trim());
  let body = d ? (nl === -1 ? '' : src.slice(nl + 1)) : src;
  body = body.replace(/\n+$/, ''); // a file's final newline is not part of the snippet
  return {
    name: path
      .replace(/\.tex$/i, '')
      .split('/')
      .join(' / '),
    path,
    description: d?.[1]?.trim() ?? '',
    body,
  };
}

/** Parse and sort (by name, case-insensitive) the files of a snippets folder. */
export function loadSnippets(files: readonly { path: string; text: string }[]): Snippet[] {
  return files
    .filter((f) => /\.tex$/i.test(f.path))
    .map((f) => parseSnippet(f.path, f.text))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** Starter files written when the snippets folder does not exist yet. */
export const SAMPLE_SNIPPETS: { path: string; text: string }[] = [
  {
    path: 'README.txt',
    text: [
      'DevTex snippets',
      '',
      'Each .tex file here is one snippet. Insert one with Insert Snippet… (toolbar "Snippet", the command palette, or ⌘⇧I).',
      '',
      '- The file name is the snippet name. Sub-folders group snippets (Beamer/two-column.tex).',
      '- An optional first line "% description: …" is shown in the picker and is not inserted.',
      '- <cursor> marks where the cursor goes. If text is selected when you insert, the selection goes there instead, so a snippet can wrap text.',
      '',
      'This folder is in iCloud Drive, so every Mac signed in to the same account sees the same snippets. Change the folder with "snippets.folder" in settings.jsonc.',
      '',
    ].join('\n'),
  },
  {
    path: 'Beamer/frame.tex',
    text: '% description: Beamer slide with a title\n\\begin{frame}{<cursor>}\n  \n\\end{frame}\n',
  },
  {
    path: 'Beamer/frame-bullets.tex',
    text: '% description: Beamer slide with a bullet list\n\\begin{frame}{Title}\n  \\begin{itemize}\n    \\item <cursor>\n    \\item \n  \\end{itemize}\n\\end{frame}\n',
  },
  {
    path: 'Beamer/frame-two-column.tex',
    text: '% description: Beamer slide with two columns\n\\begin{frame}{Title}\n  \\begin{columns}[T]\n    \\begin{column}{0.48\\textwidth}\n      <cursor>\n    \\end{column}\n    \\begin{column}{0.48\\textwidth}\n      \n    \\end{column}\n  \\end{columns}\n\\end{frame}\n',
  },
  {
    path: 'Lists/itemize.tex',
    text: '% description: Bullet list with three items\n\\begin{itemize}\n  \\item <cursor>\n  \\item \n  \\item \n\\end{itemize}\n',
  },
  {
    path: 'Lists/enumerate.tex',
    text: '% description: Numbered list with three items\n\\begin{enumerate}\n  \\item <cursor>\n  \\item \n  \\item \n\\end{enumerate}\n',
  },
  {
    path: 'Figures/figure.tex',
    text: '% description: Centered figure with caption and label\n\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{<cursor>}\n  \\caption{}\n  \\label{fig:}\n\\end{figure}\n',
  },
  {
    path: 'Tables/table-booktabs.tex',
    text: '% description: booktabs table, three columns\n\\begin{table}[htbp]\n  \\centering\n  \\caption{<cursor>}\n  \\label{tab:}\n  \\begin{tabular}{lcc}\n    \\toprule\n     &  &  \\\\\n    \\midrule\n     &  &  \\\\\n    \\bottomrule\n  \\end{tabular}\n\\end{table}\n',
  },
];
