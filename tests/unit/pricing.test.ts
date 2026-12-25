import { describe, expect, it } from 'vitest';
import {
  computeDiscount,
  computeOrderPricing,
  computeShippingCost,
  type PricingSettingsLike,
} from '../../api/_lib/pricing';

const DULZARA_SETTINGS: PricingSettingsLike = {
  freeShippingThreshold: 90000,
  standardShippingCost: 10000,
  barranquillaShippingCost: 10000,
  soledadShippingCost: 15000,
};

describe('shared pricing engine (COP)', () => {
  describe('computeShippingCost parity with legacy computeShippingCostServer', () => {
    it('charges 10.000 in Barranquilla and 15.000 in Soledad below threshold', () => {
      expect(computeShippingCost(DULZARA_SETTINGS, 'Barranquilla', 50000)).toBe(10000);
      expect(computeShippingCost(DULZARA_SETTINGS, 'barranquilla ', 50000)).toBe(10000);
      expect(computeShippingCost(DULZARA_SETTINGS, 'Soledad', 50000)).toBe(15000);
      expect(computeShippingCost(DULZARA_SETTINGS, '  SOLEDAD ', 89999)).toBe(15000);
    });

    it('unlocks free shipping at and above threshold', () => {
      expect(computeShippingCost(DULZARA_SETTINGS, 'Barranquilla', 90000)).toBe(0);
      expect(computeShippingCost(DULZARA_SETTINGS, 'Soledad', 90000)).toBe(0);
      expect(computeShippingCost(DULZARA_SETTINGS, 'Soledad', 150000)).toBe(0);
    });

    it('falls back to standardShippingCost or defaults (80000 / 10000) when settings are partial or null', () => {
      expect(computeShippingCost(null, 'Barranquilla', 79999)).toBe(10000);
      expect(computeShippingCost(null, 'Barranquilla', 80000)).toBe(0);
      expect(computeShippingCost({ freeShippingThreshold: 120000, standardShippingCost: 12000 }, 'Soledad', 50000)).toBe(12000);
      expect(computeShippingCost({ freeShippingThreshold: 120000, standardShippingCost: 12000 }, 'Puerto Colombia', 50000)).toBe(12000);
    });
  });

  describe('computeDiscount', () => {
    it('floors percent discounts to integer peso', () => {
      expect(computeDiscount({ kind: 'coupon', type: 'percent', value: 15 }, 33333)).toBe(4999);
      expect(computeDiscount({ kind: 'coupon', type: 'percent', value: 10 }, 50000)).toBe(5000);
    });

    it('caps fixed discounts at subtotal', () => {
      expect(computeDiscount({ kind: 'coupon', type: 'fixed', value: 15000 }, 50000)).toBe(15000);
      expect(computeDiscount({ kind: 'coupon', type: 'fixed', value: 80000 }, 50000)).toBe(50000);
    });

    it('returns 0 monetary discount for free_shipping coupons', () => {
      expect(computeDiscount({ kind: 'coupon', type: 'free_shipping', value: 0 }, 50000)).toBe(0);
    });

    it('returns 0 when subtotal is below minSubtotal', () => {
      expect(
        computeDiscount({ kind: 'coupon', type: 'percent', value: 20, minSubtotal: 60000 }, 50000)
      ).toBe(0);
    });
  });

  describe('computeOrderPricing', () => {
    it('evaluates free-shipping threshold on subtotal minus discount (merchandiseNet)', () => {
      // Subtotal 95.000 >= 90.000, but 10% coupon drops merchandiseNet to 85.500 -> shipping applies!
      const res = computeOrderPricing({
        subtotal: 95000,
        city: 'Barranquilla',
        settings: DULZARA_SETTINGS,
        coupon: { kind: 'coupon', code: 'DULZA10', type: 'percent', value: 10 },
      });
      expect(res.discount).toBe(9500);
      expect(res.merchandiseNet).toBe(85500);
      expect(res.qualifiesFreeShipping).toBe(false);
      expect(res.freeShippingRemaining).toBe(4500);
      expect(res.shippingCost).toBe(10000);
      expect(res.total).toBe(95500);
    });

    it('grants free shipping when merchandiseNet still meets threshold after discount', () => {
      const res = computeOrderPricing({
        subtotal: 100000,
        city: 'Soledad',
        settings: DULZARA_SETTINGS,
        coupon: { kind: 'coupon', code: 'MENOS10K', type: 'fixed', value: 10000 },
      });
      expect(res.discount).toBe(10000);
      expect(res.merchandiseNet).toBe(90000);
      expect(res.qualifiesFreeShipping).toBe(true);
      expect(res.freeShippingRemaining).toBe(0);
      expect(res.shippingCost).toBe(0);
      expect(res.total).toBe(90000);
    });

    it('zeroes shipping for free_shipping coupon even below threshold', () => {
      const res = computeOrderPricing({
        subtotal: 40000,
        city: 'Soledad',
        settings: DULZARA_SETTINGS,
        coupon: { kind: 'coupon', code: 'ENVIOGRATIS', type: 'free_shipping', value: 0 },
      });
      expect(res.discount).toBe(0);
      expect(res.shippingCost).toBe(0);
      expect(res.qualifiesFreeShipping).toBe(true);
      expect(res.freeShippingByCoupon).toBe(true);
      expect(res.total).toBe(40000);
    });

    it('reports remaining minSubtotal when coupon minimum is not yet met', () => {
      const res = computeOrderPricing({
        subtotal: 45000,
        city: 'Barranquilla',
        settings: DULZARA_SETTINGS,
        coupon: { kind: 'coupon', code: 'VIP15', type: 'percent', value: 15, minSubtotal: 60000 },
      });
      expect(res.couponApplied).toBe(false);
      expect(res.couponMinSubtotalRemaining).toBe(15000);
      expect(res.discount).toBe(0);
      expect(res.shippingCost).toBe(10000);
      expect(res.total).toBe(55000);
    });
  });
});
