import React from 'react';

interface FormattedTextProps {
  text: string;
  strongClassName?: string;
}

/**
 * Safely renders inline **bold** segments as React elements without dangerouslySetInnerHTML.
 */
export default function FormattedText({
  text,
  strongClassName = 'font-bold text-primary'
}: FormattedTextProps) {
  const parts = String(text ?? '').split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, idx) =>
        part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
          <strong key={idx} className={strongClassName}>
            {part.slice(2, -2)}
          </strong>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}
