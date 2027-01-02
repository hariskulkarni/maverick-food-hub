'use client';

import { useState, useEffect, type ReactNode } from 'react';
import { LogIn, Wifi, BellRing, Package, KeyRound, Check, type LucideIcon } from 'lucide-react';

export interface TutorialStep { n: number; icon: LucideIcon; title: string; body: string }

const STEPS = [
  {
    n: 1, icon: LogIn,
    title: 'Sign in with your phone',
    body: 'Open the app, enter your mobile number and type the code you receive. You do not need a password.',
  },
  {
    n: 2, icon: Wifi,
    title: 'Go online',
    body: 'On the Home tab, turn on the switch. The card says "You\'re online" and you can now receive orders.',
  },
  {
    n: 3, icon: BellRing,
    title: 'Claim an order',
    body: 'A pop-up shows the restaurant, the drop area, the distance to the pickup and what you earn. Tap "View order", then "Claim this order". The first rider to claim it gets it.',
  },
  {
    n: 4, icon: Package,
    title: 'Pick up at the restaurant',
    body: 'Check the order code and the number of items with the staff. Then tap "I\'ve picked up the order".',
  },
  {
    n: 5, icon: KeyRound,
    title: 'Deliver',
    body: 'Hand over the food, type the delivery code the customer gives you and tap "Confirm delivery". Your pay for the delivery is then added to your earnings.',
  },
];

export function UsageTutorial() {
  return <StepTutorial steps={STEPS} screens={[<LoginMockup key="1" />, <OnlineMockup key="2" />, <AcceptMockup key="3" />, <PickupMockup key="4" />, <DeliveredMockup key="5" />]} />;
}

/**
 * Steps beside a phone that shows each of them. Auto-advances, but pauses the moment
 * the user taps a step (or hovers on desktop) so they can read at their own pace.
 * Who prefers reduced motion moves it by hand.
 */
export function StepTutorial({ steps, screens }: { steps: readonly TutorialStep[]; screens: ReactNode[] }) {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true); }, []);
  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => setActive((a) => (a + 1) % steps.length), 4500);
    return () => window.clearInterval(id);
  }, [paused, steps.length]);

  return (
    <div
      className="grid gap-8 lg:grid-cols-[440px_1fr] items-start"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(window.matchMedia('(prefers-reduced-motion: reduce)').matches)}
      onTouchStart={() => setPaused(true)}
    >
      {/* Phone preview */}
      <div className="lg:sticky lg:top-24">
        <div className="relative mx-auto max-w-[240px] lg:max-w-[360px]">
          <div aria-hidden className="relative aspect-[9/19.5] rounded-[2.5rem] border-[8px] border-foreground/80 bg-card shadow-2xl overflow-hidden">
            <div className="absolute top-2 left-1/2 -translate-x-1/2 h-5 w-24 rounded-full bg-foreground/80 z-10" />
            <div key={active} className="absolute inset-0 slide-in-r">
              {screens[active]}
            </div>
          </div>
        </div>
      </div>

      {/* Steps list */}
      <ol className="space-y-3">
        {steps.map((s, i) => {
          const isActive = i === active;
          const isDone = i < active;
          return (
            <li key={s.n}>
              <button
                type="button"
                aria-current={isActive ? 'step' : undefined}
                onClick={() => { setActive(i); setPaused(true); }}
                className={`w-full text-left rounded-2xl border-2 p-5 transition-all ${
                  isActive
                    ? 'border-primary bg-primary/5 shadow-md shadow-primary/10'
                    : 'border-border hover:border-primary/40 bg-card'
                }`}
              >
                <div className="flex items-start gap-4">
                  <div className={`grid size-12 place-items-center rounded-xl shrink-0 transition-all ${
                    isDone ? 'bg-success text-white pop-in' : isActive ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
                  }`}>
                    {isDone ? <Check className="size-6" /> : <s.icon className="size-6" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Step {s.n}</div>
                    <h3 className="display text-lg font-bold mt-0.5">{s.title}</h3>
                    {isActive && <p className="mt-2 text-sm text-muted-foreground leading-relaxed slide-in-r">{s.body}</p>}
                  </div>
                </div>
              </button>
            </li>
          );
        })}
        {/* Auto-advance progress bar */}
        <li>
          <div className="h-1 rounded-full bg-muted overflow-hidden">
            <div
              key={`${active}-${paused}`}
              className="h-full bg-primary"
              style={{ width: paused ? '100%' : '0%', animation: paused ? 'none' : 'fill-bar 4.5s linear forwards' }}
            />
          </div>
          <style>{`@keyframes fill-bar { from { width: 0% } to { width: 100% } }`}</style>
        </li>
      </ol>
    </div>
  );
}

