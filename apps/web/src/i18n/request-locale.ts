import { cookies } from 'next/headers';
import { LOCALE_COOKIE, asLocale, type Locale } from './locale';

/** The language of this request, for data chosen by language (help articles). Text goes through JSX or t(). */
export const requestLocale = async (): Promise<Locale> => asLocale((await cookies()).get(LOCALE_COOKIE)?.value);
