export const DEFAULT_PUBLISH_TIMEZONE = 'Asia/Ho_Chi_Minh';
export const DAILY_PUBLISH_SLOTS = ['07:00', '10:45', '19:00'] as const;

export interface ScheduledSlot {
  scheduledAtIso: string;
  localDisplay: string;
  timezone: string;
}

/**
 * Formats a UTC Date into YYYY-MM-DD HH:mm in Asia/Ho_Chi_Minh (UTC+7).
 */
export function formatInHoChiMinh(date: Date): {
  dateStr: string;
  timeStr: string;
  display: string;
} {
  // Asia/Ho_Chi_Minh is fixed UTC+07:00 with no DST
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const min = String(shifted.getUTCMinutes()).padStart(2, '0');
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    timeStr: `${hh}:${min}`,
    display: `${yyyy}-${mm}-${dd} ${hh}:${min} (Asia/Ho_Chi_Minh)`,
  };
}

/**
 * Computes the earliest future unoccupied publishing slot in FIFO order.
 * Daily slots: 07:00, 10:45, 19:00 (Asia/Ho_Chi_Minh).
 */
export function computeNextAvailableSlot(
  now: Date,
  occupiedSlotsIso: Set<string>,
  timezone = DEFAULT_PUBLISH_TIMEZONE,
  minLeadMinutes = 11,
): ScheduledSlot {
  if (timezone !== DEFAULT_PUBLISH_TIMEZONE) {
    throw new Error(`Unsupported publish timezone "${timezone}". Only ${DEFAULT_PUBLISH_TIMEZONE} is supported.`);
  }

  const minEligibleMs = now.getTime() + minLeadMinutes * 60 * 1000;
  // Start from today's date in Asia/Ho_Chi_Minh
  const baseShifted = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const startUtcMidnight = Date.UTC(
    baseShifted.getUTCFullYear(),
    baseShifted.getUTCMonth(),
    baseShifted.getUTCDate(),
  );

  for (let dayOffset = 0; dayOffset < 29; dayOffset++) {
    const dayDate = new Date(startUtcMidnight + dayOffset * 86_400_000);
    const yyyy = dayDate.getUTCFullYear();
    const mm = String(dayDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dayDate.getUTCDate()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;

    for (const slot of DAILY_PUBLISH_SLOTS) {
      const slotDate = new Date(`${dateStr}T${slot}:00+07:00`);
      const slotIso = slotDate.toISOString();

      if (slotDate.getTime() < minEligibleMs) {
        continue; // Skip passed slots or slots within Meta's 10-minute minimum lead time
      }
      if (occupiedSlotsIso.has(slotIso)) {
        continue; // Never assign two videos to the same slot
      }

      return {
        scheduledAtIso: slotIso,
        localDisplay: `${dateStr} ${slot} (${timezone})`,
        timezone,
      };
    }
  }

  throw new Error('No available publishing slot found within Meta 29-day scheduling window');
}
