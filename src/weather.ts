// Weather from the US National Weather Service. Copied from flexbar-deskinfo
// so both plugins agree on the source; only `skyFor` is new.
//
// api.weather.gov is free, needs no key and no signup, and returns conditions
// already in plain English ("Showers And Thunderstorms") rather than codes to
// decode. It is US-only, which is fine here.
//
// Two endpoints: /points/{lat},{lon} resolves a coordinate to a forecast URL,
// and that URL returns the hourly forecast. The first result never changes for
// a fixed location, so it is fetched once and kept.

/**
 * Fort Lauderdale. NWS resolves this to the MFL office grid.
 *
 * ponytail: hardcoded, not configurable. A config surface means a Vue panel,
 * manifest data fields and locale strings for a value that changes when you
 * move house. Change the constant if that happens.
 */
const LOCATION = { lat: 26.1224, lon: -80.1373 };

/** NWS blocks requests without one and asks that it identify the app. */
const USER_AGENT =
  'flexbar-fish-tank (https://github.com/Fengyu-Xu-99/flexbar-fish-tank)';

export type Weather = {
  /** Already in `unit`, no conversion applied. */
  temperature: number;
  unit: string;
  /** Plain English, straight from NWS. */
  conditions: string;
  windSpeed: string;
  windDirection: string;
  /** Percent, or null when NWS omits it. */
  precipChance: number | null;
  isDaytime: boolean;
  city: string;
};

/* ------------------------------------------------------------------ pure */

/** NWS wraps some values as `{ unitCode, value }`, and `value` can be null. */
function unwrap(field: unknown): number | null {
  if (typeof field === 'number') return field;
  const value = (field as { value?: unknown })?.value;
  return typeof value === 'number' ? value : null;
}

/**
 * Shape an hourly-forecast period into a Weather, or null if it is unusable.
 * Split out from the fetching so every field quirk is testable offline.
 */
export function parseForecast(period: unknown, city: string): Weather | null {
  const p = period as Record<string, unknown> | null;
  if (!p || typeof p.temperature !== 'number') return null;

  return {
    temperature: p.temperature,
    unit: typeof p.temperatureUnit === 'string' ? p.temperatureUnit : 'F',
    conditions: typeof p.shortForecast === 'string' ? p.shortForecast : '',
    windSpeed: typeof p.windSpeed === 'string' ? p.windSpeed : '',
    windDirection: typeof p.windDirection === 'string' ? p.windDirection : '',
    precipChance: unwrap(p.probabilityOfPrecipitation),
    isDaytime: p.isDaytime !== false,
    city,
  };
}

/**
 * A weather glyph for a forecast string.
 *
 * Ordered most specific first, because NWS phrases stack: "Showers And
 * Thunderstorms" must read as a storm, not as rain, and "Slight Chance Light
 * Rain" must not match "Clear" on the word "Cle"... there isn't one, but the
 * ordering is what keeps that class of bug away.
 *
 * Plain glyphs rather than emoji: emoji render at inconsistent widths and
 * baselines in @napi-rs/canvas, which wrecks a 60px layout.
 */
export function glyphFor(conditions: string, isDaytime: boolean): string {
  const c = conditions.toLowerCase();
  // U+03DF, not U+26A1 (⚡). The obvious lightning bolt is absent from every
  // font @napi-rs/canvas enumerates here and renders as a tofu box; this one
  // is a Greek koppa that happens to draw as a solid bolt. Verified by
  // rendering candidates and looking, which is the only reliable test.
  if (c.includes('thunder')) return 'ϟ';
  if (c.includes('snow') || c.includes('sleet') || c.includes('ice'))
    return '❄';
  if (c.includes('rain') || c.includes('shower') || c.includes('drizzle'))
    return '☂';
  if (c.includes('fog') || c.includes('haze') || c.includes('smoke'))
    return '≈';
  if (c.includes('cloud') || c.includes('overcast')) return '☁';
  if (c.includes('clear') || c.includes('sunny') || c.includes('fair')) {
    return isDaytime ? '☀' : '☾';
  }
  return '·';
}

/**
 * The second line: wind, and rain chance when it is worth saying.
 *
 * Below 20% is noise in Florida, where a trivial chance is the default state
 * and printing it every hour trains you to ignore the line.
 */
export function detailLine(w: Weather): string {
  const parts: string[] = [];
  if (w.windSpeed)
    parts.push(
      `wind ${w.windSpeed}${w.windDirection ? ` ${w.windDirection}` : ''}`
    );
  if (w.precipChance !== null && w.precipChance >= 20)
    parts.push(`${w.precipChance}% rain`);
  if (w.city) parts.push(w.city);
  return parts.join(' · ');
}

export type Sky = 'clear' | 'cloud' | 'rain' | 'storm' | 'snow';

/** What the tank's surface should do for a forecast string. */
export function skyFor(conditions: string): Sky {
  const c = conditions.toLowerCase();
  if (c.includes('thunder')) return 'storm';
  if (c.includes('snow') || c.includes('sleet') || c.includes('ice'))
    return 'snow';
  if (c.includes('rain') || c.includes('shower') || c.includes('drizzle'))
    return 'rain';
  if (c.includes('cloud') || c.includes('overcast') || c.includes('fog'))
    return 'cloud';
  return 'clear';
}

/* ------------------------------------------------------------------- i/o */

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

type Point = { hourlyUrl: string; city: string };
let point: Point | null = null;

/** Resolve the coordinate to a forecast URL. Fixed per location, so cached. */
async function resolvePoint(): Promise<Point> {
  if (point) return point;
  const body = (await getJson(
    `https://api.weather.gov/points/${LOCATION.lat},${LOCATION.lon}`
  )) as {
    properties?: {
      forecastHourly?: string;
      relativeLocation?: { properties?: { city?: string } };
    };
  };
  const hourlyUrl = body?.properties?.forecastHourly;
  if (!hourlyUrl) throw new Error('no forecastHourly in points response');
  point = {
    hourlyUrl,
    city: body.properties?.relativeLocation?.properties?.city ?? '',
  };
  return point;
}

/** Current conditions, or throw. NWS updates hourly; do not poll faster. */
export async function fetchWeather(): Promise<Weather> {
  const { hourlyUrl, city } = await resolvePoint();
  const body = (await getJson(hourlyUrl)) as {
    properties?: { periods?: unknown[] };
  };
  const current = body?.properties?.periods?.[0];
  const weather = parseForecast(current, city);
  if (!weather) throw new Error('no usable period in hourly forecast');
  return weather;
}