// ─────────────────────────── Phone screen mockups ───────────────────────────
export function PhoneFrame({ children, accent = 'from-primary to-berry' }: { children: React.ReactNode; accent?: string }) {
  return <div className={`absolute inset-0 bg-gradient-to-br ${accent} text-white p-6 pt-12 flex flex-col items-center justify-center text-center`}>{children}</div>;
}

function LoginMockup() {
  return (
    <PhoneFrame accent="from-primary via-primary to-berry">
      <div className="display text-2xl font-extrabold">Sign in to start delivering</div>
      <p className="mt-1 text-xs text-white/85 max-w-[200px]">Enter your registered rider phone number</p>
      <div className="mt-6 w-full rounded-2xl bg-white/15 backdrop-blur p-4 text-left">
        <div className="text-[10px] uppercase tracking-wider text-white/70">Phone number</div>
        <div className="display text-xl font-bold tracking-wider mt-1">+91 ••••• •••••</div>
      </div>
      <span className="mt-4 block w-full rounded-xl bg-white text-primary text-center font-bold text-sm py-3 shadow-lg">
        Send verification code
      </span>
    </PhoneFrame>
  );
}

function OnlineMockup() {
  return (
    <PhoneFrame accent="from-success via-success to-pop">
      <div className="text-[11px] text-white/80 uppercase tracking-wider">Today</div>
      <div className="display text-4xl font-extrabold mt-1">₹0</div>
      <div className="text-xs text-white/85 mt-1">0 deliveries · Ready to start</div>
      <div className="mt-8 w-full rounded-2xl bg-white/15 backdrop-blur p-5 flex items-center justify-between">
        <div>
          <div className="display font-bold text-lg">You&apos;re online</div>
          <div className="text-[11px] text-white/80 flex items-center gap-1.5 mt-0.5">
            <span className="size-2 rounded-full bg-white pulse-soft" /> Receiving delivery requests
          </div>
        </div>
        <div className="w-12 h-7 rounded-full bg-white/30 relative">
          <div className="absolute top-0.5 right-0.5 size-6 rounded-full bg-white shadow" />
        </div>
      </div>
    </PhoneFrame>
  );
}

function AcceptMockup() {
  return (
    <PhoneFrame accent="from-warning via-warning to-primary">
      <div className="text-[11px] uppercase tracking-wider text-white/80">New order ready</div>
      <div className="display text-3xl font-extrabold mt-1">Example</div>
      <div className="text-xs text-white/85 mt-0.5">The amount it pays shows here</div>
      <div className="mt-5 w-full rounded-2xl bg-white/15 backdrop-blur p-4 text-left text-xs space-y-1.5">
        <div className="flex justify-between"><span className="opacity-80">Restaurant</span><span className="font-bold">Example Kitchen</span></div>
        <div className="flex justify-between"><span className="opacity-80">Drop-off area</span><span className="font-bold">Example area</span></div>
        <div className="flex justify-between"><span className="opacity-80">Pickup</span><span className="font-bold">Distance to the restaurant</span></div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 w-full">
        <span className="rounded-xl bg-white/20 text-white text-center text-sm font-semibold py-3">Dismiss</span>
        <span className="rounded-xl bg-white text-warning text-center text-sm font-bold py-3 shadow-lg">View order</span>
      </div>
    </PhoneFrame>
  );
}

function PickupMockup() {
  return (
    <PhoneFrame accent="from-berry via-primary to-warning">
      <div className="text-[11px] uppercase tracking-wider text-white/80">Pickup</div>
      <div className="display text-2xl font-extrabold mt-2 pop-in">Collect the order</div>
      <div className="text-xs text-white/85 mt-2 max-w-[220px]">Check it with the kitchen, then tap I&apos;ve picked up the order.</div>
      <div className="mt-5 w-full rounded-xl bg-white/15 backdrop-blur p-3 text-left text-xs">
        <div className="flex items-center gap-2">
          <div className="size-2 rounded-full bg-warning pulse-soft" />
          <span className="font-semibold">Picking up at Example Kitchen</span>
        </div>
      </div>
    </PhoneFrame>
  );
}

function DeliveredMockup() {
  return (
    <PhoneFrame accent="from-success via-success to-pop">
      <div className="grid size-20 place-items-center rounded-full bg-white/20 backdrop-blur burst">
        <Check className="size-10" />
      </div>
      <div className="display text-2xl font-extrabold mt-4">Delivered!</div>
      <div className="mt-2 text-xs text-white/85">Your earnings have been added</div>
    </PhoneFrame>
  );
}
