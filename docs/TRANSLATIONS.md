# Translations (Telugu)

English is written in the code. Telugu is put in when text is shown.

## How it works

- **JSX.** `tsconfig.json` (`jsxImportSource`) sends every element through `apps/web/src/i18n/jsx-runtime.ts`. It looks up the text of the element and its shown properties (`placeholder`, `aria-label`, `alt`, and `title`/`label` on real elements). In English it does nothing.
- **Other text.** Toasts, `alert`, `confirm`, `prompt` and page titles are translated in one place, `src/i18n/browser.ts`. For anything else there is `t()` from `@/i18n/t`, in screen code only.
- **Language.** The cookie `flavrly_lang`, set by `LanguageSwitch`. The server reads it per request, so the HTML already is in Telugu. Outside a request (static pages, `unstable_cache`) text stays English, so a shared copy never holds one reader's language.
- **Server messages.** APIs answer in English and the screen translates. Code in `src/server` and `src/app/api` must not call the translator; a test checks this. So everything that is saved, compared, logged or sent stays English.
- **Rider app.** The same translator (`apps/rider-native/lib/i18n`, a copy checked by a test), with its own dictionary. `babel.config.js` switches it on.

## Dictionaries

`apps/web/src/i18n/te/<area>.json` and `apps/rider-native/lib/i18n/te.json`: English text to Telugu text. A reader loads `shared` + `server` + the area of the page (`customer`, `admin`, `platform` or `rider-web`; `staff` goes with admin and platform). English readers load none.

- `{0}`, `{1}` are values. They may move: `"Pay {0} now": "ఇప్పుడు {0} చెల్లించండి"`.
- Singular and plural: `{0|ఐటమ్|ఐటమ్స్}` chooses by the number in `{0}`.
- A value that is itself a known text ("pickup", `OUT_FOR_DELIVERY`) is translated too.

## After you change English text

From `apps/web`:

    npx tsx scripts/i18n.ts extract <folder>   # texts with their place, for a translator
    npx tsx scripts/i18n.ts import <folder>    # filled files back into the dictionaries
    npx tsx scripts/i18n.ts check              # what is missing or broken

A folder that already has files gets only the new texts, as `<area>-extra.json`. A text without a translation shows in English.

`check` must say 0 missing for every web area. A name, code, unit or programmer's message that has no Telugu goes in `scripts/i18n-stays-english.json`, under its reason.

## `translate="no"`

Put it on an element that shows what a person wrote: a dish, a name, a review, a message. Without it, a dish called "Water" would be translated.

## Help and training

- Help: `content/help/<topic>/<slug>.te.md` beside the English file.
- Training: `content/training/te/<slug>.json`, lessons and questions in the order of the English module.

An article or lesson without Telugu shows in English.

## Stays English

Printed bills, KOTs and PDF invoices, SMS, WhatsApp, email and push messages, order codes, brand names, dates and amounts, spoken directions in the rider app.

## Legal pages

Terms, privacy, refunds, partner terms, pricing, cookies and delivery have a Telugu version to help reading. The English text is the one that counts, and a note on each page says so. Change the Telugu together with the English, sentence by sentence: nothing added, left out, softer or stronger.
