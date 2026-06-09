import { dayIndexMonday, deriveTimeOfDay } from "../time";
import type { EnergyLevel, Mood, UserContext, WeatherSnapshot } from "../types";

export function buildUserContext(p: {
  availableMinutes: number;
  energy: EnergyLevel;
  mood: Mood;
  weather?: WeatherSnapshot;
  now?: Date;
}): UserContext {
  const now = p.now ?? new Date();
  return {
    now: now.toISOString(),
    availableMinutes: p.availableMinutes,
    timeOfDay: deriveTimeOfDay(now),
    dayOfWeek: dayIndexMonday(now),
    energy: p.energy,
    mood: p.mood,
    weather: p.weather,
  };
}
