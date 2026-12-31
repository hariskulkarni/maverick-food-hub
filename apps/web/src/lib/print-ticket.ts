/** Print a ticket page without leaving the screen: the page prints itself on load (public/kot-print.js). */
export function printTicketHtml(html: string): void {
  const frame = document.createElement('iframe');
  frame.title = 'Kitchen ticket';
  frame.setAttribute('aria-hidden', 'true');
  // Off screen, not display:none, which some browsers refuse to print.
  frame.style.cssText = 'position:fixed;left:-10000px;width:800px;height:600px;border:0';
  frame.srcdoc = html;
  document.body.appendChild(frame);
  // No event says for certain that printing is over, so clean up well after it.
  setTimeout(() => frame.remove(), 5 * 60_000);
}
