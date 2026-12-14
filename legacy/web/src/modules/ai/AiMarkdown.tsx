import React from 'react';
import { CopyOutlined } from '@ant-design/icons';
import { Button, message } from '../../custom-ui';

function renderInlineMarkdown(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches: inline code, markdown links, **emphasis**, ~~strike~~, *italic*
  const tokenRegex = /(`[^`\n]+`|\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|\*\*[^*\n]+?\*\*|__[^_\n]+?__|~~[^~\n]+?~~|\*[^*\n]+?\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          style={{
            background: 'var(--bg-subtle, #F8FAFC)',
            color: '#0F766E',
            padding: '1px 5px',
            borderRadius: 4,
            fontFamily: 'monospace',
            fontSize: '0.92em',
          }}
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (linkMatch) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: '#009688', textDecoration: 'underline' }}
          >
            {linkMatch[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) {
      nodes.push(
        <span
          key={key}
          style={{
            color: '#020617',
            background: 'rgba(0, 150, 136, 0.08)',
            padding: '0 4px',
            borderRadius: 3,
          }}
        >
          {token.slice(2, -2)}
        </span>,
      );
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(
        <del key={key} style={{ color: 'var(--text-muted, #64748B)' }}>
          {token.slice(2, -2)}
        </del>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} style={{ fontStyle: 'italic' }}>
          {token.slice(1, -1)}
        </em>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function isTableSeparatorLine(line: string): boolean {
  return /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((c) => c.trim());
}

export const AiMarkdown: React.FC<{ content: string }> = ({ content }) => {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];

    // 1. Fenced code block ```lang
    const fenceMatch = /^\s*```([a-zA-Z0-9_-]*)\s*$/.exec(line);
    if (fenceMatch) {
      const lang = fenceMatch[1] || 'text';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing ```
      const codeText = codeLines.join('\n');
      blocks.push(
        <div
          key={`b-${blockKey++}`}
          style={{
            border: '1px solid var(--border-color, #E2E8F0)',
            borderRadius: 6,
            overflow: 'hidden',
            background: 'var(--bg-surface, #FFFFFF)',
            margin: '6px 0',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '4px 10px',
              background: 'var(--bg-subtle, #F8FAFC)',
              fontSize: 12,
              color: 'var(--text-secondary, #475569)',
            }}
          >
            <span style={{ fontFamily: 'monospace' }}>{lang}</span>
            <Button
              icon={<CopyOutlined />}
              onClick={() => {
                void navigator.clipboard?.writeText(codeText).then(() => message.success('Đã sao chép đoạn mã.'));
              }}
            >
              Sao chép
            </Button>
          </div>
          <pre
            style={{
              margin: 0,
              padding: '10px 12px',
              overflowX: 'auto',
              fontSize: 12.5,
              lineHeight: 1.5,
              fontFamily: 'monospace',
              color: 'var(--text-primary, #0F172A)',
              background: 'var(--bg-surface, #FFFFFF)',
            }}
          >
            <code>{codeText}</code>
          </pre>
        </div>,
      );
      continue;
    }

    // 2. Empty line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // 3. Horizontal rule
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      blocks.push(<div key={`b-${blockKey++}`} style={{ height: 1, background: '#E2E8F0', margin: '8px 0' }} />);
      i += 1;
      continue;
    }

    // 4. Heading
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const fontSize = level === 1 ? 18 : level === 2 ? 16 : level === 3 ? 15 : 14;
      blocks.push(
        <div
          key={`b-${blockKey++}`}
          style={{
            fontSize,
            color: 'var(--text-primary, #0F172A)',
            margin: '8px 0 4px',
            lineHeight: 1.4,
          }}
        >
          {renderInlineMarkdown(headingMatch[2], `h-${blockKey}`)}
        </div>,
      );
      i += 1;
      continue;
    }

    // 5. Markdown Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        bodyRows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div key={`b-${blockKey++}`} style={{ overflowX: 'auto', margin: '6px 0' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontSize: 13,
              background: 'var(--bg-surface, #FFFFFF)',
              border: '1px solid var(--border-color, #E2E8F0)',
            }}
          >
            <thead>
              <tr style={{ background: 'var(--bg-subtle, #F8FAFC)' }}>
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    style={{
                      textAlign: 'left',
                      padding: '6px 10px',
                      border: '1px solid var(--border-color, #E2E8F0)',
                      color: 'var(--text-primary, #0F172A)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {renderInlineMarkdown(h, `th-${blockKey}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      style={{
                        padding: '6px 10px',
                        border: '1px solid var(--border-color, #E2E8F0)',
                        color: 'var(--text-secondary, #475569)',
                      }}
                    >
                      {renderInlineMarkdown(row[cIdx] || '', `td-${blockKey}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // 6. Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <div
          key={`b-${blockKey++}`}
          style={{
            borderLeft: '3px solid #009688',
            paddingLeft: 12,
            margin: '6px 0',
            color: 'var(--text-secondary, #475569)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          {quoteLines.map((ql, qIdx) => (
            <div key={qIdx}>{renderInlineMarkdown(ql, `q-${blockKey}-${qIdx}`)}</div>
          ))}
        </div>,
      );
      continue;
    }

    // 7. Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`b-${blockKey++}`} style={{ margin: '4px 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {items.map((it, itIdx) => (
            <li key={itIdx} style={{ color: 'var(--text-secondary, #475569)' }}>
              {renderInlineMarkdown(it, `ul-${blockKey}-${itIdx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // 8. Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`b-${blockKey++}`} style={{ margin: '4px 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {items.map((it, itIdx) => (
            <li key={itIdx} style={{ color: 'var(--text-secondary, #475569)' }}>
              {renderInlineMarkdown(it, `ol-${blockKey}-${itIdx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // 9. Normal paragraph (merge consecutive plain text lines)
    const paraLines: string[] = [];
    while (
      i < lines.length
      && lines[i].trim() !== ''
      && !/^\s*```/.test(lines[i])
      && !/^(#{1,4})\s+/.test(lines[i])
      && !/^\s*[-*+]\s+/.test(lines[i])
      && !/^\s*\d+\.\s+/.test(lines[i])
      && !/^\s*>\s?/.test(lines[i])
      && !/^\s*(---+|\*\*\*+|___+)\s*$/.test(lines[i])
      && !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <div key={`b-${blockKey++}`} style={{ margin: '2px 0', color: 'var(--text-secondary, #475569)' }}>
        {paraLines.map((pl, pIdx) => (
          <React.Fragment key={pIdx}>
            {pIdx > 0 && <br />}
            {renderInlineMarkdown(pl, `p-${blockKey}-${pIdx}`)}
          </React.Fragment>
        ))}
      </div>,
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14, lineHeight: 1.6, wordBreak: 'break-word' }}>
      {blocks}
    </div>
  );
};
