'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { legal } from '@/lib/legal';

const CONTACT = legal.supportPhone ? ` Still stuck? Call us on ${legal.supportPhone}.` : '';

const QUESTIONS = [
  {
    q: 'I entered my number but no code arrives. Why?',
    a: 'The code is sent only to approved riders. Apply on this website first and wait for approval. Then sign in with the same mobile number and ask for a new code.',
  },
  {
    q: 'Is the app free?',
    a: 'Yes. The app is free to download and there is no signup fee. The app shows what a delivery pays before you accept it.',
  },
  {
    q: 'Why isn\'t the app on the Play Store?',
    a: 'Right now the app is installed directly from flavrly.in. If a Play Store listing is published, a "Get it on Google Play" button appears on the download card above.',
  },
  {
    q: 'How do I get paid?',
    a: 'When you confirm a delivery, what it pays is added to your earnings balance in the app. Payouts and their status are listed under Earnings.',
  },
  {
    q: 'What documents do I need?',
    a: 'One identity document (Aadhaar or PAN card, your choice), a valid driving licence, the vehicle RC and vehicle insurance. With a bicycle you only need the identity document. Upload them in the app under Profile, or on the rider website. You can go online once our team has approved them.',
  },
  {
    q: 'What do I do if I have an accident?',
    a: 'Call 112 first if anyone is hurt or in danger. Then press SOS in the app: it tries to alert our team and to text your emergency contacts with your location, and it shows who was reached. File an incident report from the Safety Centre afterwards.',
  },
  {
    q: 'Can I work part-time, e.g. only evenings?',
    a: 'Yes. You decide when to go online and offline.',
  },
  {
    q: 'Can I have my account and documents deleted?',
    a: 'Yes. Ask from your Profile page in the app or on the rider website. We complete it once active deliveries and collected cash are settled.',
  },
  {
    q: 'I\'m installing the APK. Is it safe?',
    a: 'Only install it from flavrly.in, never from a forwarded file. Android shows an "unknown source" warning for any app that does not come from the Play Store. When we host the file ourselves, the download card shows its SHA-256 checksum so you can check it.',
  },
  {
    q: 'My phone won\'t install the APK',
    a: `Check two things: your Android version (7.0 or newer) and free storage (about 200 MB). Then restart your phone and try again.${CONTACT}`,
  },
];

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="space-y-3 max-w-3xl">
      {QUESTIONS.map((item, i) => {
        const isOpen = open === i;
        return (
          <div key={i} className={`rounded-2xl border-2 transition-colors ${isOpen ? 'border-primary' : 'border-border'}`}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : i)}
              className="w-full flex items-center justify-between gap-4 p-4 md:p-5 text-left"
              aria-expanded={isOpen}
            >
              <span className="font-semibold text-sm md:text-base">{item.q}</span>
              <ChevronDown className={`size-5 text-primary shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            <div
              className="overflow-hidden transition-[max-height] duration-300 ease-out"
              style={{ maxHeight: isOpen ? '500px' : '0px' }}
            >
              <div className="px-4 md:px-5 pb-4 md:pb-5 text-sm text-muted-foreground leading-relaxed">{item.a}</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
