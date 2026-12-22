// How much daylight there is right now, 0 (night) to 1 (full day), from the
// local clock. Pure, so the preview and tests can pass any time of day.

export type ThemeChoice = 'classic' | 'cyber' | 'auto';
export const CHOICES: ThemeChoice[] = ['classic', 'cyber', 'auto'];

// ponytail: fixed clock times, not a sunrise calculation. Fort Lauderdale
// sits between 6:30/17:30 in winter and 6:30/20:00 in summer; swap in
// suncalc if the mismatch ever bothers anyone.
const SUNRISE = 6.5;
const SUNSET = 18.5;
const TWILIGHT = 1.0; // hours to go from dark to light and back

export function daylight(d = new Date()): number {
  const h = d.getHours() + d.getMinutes() / 60;
  const up = Math.min(1, Math.max(0, (h - SUNRISE) / TWILIGHT + 0.5));
  const down = Math.min(1, Math.max(0, (SUNSET - h) / TWILIGHT + 0.5));
  return Math.min(up, down);
}

// ponytail: the owner is at the desk by day only, so "auto" splits the working
// day rather than following the sun: classic mornings, cyber from noon.
const SWITCH_HOUR = 12;

/** 'auto' is classic before noon and cyber from noon on. */
export function pickTheme(
  choice: ThemeChoice,
  d = new Date()
): 'classic' | 'cyber' {
  if (choice !== 'auto') return choice;
  return d.getHours() < SWITCH_HOUR ? 'classic' : 'cyber';
}
