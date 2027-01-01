/** Digits in a rider login code. Asked for by `api.requestOtp`, so the server sends the same length. */
export const CODE_LENGTH = 4;

/** The login code in a message. `only`: the text must be the code and nothing else, as "Copy code" gives it. */
export function codeIn(text: string | null | undefined, only = false): string | null {
  const found = (only ? /^\s*(\d{4})\s*$/ : /(?<![\d.,])(\d{4})(?![\d]|[.,]\d)/).exec(text ?? '');
  return found ? found[1]! : null;
}
