/** The 6-digit login code in a message. `only`: the text must be the code and nothing else, as "Copy code" gives it. */
export function codeIn(text: string | null | undefined, only = false): string | null {
  const found = (only ? /^\s*(\d{6})\s*$/ : /(?<![\d.,])(\d{6})(?![\d]|[.,]\d)/).exec(text ?? '');
  return found ? found[1]! : null;
}
