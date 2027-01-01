'use client';
import { useEffect, useRef, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCopiedCode } from '@/hooks/use-copied-code';
import { useSmsCode } from '@/hooks/use-sms-code';
import { OTP_LENGTH, codeInText } from '@/lib/customer-auth';

/**
 * One real input with a box drawn for each digit. It must stay a single input: keyboards, browsers and password
 * managers fill a code into one field, and do it badly or not at all when each digit has its own.
 */
export function OtpField({
  id,
  value,
  onChange,
  onComplete,
  disabled,
  invalid,
  describedBy,
  autoFocus = true,
  length = OTP_LENGTH,
  animated = false,
}: {
  id?: string;
  value: string;
  onChange: (code: string) => void;
  /** Fired once every digit is present. */
  onComplete?: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  autoFocus?: boolean;
  /** Number of digits in the code. */
  length?: number;
  /** Playful micro-interaction: each digit pops in as it lands (onboarding). */
  animated?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [canPaste, setCanPaste] = useState(false);
  const [pasteNote, setPasteNote] = useState<string | null>(null);

  useEffect(() => setCanPaste(!!navigator.clipboard?.readText), []);
  useEffect(() => {
    if (!autoFocus || disabled) return;
    input.current?.focus();
    input.current?.select(); // a refused code is replaced by the next one
  }, [autoFocus, disabled]);

  function enter(code: string) {
    setPasteNote(null);
    onChange(code);
    if (code.length === length && code !== value) onComplete?.(code);
  }

  useSmsCode(enter, { waiting: !disabled, length });
  useCopiedCode(enter, { waiting: !disabled, length, entered: value });

  function pasted(text: string) {
    const code = codeInText(text, length);
    if (code) enter(code);
    else setPasteNote('No code copied yet. Copy it from the message first.');
  }

  async function paste() {
    try {
      pasted(await navigator.clipboard.readText());
    } catch {
      setPasteNote('Press and hold the boxes, then choose Paste.');
    }
    input.current?.focus();
  }

  return (
    <div data-bug-mask>
      <div className="relative">
        <input
          ref={input}
          id={id}
          name="otp"
          type="text"
          value={value}
          disabled={disabled}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="one-time-code"
          maxLength={length}
          aria-label={`${length}-digit verification code`}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => enter(e.currentTarget.value.replace(/\D/g, ''))}
          onPaste={(e) => {
            // By hand: maxLength would cut a pasted message before the code in it.
            e.preventDefault();
            pasted(e.clipboardData.getData('text'));
          }}
          onSelect={(e) => {
            // The caret cannot be seen, so it stays behind the last digit.
            const el = e.currentTarget;
            const end = el.value.length;
            if (el.selectionStart === el.selectionEnd && el.selectionEnd !== end) el.setSelectionRange(end, end);
          }}
          // Long transition: keeps the browser's autofill colour from covering the boxes.
          className="absolute inset-0 z-10 size-full cursor-text rounded-xl bg-transparent text-center text-2xl text-transparent caret-transparent !shadow-none outline-none [-webkit-text-fill-color:transparent] [transition:background-color_99999s] selection:bg-transparent disabled:cursor-not-allowed"
        />
        <div aria-hidden="true" className="flex justify-between gap-2 sm:gap-3">
          {Array.from({ length }, (_, i) => {
            const ch = value[i];
            return (
              <span
                key={i}
                className={cn(
                  'flex h-14 w-full min-w-0 max-w-14 items-center justify-center rounded-xl border-2 bg-background font-display text-2xl font-bold tabular-nums',
                  'transition-[border-color,box-shadow] duration-150',
                  ch ? 'border-primary/50' : 'border-input',
                  focused && i === Math.min(value.length, length - 1) && 'border-primary ring-4 ring-primary/15',
                  animated && ch && 'ob-digit-pop bg-primary/5',
                  invalid && 'border-destructive ring-destructive/15',
                  disabled && 'opacity-50',
                )}
              >
                {ch}
              </span>
            );
          })}
        </div>
      </div>
      {canPaste && (
        <button
          type="button"
          onClick={() => void paste()}
          disabled={disabled}
          className="mx-auto mt-2 flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <ClipboardPaste className="size-4" aria-hidden="true" /> Paste code
        </button>
      )}
      {canPaste && !value && !pasteNote && (
        <p className="text-center text-xs text-muted-foreground">Tap the code in the message to copy it, then tap Paste code.</p>
      )}
      <p role="status" className={pasteNote ? 'text-center text-sm text-muted-foreground' : 'sr-only'}>{pasteNote}</p>
    </div>
  );
}
