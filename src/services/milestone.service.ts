import type { MilestoneDecision } from '../types/milestone.types';

// Pure decision function — no I/O, easy to reason about and unit test in isolation.
//
// Rules:
//  - No prior successful charge (latestSuccessfulMilestone === 0):
//      appointmentNumber < firstChargeThreshold  -> IGNORED_BELOW_THRESHOLD (not chargeable yet)
//      appointmentNumber === firstChargeThreshold -> CHARGE
//      appointmentNumber > firstChargeThreshold  -> REQUIRES_REVIEW (skipped the first milestone)
//  - Prior successful charge exists:
//      appointmentNumber <= latestSuccessfulMilestone       -> OUT_OF_ORDER
//      appointmentNumber === latestSuccessfulMilestone + 1  -> CHARGE
//      appointmentNumber > latestSuccessfulMilestone + 1    -> REQUIRES_REVIEW
export function evaluateMilestone(
  latestSuccessfulMilestone: number,
  appointmentNumber: number,
  firstChargeThreshold: number,
): MilestoneDecision {
  if (latestSuccessfulMilestone === 0) {
    if (appointmentNumber < firstChargeThreshold) return 'IGNORED_BELOW_THRESHOLD';
    if (appointmentNumber === firstChargeThreshold) return 'CHARGE';
    return 'REQUIRES_REVIEW';
  }

  if (appointmentNumber <= latestSuccessfulMilestone) return 'OUT_OF_ORDER';
  if (appointmentNumber === latestSuccessfulMilestone + 1) return 'CHARGE';
  return 'REQUIRES_REVIEW';
}
