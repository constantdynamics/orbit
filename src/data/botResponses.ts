export type BotTask = {
  icon: string;
  name: string;
  time: string;
  reason: string;
};

export type BotResponse = {
  text: string;
  tasks?: BotTask[];
  checklist?: string[];
  suggestions?: string[];
  followUp?: string;
};

function getTimeGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Goedemorgen!";
  if (h < 18) return "Goedemiddag!";
  return "Goedenavond!";
}

function getTasksForTime(hours: number): BotTask[] {
  if (hours <= 1)
    return [
      { icon: "\u{1F4E7}", name: "E-mails beantwoorden", time: "30 min", reason: "Snel af te handelen" },
      { icon: "\u{1F9F9}", name: "Kamer opruimen", time: "30 min", reason: "Geeft rust in je hoofd" },
      { icon: "\u{1F4D6}", name: "Lezen", time: "45 min", reason: "Je leesstreak staat op 5 dagen" },
    ];
  if (hours <= 3)
    return [
      { icon: "\u{1F3CB}", name: "Naar de gym", time: "1.5 uur", reason: "Je hebt 2 dagen niet gesport" },
      { icon: "\u{1F4CB}", name: "Administratie", time: "2 uur", reason: "Stapelt zich anders op" },
      { icon: "\u{1F9F9}", name: "Grote schoonmaak", time: "1.5 uur", reason: "Weekend is ideaal hiervoor" },
      { icon: "\u{1F373}", name: "Meal preppen", time: "2 uur", reason: "Bespaart doordeweeks tijd" },
    ];
  return [
    { icon: "\u{1F3CB}", name: "Sporten + recovery", time: "2 uur", reason: "Volledige workout mogelijk" },
    { icon: "\u{1F4BB}", name: "Side project werken", time: "3 uur", reason: "Deep focus sessie" },
    { icon: "\u{1F3E0}", name: "Huis op orde brengen", time: "3 uur", reason: "Alles in één keer aanpakken" },
    { icon: "\u{1F4DA}", name: "Cursus volgen", time: "2 uur", reason: "Investeer in jezelf" },
    { icon: "\u{1F91D}", name: "Sociaal: vriend(in) zien", time: "Flexibel", reason: "Sociale connectie is belangrijk" },
  ];
}

export function detectIntent(msg: string): string {
  const m = msg.toLowerCase().trim();
  if (/^(hoi|hey|hallo|hi|yo|goedemorgen|goedemiddag|goedenavond)/.test(m)) return "greeting";
  if (/(\d+)\s*(uur|u)\s*(vrij|tijd|over|beschikbaar)/.test(m) || /(vrij|tijd|beschikbaar).*?(\d+)\s*(uur|u)/.test(m)) return "time_free";
  if (/geen\s*(zin|motivatie|energie)|moe|uitgeput|lazy|lui/.test(m)) return "no_motivation";
  if (/sport|gym|workout|hardlopen|fitness|bewegen|trainen/.test(m)) return "exercise";
  if (/plan|organiseer|structuur|schema|indelen/.test(m)) return "planning";
  if (/goed|prima|lekker|super|top|geweldig/.test(m) && m.length < 30) return "good";
  if (/moe|slecht|bah|niet\s*lekker|down/.test(m) && m.length < 30) return "tired";
  return "default";
}

function extractHours(msg: string): number {
  const match = msg.match(/(\d+)\s*(uur|u)/i);
  return match ? parseInt(match[1]) : 2;
}

export function getBotResponse(msg: string): BotResponse {
  const intent = detectIntent(msg);

  switch (intent) {
    case "greeting":
      return {
        text: `Hoi! Fijn dat je er bent. ${getTimeGreeting()} Hoe gaat het met je vandaag?`,
        suggestions: ["Goed!", "Beetje moe", "Vol energie", "Druk gehad"],
      };

    case "time_free":
      return {
        text: `${extractHours(msg)} uur vrij, mooi! Op basis van je energieniveau en wat er open staat, zijn dit mijn suggesties:`,
        tasks: getTasksForTime(extractHours(msg)),
      };

    case "no_motivation":
      return {
        text: "Helemaal oké, we hoeven niet productief te zijn. Soms is rust ook belangrijk. Hier zijn wat lichte opties:",
        tasks: [
          { icon: "\u{1F3B5}", name: "Muziek luisteren", time: "Vrij", reason: "Ontspanning zonder druk" },
          { icon: "\u{1F4FA}", name: "Serie kijken", time: "45 min", reason: "Soms heb je dat nodig" },
          { icon: "\u{1F6B6}", name: "Korte wandeling", time: "15 min", reason: "Frisse lucht werkt vaak verrassend goed" },
          { icon: "\u{1F9D8}", name: "Stretchen", time: "10 min", reason: "Licht maar goed voor je" },
        ],
      };

    case "exercise":
      return {
        text: "Super dat je wilt sporten! Je laatste workout was 2 dagen geleden. Hier is een checklist:",
        checklist: [
          "Sportkleren pakken",
          "Handdoek inpakken",
          "Waterfles vullen",
          "Oortjes opladen checken",
          "Pre-workout snack (banaan)",
        ],
        followUp: "Wil je dat ik een timer zet voor vertrek over 30 minuten?",
      };

    case "planning":
      return {
        text: "Laten we je dag plannen! Ik zie dat deze dingen nog open staan:",
        tasks: [
          { icon: "\u{1F4E7}", name: "E-mails beantwoorden", time: "30 min", reason: "5 onbeantwoorde mails" },
          { icon: "\u{1F6D2}", name: "Boodschappen doen", time: "45 min", reason: "Koelkast bijna leeg" },
          { icon: "\u{1F4B0}", name: "Administratie", time: "1 uur", reason: "Factuur moet deze week" },
          { icon: "\u{1F9F9}", name: "Opruimen", time: "30 min", reason: "Geeft rust voor de week" },
        ],
        followUp: "Welke wil je als eerste aanpakken?",
      };

    case "good":
      return {
        text: "Fijn om te horen! Met een goed gevoel kun je veel bereiken. Wil je iets productiefs doen, of geniet je liever van je goede humeur?",
        suggestions: ["Iets productiefs", "Even chillen", "Sport!"],
      };

    case "tired":
      return {
        text: "Dat snap ik. Op die momenten is het belangrijk om niet teveel van jezelf te vragen. Wat zou je helpen denk je?",
        suggestions: ["Korte powernap", "Wandeling", "Even niks doen", "Lichte taak"],
      };

    default: {
      const responses = [
        "Goed dat je dat deelt! Hoe kan ik je hierbij helpen?",
        "Ik begrijp het. Zullen we samen een plan maken?",
        "Laten we kijken wat we hier mee kunnen doen.",
        "Ik denk even met je mee. Heb je specifieke voorkeuren?",
      ];
      return { text: responses[Math.floor(Math.random() * responses.length)] };
    }
  }
}
