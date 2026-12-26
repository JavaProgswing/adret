import React from 'react';
import {MarkdownBlock} from '../../lib/markdown.jsx';

/** The reply as it is written, or moving bars until the first word. */
export default function ReplyProgress({text, onCancel}) {
  return <div className="reply-progress">
    {text ? <MarkdownBlock text={text}/> : <div className="rs-wait" role="status" aria-label="Writing a reply"><i/><i/><i/></div>}
    {onCancel && <button type="button" className="ghost small" onClick={onCancel}>Stop</button>}
  </div>;
}
