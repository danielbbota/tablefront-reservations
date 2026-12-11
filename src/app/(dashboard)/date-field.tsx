'use client';

import { useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { Calendar } from 'lucide-react';
import { DATE_PLACEHOLDER, displayDate } from '@/lib/date-display';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue'> & {
  value?: string;
  defaultValue?: string;
};

// Margins and widths belong to the box around the field; the rest styles the field.
const LAYOUT = /^(?:[a-z-]+:)*-?(?:m[trblxy]?-|w-|min-w-|max-w-|flex-|grow|shrink|basis-|col-span-|self-)/;

function openPicker(el: HTMLInputElement) {
  try {
    el.showPicker();
  } catch {
    // Older browsers: the field still works with its own control.
  }
}

/**
 * A date field that always reads day/month/year. The native input stays
 * underneath (it submits YYYY-MM-DD, validates required/min/max and opens the
 * system calendar); only its text, written in the browser's own order, is
 * replaced by ours.
 */
export default function DateField({ className = '', value, defaultValue, onChange, ...rest }: Props) {
  const [inner, setInner] = useState(defaultValue ?? '');
  const current = value ?? inner;
  const tokens = className.split(/\s+/).filter(Boolean);
  const outer = tokens.filter((c) => LAYOUT.test(c)).join(' ');
  const field = tokens.filter((c) => !LAYOUT.test(c)).join(' ');
  const text = displayDate(current);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // Typing would fill the hidden native segments in the browser's order.
    if (/^\d$/.test(e.key) || e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
      e.preventDefault();
      openPicker(e.currentTarget);
    }
  }

  return (
    <span className={`tf-date ${outer}`}>
      <input
        {...rest}
        type="date"
        {...(value !== undefined ? { value } : { defaultValue })}
        onChange={(e) => {
          setInner(e.target.value);
          onChange?.(e);
        }}
        onClick={(e) => openPicker(e.currentTarget)}
        onKeyDown={onKeyDown}
        className={field}
      />
      <span className="tf-date-text" data-empty={text ? undefined : ''} aria-hidden>
        <span>{text || DATE_PLACEHOLDER}</span>
        <Calendar size={15} aria-hidden />
      </span>
    </span>
  );
}
