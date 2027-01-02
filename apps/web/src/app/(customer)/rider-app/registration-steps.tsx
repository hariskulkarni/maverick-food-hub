'use client';

import { BadgeCheck, Check, ClipboardList, Download, FileCheck, MessageSquareText, Smartphone } from 'lucide-react';
import { PhoneFrame, StepTutorial, type TutorialStep } from './usage-tutorial';

/** How somebody becomes a rider. The sign-in code goes only to approved riders, so applying comes before the app. */
const STEPS: TutorialStep[] = [
  {
    n: 1, icon: ClipboardList,
    title: 'Apply on this website',
    body: 'Enter your name, mobile number, date of birth and vehicle. Read the rider agreement, tick the box and send the form. Use a mobile number that has never been used on Flavrly.',
  },
  {
    n: 2, icon: BadgeCheck,
    title: 'Wait for approval',
    body: 'Our team checks your application. To see where it is, tap "Check my application", enter the same mobile number and tap "Send verification code". The button for your application status then appears.',
  },
  {
    n: 3, icon: Download,
    title: 'Install the Rider app',
    body: 'Download the app from this page on your Android phone. If Android asks, allow installing apps from your browser.',
  },
  {
    n: 4, icon: MessageSquareText,
    title: 'Sign in with the same number',
    body: 'Enter the mobile number from your application. A 4-digit code comes by text message. No code? Then your application is not approved yet, or you used another number.',
  },
  {
    n: 5, icon: FileCheck,
    title: 'Upload your documents and start',
    body: 'In the app, add your identity document, driving licence, vehicle RC and insurance. With a bicycle you only need the identity document. Once our team has approved them, you can go online.',
  },
];

export function RegistrationSteps() {
  return <StepTutorial steps={STEPS} screens={[<Apply key="1" />, <Approved key="2" />, <Install key="3" />, <Code key="4" />, <Documents key="5" />]} />;
}

/** One after the other, like somebody filling it in. */
const after = (i: number) => ({ animationDelay: `${0.35 * (i + 1)}s`, animationFillMode: 'both' as const });

function Rows({ rows }: { rows: string[] }) {
  return (
    <div className="mt-5 w-full space-y-2 text-left text-xs">
      {rows.map((r, i) => (
        <div key={r} className="flex items-center justify-between rounded-xl bg-white/15 p-3">
          <span className="font-semibold">{r}</span>
          <span className="grid size-5 shrink-0 place-items-center rounded-full bg-white text-success pop-in" style={after(i)}><Check className="size-3.5" /></span>
        </div>
      ))}
    </div>
  );
}

function Apply() {
  return (
    <PhoneFrame accent="from-primary via-primary to-berry">
      <div className="display text-2xl font-extrabold">Apply to ride</div>
      <Rows rows={['Your name', 'Mobile number', 'Date of birth', 'Vehicle', 'Rider agreement']} />
      <span className="mt-4 block w-full rounded-xl bg-white py-3 text-center text-sm font-bold text-primary shadow-lg pop-in" style={after(5)}>Send application</span>
    </PhoneFrame>
  );
}

function Approved() {
  return (
    <PhoneFrame accent="from-success via-success to-pop">
      <div className="grid size-20 place-items-center rounded-full bg-white/20 burst"><BadgeCheck className="size-10" /></div>
      <div className="display mt-4 text-2xl font-extrabold">Approved</div>
      <p className="mt-2 max-w-[220px] text-xs">Now you can sign in to the Rider app.</p>
    </PhoneFrame>
  );
}

function Install() {
  return (
    <PhoneFrame accent="from-berry via-primary to-primary">
      <div className="grid size-20 place-items-center rounded-3xl bg-white/15 burst"><Smartphone className="size-10" /></div>
      <div className="display mt-4 text-2xl font-extrabold">Flavrly Rider</div>
      <div className="mt-5 h-2 w-full overflow-hidden rounded-full bg-white/25"><div className="h-full rounded-full bg-white motion-reduce:!w-full" style={{ animation: 'fill-bar 2.5s ease-out both' }} /></div>
      <p className="mt-2 text-xs">Installing</p>
    </PhoneFrame>
  );
}

function Code() {
  return (
    <PhoneFrame accent="from-primary via-primary to-berry">
      <div className="w-full rounded-2xl bg-white p-3 text-left text-xs text-foreground shadow-lg slide-in-r">
        <div className="font-bold">Text message</div>
        <div>Your code arrives here</div>
      </div>
      <div className="display mt-8 text-2xl font-extrabold">Enter the code</div>
      <div className="mt-5 flex gap-2">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="grid h-14 w-12 place-items-center rounded-xl bg-white/20 text-2xl font-bold"><span className="pop-in" style={after(i)}>•</span></span>
        ))}
      </div>
    </PhoneFrame>
  );
}

function Documents() {
  return (
    <PhoneFrame accent="from-success via-success to-pop">
      <div className="display text-2xl font-extrabold">Your documents</div>
      <Rows rows={['Identity document', 'Driving licence', 'Vehicle RC', 'Insurance']} />
      <div className="mt-5 flex items-center gap-2 text-sm font-bold pop-in" style={after(4)}><span className="size-2 rounded-full bg-white pulse-soft" /> You&apos;re online</div>
    </PhoneFrame>
  );
}
