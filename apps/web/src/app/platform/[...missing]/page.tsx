import { notFound } from 'next/navigation';

// Without this, an unknown address gets the static root 404, whose scripts the nonce policy blocks.
export const dynamic = 'force-dynamic';

export default function PlatformMissing() {
  notFound();
}
