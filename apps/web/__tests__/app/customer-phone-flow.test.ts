import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { CustomerPhoneFlow } from '@/components/auth/customer/customer-phone-flow';

const nothing = () => {};
const render = (props: Partial<ComponentProps<typeof CustomerPhoneFlow>>) => renderToStaticMarkup(createElement(CustomerPhoneFlow, {
  step: 'otp', phone: '+919876543210', onPhoneChange: nothing, code: '', onCodeChange: nothing, busy: false, error: null, devCode: null,
  resendIn: 0, onSendOtp: nothing, onVerify: nothing, onResend: nothing, onChangeNumber: nothing, onWhatsApp: nothing, ...props,
}));

it('offers WhatsApp once the wait is over, only when it is available, and says where the code went', () => {
  expect(render({ whatsapp: 'available' })).toContain('Get code on WhatsApp');
  expect(render({ whatsapp: 'available' })).toContain('Sent by SMS');
  expect(render({ whatsapp: 'available', resendIn: 20 })).not.toContain('Get code on WhatsApp');
  expect(render({})).not.toContain('Get code on WhatsApp');
  expect(render({ whatsapp: 'sent' })).toContain('Sent on WhatsApp');
});
