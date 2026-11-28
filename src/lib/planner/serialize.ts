import type { trackGoal } from "./portfolio";

export function serializeTracking(tracking: ReturnType<typeof trackGoal>) {
  return {
    status: tracking.status,
    monthlyRequiredPaise: tracking.monthlyRequiredPaise.toString(),
    behindByPaise: tracking.behindByPaise.toString(),
    progressPercent: tracking.progressPercent,
    completedCycles: tracking.completedCycles,
  };
}
