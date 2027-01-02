'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { usePayNow } from '../../orders/use-pay-now';
import { PaymentStatusCard } from './payment-status-card';
import { watchPayment, type Rail, type StatusUpdate } from './states';

const START: Required<StatusUpdate> = { phase: 'CONFIRMING', slow: false, message: null, canRetry: false };

export function PaymentStatusView({ orderId, rail, orderCode, amount, closed, merchantName }: {
  orderId: string;
  rail: Rail;
  orderCode: string;
  amount: number;
  closed: boolean;
  merchantName: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(START);
  const [round, setRound] = useState(0); // bump to poll again from the start
  const { busy, payNow } = usePayNow(orderId, merchantName);
  const paying = useRef(false);
  paying.current = busy;

  useEffect(() => {
    let leave: ReturnType<typeof setTimeout>;
    const stop = watchPayment({
      orderId,
      rail,
      isPaused: () => paying.current,
      onUpdate: (u) => setStatus((s) => ({ ...s, ...u })),
      onLeave: (ms) => {
        leave = setTimeout(() => router.replace(`/orders/${orderId}`), ms);
      }
    });
    return () => {
      stop();
      clearTimeout(leave);
    };
  }, [orderId, rail, round, router]);

  function restart() {
    setStatus(START);
    setRound((r) => r + 1);
  }

  async function pay() {
    const href = await payNow();
    if (!href) return;
    if (href.startsWith('/checkout/payment-status')) {
      restart();
      router.refresh(); // the new attempt may be on another gateway
    } else {
      router.replace(href);
    }
  }

  return (
    <PaymentStatusCard
      rail={rail}
      orderId={orderId}
      orderCode={orderCode}
      amount={amount}
      closed={closed}
      {...status}
      busy={busy}
      onPay={pay}
      onCheckAgain={restart}
    />
  );
}
