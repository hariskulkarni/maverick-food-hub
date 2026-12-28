/** Who holds the money for an order decides whether Flavrly pays it out. Wrong here means paying a restaurant twice. */
import { describe, expect, it } from 'vitest';
import { collectionOf } from '@/server/settlement';

const pay = (over: object = {}) => ({
  providerName: 'razorpay', status: 'CAPTURED', credentialOwnerId: 'platform' as string | null, extraCapturedAt: null as Date | null,
  gatewayFeePaise: null as number | null, gatewayTaxPaise: null as number | null, ...over,
});

describe('collectionOf', () => {
  it.each(['razorpay', 'phonepe'])('%s: own keys are direct, platform keys are not, no owner needs a check', (providerName) => {
    expect(collectionOf([pay({ providerName, credentialOwnerId: 'r1' })])).toMatchObject({ directToMerchant: true });
    expect(collectionOf([pay({ providerName })])).toMatchObject({ directToMerchant: false });
    expect(collectionOf([pay({ providerName, credentialOwnerId: null })])).toMatchObject({ ownerUnknown: true });
  });

  it('a mix of accounts needs a check', () => {
    expect(collectionOf([pay(), pay({ credentialOwnerId: 'r1' })])).toMatchObject({ ownerUnknown: true });
  });

  it('ignores failed attempts and extra captures, whoever took them', () => {
    const rest = [pay({ status: 'FAILED', credentialOwnerId: null }), pay({ status: 'PENDING', credentialOwnerId: 'r1' }), pay({ credentialOwnerId: 'r1', extraCapturedAt: new Date() })];
    expect(collectionOf([pay(), ...rest])).toEqual({ directToMerchant: false, gatewayFee: null });
  });

  it('cash and direct UPI are untouched', () => {
    expect(collectionOf([pay({ providerName: null, credentialOwnerId: null })])).toEqual({ directToMerchant: false, gatewayFee: null });
    expect(collectionOf([pay({ providerName: 'youpi', credentialOwnerId: null })])).toEqual({ directToMerchant: true });
  });

  it('uses the real fee in rupees when it is stored', () => {
    expect(collectionOf([pay({ gatewayFeePaise: 708, gatewayTaxPaise: 108 })]).gatewayFee).toEqual({ fee: 7.08, tax: 1.08 });
  });
});
