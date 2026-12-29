import React, { useMemo } from 'react';
import { tokenLines } from '../../lib/tokens.mjs';
import '../../styles/code.css';

/** One line of coloured code. */
export const Pieces = ({ line }) => line.map(([kind, text], i) => (kind ? <span key={i} className={'t-' + kind}>{text}</span> : text));
/** A block of code in a text, such as an answer or a note. `lang` is the word behind the fence. */
export default function CodeBlock({ code, lang }) {
  const lines = useMemo(() => tokenLines(code, lang), [code, lang]);
  return <pre><code>{lines.map((line, i) => <React.Fragment key={i}>{i > 0 && '\n'}<Pieces line={line} /></React.Fragment>)}</code></pre>;
}
