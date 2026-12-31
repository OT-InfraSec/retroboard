/** Pastel colour a column is shown in; the web app maps each to a CSS token. */
export type Tone = "red" | "green" | "blue" | "yellow" | "purple" | "teal";

export const TONES: readonly Tone[] = ["red", "green", "blue", "yellow", "purple", "teal"];

export interface Template {
  id: string;
  name: string;
  columns: string[];
  /** One tone per column, chosen to match the column's meaning. */
  tones: Tone[];
  /** One prompt per column, shown under its title. */
  hints: string[];
}

export const TEMPLATES: readonly Template[] = [
  {
    id: "start-stop-continue",
    name: "Start / Stop / Continue",
    columns: ["Start", "Stop", "Continue"],
    tones: ["green", "red", "blue"],
    hints: [
      "What should we begin doing?",
      "What should we quit doing?",
      "What works and should stay?",
    ],
  },
  {
    id: "went-well",
    name: "Went Well / To Improve / Action Ideas",
    columns: ["Went Well", "To Improve", "Action Ideas"],
    tones: ["green", "yellow", "blue"],
    hints: [
      "What are you happy about?",
      "What could have gone better?",
      "What will we do about it?",
    ],
  },
  {
    id: "mad-sad-glad",
    name: "Mad / Sad / Glad",
    columns: ["Mad", "Sad", "Glad"],
    tones: ["red", "blue", "green"],
    hints: ["What frustrated or annoyed you?", "What disappointed you?", "What made you happy?"],
  },
  {
    id: "4ls",
    name: "4Ls",
    columns: ["Liked", "Learned", "Lacked", "Longed For"],
    tones: ["green", "blue", "red", "purple"],
    hints: [
      "What did you enjoy?",
      "What did you discover?",
      "What was missing?",
      "What do you wish we had?",
    ],
  },
  {
    id: "sailboat",
    name: "Sailboat",
    columns: ["Wind", "Anchor", "Rocks", "Island"],
    tones: ["green", "yellow", "red", "teal"],
    hints: [
      "What pushes us forward?",
      "What slows us down?",
      "What risks lie ahead?",
      "Where do we want to get to?",
    ],
  },
  {
    id: "space-mission",
    name: "Space Mission",
    columns: ["Liftoff", "Space Junk", "Black Hole", "Next Planet"],
    tones: ["green", "yellow", "red", "purple"],
    hints: [
      "What got off the ground?",
      "What's floating around that nobody cleans up?",
      "Where did our time vanish without a trace?",
      "Where do we fly next?",
    ],
  },
  {
    id: "crime-scene",
    name: "Crime Scene",
    columns: ["The Crime", "Usual Suspects", "Hero Witness", "Case Closed"],
    tones: ["red", "yellow", "green", "blue"],
    hints: [
      "What went wrong? Just the facts.",
      "Which causes keep showing up? No people, only things.",
      "Who or what saved the day?",
      "What do we do so it never happens again?",
    ],
  },
  {
    id: "movie-night",
    name: "Movie Night",
    columns: ["Blockbuster", "Plot Twist", "Horror Scene", "Sequel"],
    tones: ["green", "purple", "red", "blue"],
    hints: [
      "The biggest hit of the sprint",
      "What did nobody see coming?",
      "What made you hide behind the sofa?",
      "What deserves a part two?",
    ],
  },
  {
    id: "kitchen-nightmares",
    name: "Kitchen Nightmares",
    columns: ["Chef's Kiss", "Burnt", "Missing Ingredient", "New Recipe"],
    tones: ["green", "red", "yellow", "teal"],
    hints: [
      "What was delicious?",
      "What did we leave on the heat too long?",
      "What would have made it better?",
      "What do we want to try cooking?",
    ],
  },
  {
    id: "weather-report",
    name: "Weather Report",
    columns: ["Sunshine", "Fog", "Thunderstorm", "Forecast"],
    tones: ["yellow", "blue", "red", "teal"],
    hints: [
      "What brightened your day?",
      "What is still unclear?",
      "Where did it crash and rumble?",
      "What do you see coming?",
    ],
  },
  {
    id: "time-capsule",
    name: "Time Capsule",
    columns: ["Keep Forever", "Bury It", "Letter to Future Us"],
    tones: ["green", "red", "purple"],
    hints: [
      "What should future us never lose?",
      "What goes in the ground for good?",
      "What advice do you have for the team in three months?",
    ],
  },
  {
    id: "superlatives",
    name: "Superlatives",
    columns: ["Best Surprise", "Biggest Facepalm", "Unsung Hero", "Wildest Idea"],
    tones: ["green", "red", "purple", "teal"],
    hints: [
      "The nicest thing you didn't expect",
      "We can laugh about it now, right?",
      "Who deserves more applause?",
      "Say the thing that sounds too crazy",
    ],
  },
  {
    id: "three-wishes",
    name: "Three Wishes",
    columns: ["First Wish", "Second Wish", "Third Wish", "The Catch"],
    tones: ["purple", "teal", "blue", "yellow"],
    hints: [
      "One thing to make disappear",
      "One thing to get more of",
      "One thing that would be pure magic",
      "What could stop these from coming true?",
    ],
  },
];

/** Template id that asks for a randomly picked template. */
export const SURPRISE_ID = "surprise";

/** A random template, avoiding the recently used ones. `random` returns [0, 1). */
export function pickSurprise(recentIds: readonly string[], random: () => number): Template {
  const fresh = TEMPLATES.filter((t) => !recentIds.includes(t.id));
  const pool = fresh.length ? fresh : TEMPLATES;
  return pool[Math.floor(random() * pool.length)]!;
}

export const findTemplate = (id: string): Template | undefined =>
  TEMPLATES.find((t) => t.id === id);

function findColumn(name: string): { template: Template; index: number } | undefined {
  const key = name.trim().toLowerCase();
  for (const template of TEMPLATES) {
    const index = template.columns.findIndex((c) => c.toLowerCase() === key);
    if (index >= 0) return { template, index };
  }
  return undefined;
}

/**
 * Tone for a column: the template tone when the name matches a template column
 * (case-insensitive), otherwise cycle through the palette by position.
 */
export function columnTone(name: string, index: number): Tone {
  const match = findColumn(name);
  if (match) return match.template.tones[match.index]!;
  return TONES[((index % TONES.length) + TONES.length) % TONES.length]!;
}

/** Prompt for a column, matched by name like the tone; renaming a column drops it. */
export function columnHint(name: string): string | undefined {
  const match = findColumn(name);
  return match?.template.hints[match.index];
}
