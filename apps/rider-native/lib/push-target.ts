/** The screen for a tapped push, by the `kind` the server sends. An assigned order needs a look-up first. */
export function pushTarget(kind: unknown): '/pool' | '/messages' | '/support' | 'assigned' | null {
  switch (kind) {
    case 'order:new':
      return '/pool';
    case 'message':
      return '/messages';
    case 'ticket':
      return '/support';
    case 'assigned':
      return 'assigned';
    default:
      return null;
  }
}
