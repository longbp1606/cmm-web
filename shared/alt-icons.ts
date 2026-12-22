/* Icons a tab of the Alternative page can show on its checkpoint in the progress bar. The server keeps only these names. */
export const ALT_ICONS = [
  ['star', 'Star'], ['house', 'Home'], ['rocket', 'Start'], ['info', 'Info'], ['users', 'People'], ['ticket', 'Ticket'],
  ['pen', 'Form'], ['calendar', 'Calendar'], ['clock', 'Time'], ['location', 'Place'], ['images', 'Pictures'], ['camera', 'Camera'],
  ['music', 'Music'], ['microphone', 'Stage'], ['gift', 'Gift'], ['heart', 'Heart'], ['utensils', 'Food'], ['question', 'Questions'],
  ['envelope', 'Contact'], ['flag', 'Finish']
] as const;
export type AltIcon = (typeof ALT_ICONS)[number][0];
export const ALT_ICON_NAMES: readonly string[] = ALT_ICONS.map(([n]) => n);
export const isAltIcon = (v: unknown): v is AltIcon => typeof v === 'string' && ALT_ICON_NAMES.includes(v);

/** The icon a tab shows when none is picked: a guess from its name, or a star. */
const GUESSES: [RegExp, AltIcon][] = [
  [/home|welcome/, 'house'], [/start|begin|intro|depart/, 'rocket'], [/about|info|detail/, 'info'],
  [/guest|people|talent|cast|member|team|host/, 'users'], [/regist|sign.?up|form|join|apply/, 'pen'], [/ticket|price|pass/, 'ticket'],
  [/schedul|timeline|agenda|program|calendar|date/, 'calendar'], [/time|countdown/, 'clock'], [/venue|map|location|place|where|access/, 'location'],
  [/galler|photo|art|picture|image/, 'images'], [/music|song|concert|live|setlist/, 'music'], [/stage|talk|panel|speak/, 'microphone'],
  [/faq|question|help/, 'question'], [/contact|mail|message/, 'envelope'], [/food|menu|drink|cafe/, 'utensils'],
  [/gift|merch|shop|goods|store/, 'gift'], [/end|finish|thank|bye|credit/, 'flag'], [/love|fan|support/, 'heart']
];
export function altIconFor(tab: { icon?: string; label: string }): AltIcon {
  if (isAltIcon(tab.icon)) return tab.icon;
  const l = (tab.label || '').toLowerCase();
  for (const [re, icon] of GUESSES) if (re.test(l)) return icon;
  return 'star';
}
