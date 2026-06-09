import type { Trophy, BattlePreset, HabitCategory } from "../types";

export const TROPHIES: Trophy[] = [
  { level: "bronze", name: "Brons", requiredDays: 3, emoji: "🥉" },
  { level: "silver", name: "Zilver", requiredDays: 7, emoji: "🥈" },
  { level: "gold", name: "Goud", requiredDays: 14, emoji: "🥇" },
  { level: "diamond", name: "Diamant", requiredDays: 30, emoji: "💎" },
];

export const MILESTONE_THRESHOLDS = [7, 14, 30, 60, 100, 200, 365];

export const habitCategories: Record<HabitCategory, { label: string; icon: string }> = {
  sport: { label: "Sport", icon: "🏋️" },
  mentaal: { label: "Mentaal", icon: "🧠" },
  gezondheid: { label: "Gezondheid", icon: "💊" },
  productiviteit: { label: "Productiviteit", icon: "📋" },
  sociaal: { label: "Sociaal", icon: "🤝" },
  overig: { label: "Overig", icon: "📌" },
};

export const habitIcons = [
  "🏋️", "📚", "🧘", "💧", "🤸", "🎵", "🍎", "📝", "🚶", "🎯",
  "💻", "🍳", "🌞", "💤", "🧹", "🎨", "📸", "🌍", "❤️", "💊",
];

export const habitColors = [
  "#6c63ff", "#ff6584", "#43e97b", "#00b4d8", "#ffd93d",
  "#f97316", "#a855f7", "#ec4899", "#ef4444", "#10b981",
];

export const BATTLE_PRESETS: BattlePreset[] = [
  { category: "Lichaamshouding", name: "Goede houding", question: "Zit of sta je rechtop?", icon: "🧑‍💻" },
  { category: "Lichaamshouding", name: "Schouders ontspannen", question: "Zijn je schouders ontspannen?", icon: "🧘" },
  { category: "Lichaamshouding", name: "Kaak ontspannen", question: "Is je kaak ontspannen?", icon: "😐" },
  { category: "Lichaamshouding", name: "Rechte rug", question: "Is je rug recht?", icon: "🦴" },
  { category: "Ademhaling", name: "Diep ademen", question: "Adem je diep en rustig?", icon: "🌬️" },
  { category: "Ademhaling", name: "Bewust ademen", question: "Ben je bewust van je ademhaling?", icon: "💨" },
  { category: "Ademhaling", name: "Ontspannen gezicht", question: "Is je gezicht ontspannen?", icon: "😌" },
  { category: "Focus", name: "Bij de taak blijven", question: "Ben je gefocust op je huidige taak?", icon: "🎯" },
  { category: "Focus", name: "Geen afleiding", question: "Laat je je niet afleiden?", icon: "🚫" },
  { category: "Focus", name: "Telefoon weg", question: "Is je telefoon uit zicht?", icon: "📵" },
  { category: "Focus", name: "Geen social media", question: "Zit je niet op social media?", icon: "📱" },
  { category: "Focus", name: "Single-tasking", question: "Doe je maar één ding tegelijk?", icon: "📋" },
  { category: "Mentaal", name: "Positief denken", question: "Zijn je gedachten positief?", icon: "✨" },
  { category: "Mentaal", name: "In het nu", question: "Ben je in het moment?", icon: "🕊️" },
  { category: "Mentaal", name: "Geen piekeren", question: "Pieker je niet?", icon: "🧠" },
  { category: "Mentaal", name: "Aardig voor jezelf", question: "Ben je aardig voor jezelf?", icon: "❤️" },
  { category: "Gezondheid", name: "Water drinken", question: "Heb je recent water gedronken?", icon: "💧" },
  { category: "Gezondheid", name: "Pauze nemen", question: "Neem je genoeg pauzes?", icon: "☕" },
  { category: "Gezondheid", name: "Ogen rusten", question: "Gun je je ogen rust van schermen?", icon: "👁️" },
  { category: "Gezondheid", name: "Bewegen", question: "Heb je recent bewogen?", icon: "🚶" },
  { category: "Sociaal", name: "Actief luisteren", question: "Luister je echt naar anderen?", icon: "👂" },
  { category: "Sociaal", name: "Geduld", question: "Ben je geduldig?", icon: "🕋" },
];
