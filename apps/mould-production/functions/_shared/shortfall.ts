// Builds the admin message for an hour that finished below target: what was missed and what to do about it.

const FIXES: { match: RegExp; steps: string[] }[] = [
  { match: /motor|breakdown|machine|maint|hydraulic|electrical|mechanical/i, steps: ["Send maintenance to the machine now and log the fault.", "Check spare parts for this fault and keep them at the line.", "Add this fault to the preventive-maintenance list."] },
  { match: /power|electric supply|grid|voltage/i, steps: ["Confirm with the utility or generator operator when supply is stable.", "Run the generator or move the work to a powered line until it is."] },
  { match: /sand|material|shortage|stock|supply/i, steps: ["Call stores or the supplier and confirm a delivery time.", "Move the crew to another pattern that has material meanwhile."] },
  { match: /pattern|mould|mold|tool|die/i, steps: ["Check the pattern or tooling and repair or swap it.", "Keep a spare pattern ready for the fastest-failing job."] },
  { match: /man|labou?r|absent|worker|operator|shift/i, steps: ["Move a worker from a low-priority job to this line.", "Confirm who covers the next hour and call extra staff if needed."] },
  { match: /change|setup|set-up|changeover/i, steps: ["Prepare the next pattern and material before the current job ends.", "Do changeovers during lunch or break hours."] },
];
const GENERIC = ["Ask the supervisor for the exact cause and note it in the entry.", "Look at the next hour's plan and move extra people to catch up.", "Review the biggest stoppage cause of the last week with maintenance."];

export interface ShortfallInput {
  date: string;
  hourLabel: string;
  moulds: number;
  target: number;
  stop: number;
  cause: string;
  reason: string;
  by: string;
  dayMade: number;
  dayHoursEntered: number;
}

export function solutionsFor(cause: string, reason: string): string[] {
  const text = `${cause} ${reason}`;
  const hit = FIXES.find((f) => f.match.test(text));
  return hit ? hit.steps : GENERIC;
}

export function buildShortfall(i: ShortfallInput) {
  const short = Math.max(0, i.target - i.moulds);
  const pct = i.target > 0 ? Math.round((short / i.target) * 100) : 0;
  const perMin = i.target / 60;
  const stopLoss = Math.min(short, Math.round(i.stop * perMin));
  const daySoFarShort = Math.max(0, i.dayHoursEntered * i.target - i.dayMade);
  const steps = solutionsFor(i.cause, i.reason);
  const subject = `Target missed ${i.hourLabel} on ${i.date}: ${i.moulds} of ${i.target} moulds`;
  const lines = [
    `${i.hourLabel} on ${i.date}: ${i.moulds} moulds made against a target of ${i.target} (${short} short, ${pct}% below).`,
    i.stop > 0 ? `Stoppage: ${i.stop} min (${i.cause || "no cause"}), about ${stopLoss} moulds of the gap.` : "No stoppage was logged, so the gap is a speed or manpower issue.",
    `Reason given: ${i.reason || "none"} (entered by ${i.by}).`,
    `Opportunity missed: ${short} moulds this hour. Running total for the day: ${daySoFarShort} moulds behind over ${i.dayHoursEntered} entered hour(s).`,
    "",
    "Suggested actions, in order:",
    ...steps.map((s, n) => `${n + 1}. ${s}`),
  ];
  return { short, subject, text: lines.join("\n"), whatsapp: `${subject}\n${lines.slice(1, 4).join("\n")}\nFix first: ${steps[0]}` };
}
