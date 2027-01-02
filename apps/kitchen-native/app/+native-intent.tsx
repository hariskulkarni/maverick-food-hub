/** Whatever opens the app, a notification or a link: the orders are what matters. */
export const redirectSystemPath = ({ initial }: { path: string; initial: boolean }) => (initial ? '/' : '/board');
