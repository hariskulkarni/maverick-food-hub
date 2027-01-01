/** For the policy pages: "email <address>" once that mailbox is set up (see lib/brand.ts), else "use the form on our contact page". */
export function EmailOrForm({ email, topic, verb = 'email' }: { email: string | null; topic?: string; verb?: string }) {
  if (email) return <>{verb} <a href={`mailto:${email}`} className="text-primary underline">{email}</a></>;
  const page = <a href={`/contact${topic ? `?topic=${topic}` : ''}#message`} className="text-primary underline">contact page</a>;
  return verb[0] === verb[0]!.toUpperCase() ? <>Use the form on our {page}</> : <>use the form on our {page}</>;
}
