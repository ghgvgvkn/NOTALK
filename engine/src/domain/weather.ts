// What-to-wear advice — plain words + an icon, from today's weather.
// The founder's spec: "today is 18 — warm, wear something not heavy" /
// "today it's very hot — wear something light". Today only, never tomorrow.

export type WeatherCondition = 'clear' | 'clear_night' | 'cloudy' | 'rain' | 'wind' | 'snow';
export type OutfitIcon = 'tshirt' | 'shirt' | 'light_jacket' | 'jacket' | 'coat' | 'umbrella';

export interface OutfitAdvice {
  tempC: number;
  icon: OutfitIcon;
  headline: string;   // "Warm today — 18°"
  advice: string;     // "A T-shirt is enough — don't carry anything heavy."
  umbrella: boolean;
}

export function outfitAdvice(tempC: number, condition: WeatherCondition = 'clear'): OutfitAdvice {
  let icon: OutfitIcon;
  let headline: string;
  let advice: string;
  const t = Math.round(tempC);

  if (t >= 32) {
    icon = 'tshirt';
    headline = `Very hot today — ${t}°`;
    advice = 'Wear something light and breathable — and carry water.';
  } else if (t >= 24) {
    icon = 'tshirt';
    headline = `Hot today — ${t}°`;
    advice = 'A T-shirt is all you need. Nothing heavy.';
  } else if (t >= 17) {
    icon = 'shirt';
    headline = `Warm today — ${t}°`;
    advice = 'A T-shirt or a light shirt is enough — don\'t carry anything heavy.';
  } else if (t >= 10) {
    icon = 'light_jacket';
    headline = `Cool today — ${t}°`;
    advice = 'Take a light jacket so you don\'t feel cold.';
  } else if (t >= 3) {
    icon = 'jacket';
    headline = `Cold today — ${t}°`;
    advice = 'Wear a jacket — something warm before you head out.';
  } else {
    icon = 'coat';
    headline = `Very cold today — ${t}°`;
    advice = 'Heavy coat weather — bundle up properly.';
  }

  const umbrella = condition === 'rain' || condition === 'snow';
  if (umbrella) {
    advice += condition === 'rain' ? ' It may rain — take an umbrella.' : ' Snow is possible — waterproof shoes help.';
  }
  return { tempC: t, icon, headline, advice, umbrella };
}
