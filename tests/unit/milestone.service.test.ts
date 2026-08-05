import { describe, expect, it } from 'vitest';
import { evaluateMilestone } from '../../src/services/milestone.service';

describe('evaluateMilestone', () => {
  const THRESHOLD = 4;

  describe('no prior successful milestone', () => {
    it('ignores appointment numbers below the first-charge threshold', () => {
      expect(evaluateMilestone(0, 1, THRESHOLD)).toBe('IGNORED_BELOW_THRESHOLD');
      expect(evaluateMilestone(0, 3, THRESHOLD)).toBe('IGNORED_BELOW_THRESHOLD');
    });

    it('charges exactly at the first-charge threshold', () => {
      expect(evaluateMilestone(0, 4, THRESHOLD)).toBe('CHARGE');
    });

    it('requires review when the first milestone is skipped', () => {
      expect(evaluateMilestone(0, 5, THRESHOLD)).toBe('REQUIRES_REVIEW');
      expect(evaluateMilestone(0, 6, THRESHOLD)).toBe('REQUIRES_REVIEW');
    });
  });

  describe('with a prior successful milestone', () => {
    it('flags appointment numbers at or below the latest milestone as out of order', () => {
      expect(evaluateMilestone(4, 4, THRESHOLD)).toBe('OUT_OF_ORDER');
      expect(evaluateMilestone(4, 3, THRESHOLD)).toBe('OUT_OF_ORDER');
      expect(evaluateMilestone(4, 1, THRESHOLD)).toBe('OUT_OF_ORDER');
    });

    it('charges the immediate next milestone', () => {
      expect(evaluateMilestone(4, 5, THRESHOLD)).toBe('CHARGE');
      expect(evaluateMilestone(7, 8, THRESHOLD)).toBe('CHARGE');
    });

    it('requires review when a milestone is skipped', () => {
      expect(evaluateMilestone(4, 6, THRESHOLD)).toBe('REQUIRES_REVIEW');
      expect(evaluateMilestone(4, 10, THRESHOLD)).toBe('REQUIRES_REVIEW');
    });
  });
});
