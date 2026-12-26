/** Total for booking that whole stretch (half an hour €20, one hour €35…). */
export type DurationPrice = { minutes: number; cents: number };
/** Price per person per hour depending on how many play. */
export type GroupPrice = { players: number; cents: number };

/** A time band: fixed price per slot, or a table by duration, by players, or both. */
export type PriceRule = {
  resourceId: string; weekdays: number[] | null; fromMin: number; toMin: number;
  centsPerSlot: number | null; durations: DurationPrice[] | null; groups: GroupPrice[] | null;
};

/** `perPlayer`: the simulator's fixed price is charged per head. */
export type Booked = { slotMinutes: number; players: number; perPlayer: boolean };

/** The band for a slot. One for specific days beats a general one. null = cannot be booked. */
export function findRule(rules: PriceRule[], resourceId: string, weekday: number, startMin: number): PriceRule | null {
  const match = rules.filter(
    (r) => r.resourceId === resourceId && startMin >= r.fromMin && startMin < r.toMin && (!r.weekdays || r.weekdays.includes(weekday)),
  );
  return match.find((r) => r.weekdays) ?? match[0] ?? null;
}

/** The cheapest mix of durations in the table adding up to exactly that time. */
function cheapest(table: DurationPrice[], minutes: number) {
  const best = [0];
  for (let t = 1; t <= minutes; t++) best[t] = Math.min(...table.map((d) => (d.minutes <= t ? best[t - d.minutes] + d.cents : Infinity)));
  return Number.isFinite(best[minutes]) ? best[minutes] : null;
}

/** What the whole booking would cost if all of it fell in this band. */
function wholeCents(rule: PriceRule, slots: number, { slotMinutes, players, perPlayer }: Booked): number | null {
  const minutes = slots * slotMinutes;
  // With both tables, the duration one is for solo players
  if (rule.groups && (players > 1 || !rule.durations)) {
    // More players than in the table: they pay the last per-person price
    const tier = rule.groups.filter((g) => g.players <= players).sort((a, b) => b.players - a.players)[0];
    return tier ? (tier.cents * players * minutes) / 60 : null;
  }
  if (rule.durations) return cheapest(rule.durations, minutes);
  return rule.centsPerSlot === null ? null : rule.centsPerSlot * slots * (perPlayer ? players : 1);
}

/**
 * What each slot adds to the total (`rules` = the band of each). If the booking spans two bands,
 * each adds its proportional share. null = some slot has no price.
 */
export function slotShares(rules: (PriceRule | null)[], booked: Booked): number[] | null {
  const shares: number[] = [];
  for (const rule of rules) {
    const cents = rule && wholeCents(rule, rules.length, booked);
    if (cents === null) return null;
    shares.push(cents / rules.length);
  }
  return shares;
}

export function bookingCents(rules: (PriceRule | null)[], booked: Booked): number | null {
  const shares = slotShares(rules, booked);
  return shares && Math.round(shares.reduce((sum, s) => sum + s, 0));
}
