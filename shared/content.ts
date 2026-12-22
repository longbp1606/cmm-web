/*
 * The site's content, as stored in data/content.json and served by GET /api/content.
 * The server builds every value through cleanContent(), so the browser can rely on these shapes.
 * Type aliases (not interfaces) are used on purpose: they fit Record<string, unknown>, which the admin's generic form fields need.
 */
import type { Permission, Role } from './accounts';

export type Site = {
  name: string;
  eyebrow: string;
  headline: string;
  lead: string;
  footer: string;
  heroImage: string;
  bgMain: string;
  bgCalendar: string;
  bgCommunity: string;
  /** 0–95: how strongly the section backgrounds are covered, in percent */
  bgVeil: number;
};

export type SiteEvent = {
  id: string;
  title: string;
  desc: string;
  /** ISO date and time */
  start: string;
  place: string;
  link: string;
};

export type Piece = {
  id: string;
  title: string;
  artist: string;
  /** id of a SiteEvent, or '' */
  event: string;
  /** YYYY-MM-DD */
  date: string;
  likes: number;
  /** /uploads/... or '' for generated sample art */
  image: string;
  highlight: boolean;
};

export type LinkItem = { id: string; title: string; desc: string; value: string };
export type Rule = { id: string; title: string; text: string };
export type Faq = { id: string; q: string; a: string };

/* ---------- Alternative (Starlit Eve) page ---------- */

export type BlockWidth = 'full' | 'left' | 'right';

type BlockBase<T extends string> = { id: string; type: T; width: BlockWidth };
/** Where a button or ticket leads: a tab id, or (when tab is '') a web address. */
type Linked = { tab: string; url: string };

export type TextItem = { id: string; text: string };
export type GalleryItem = { id: string; image: string; caption: string };
export type CardItem = { id: string; title: string; text: string; image: string };
export type TimelineItem = { id: string; time: string; title: string; note: string };
export type StripItem = { id: string; title: string; by: string; url: string; image: string };
export type StepItem = { id: string; date: string; what: string };
export type PillItem = { id: string; name: string; url: string };

export type HeroBlock = BlockBase<'hero'> & { title: string; tagline: string; lead: string };
export type HeadingBlock = BlockBase<'heading'> & { text: string; sub: string; level: 'big' | 'small' };
export type TextBlock = BlockBase<'text'> & { text: string; style: 'plain' | 'note' };
export type ImageBlock = BlockBase<'image'> & { image: string; caption: string; alt: string };
export type GalleryBlock = BlockBase<'gallery'> & { items: GalleryItem[] };
export type TableBlock = BlockBase<'table'> & { cols: string[]; rows: string[][]; caption: string };
export type ListBlock = BlockBase<'list'> & { items: TextItem[]; style: 'bullet' | 'number' | 'check' };
export type CardsBlock = BlockBase<'cards'> & { items: CardItem[]; bullets: boolean };
export type TimelineBlock = BlockBase<'timeline'> & { items: TimelineItem[] };
export type EventInfoBlock = BlockBase<'eventinfo'>;
export type CountdownBlock = BlockBase<'countdown'> & { label: string };
export type StripBlock = BlockBase<'strip'> & { label: string; items: StripItem[] };
export type TicketBlock = BlockBase<'ticket'> & Linked & { label: string; price: string; ref: string; buttonLabel: string; note: string; includes: TextItem[] };
export type StepsBlock = BlockBase<'steps'> & { items: StepItem[] };
export type ButtonBlock = BlockBase<'button'> & Linked & { label: string; style: 'primary' | 'ghost' | 'big'; note: string };
export type LinksBlock = BlockBase<'links'> & { items: PillItem[] };

export type Block =
  | HeroBlock | HeadingBlock | TextBlock | ImageBlock | GalleryBlock | TableBlock | ListBlock | CardsBlock
  | TimelineBlock | EventInfoBlock | CountdownBlock | StripBlock | TicketBlock | StepsBlock | ButtonBlock | LinksBlock;

export type BlockType = Block['type'];
export type BlockOf<K extends BlockType> = Extract<Block, { type: K }>;

export const BLOCK_TYPES: readonly BlockType[] = ['hero', 'heading', 'text', 'image', 'gallery', 'table', 'list', 'cards', 'timeline', 'eventinfo', 'countdown', 'strip', 'ticket', 'steps', 'button', 'links'];

export type AltTab = {
  id: string;
  label: string;
  /** background picture, /uploads/... or '' */
  bg: string;
  /** 0–100: which part of the background shows, from top to bottom */
  bgY: number;
  /** 0–95: veil over the background, in percent */
  veil: number;
  /** icon on this tab's checkpoint in the progress bar, a name from shared/alt-icons; '' picks one from the label */
  icon?: string;
  blocks: Block[];
};

export type Venue = { id: string; name: string; mapUrl: string };

export type Alt = {
  brand: string;
  /** wall-clock times at the venue, YYYY-MM-DDTHH:MM */
  doors: string;
  start: string;
  end: string;
  /** offset from UTC such as +08:00, used by the countdown */
  tzOffset: string;
  tzLabel: string;
  venues: Venue[];
  /** mirrors venues[0], kept for older readers */
  venue: string;
  mapUrl: string;
  footer: string;
  tabs: AltTab[];
};

/* ---------- Talent page ---------- */

export type YouTubeKind = 'video' | 'playlist';

export type TalentItem = {
  id: string;
  name: string;
  generation: string;
  /** YYYY-MM-DD or '' */
  birthday: string;
  bio: string;
  image: string;
  /** normalised YouTube address, or '' */
  youtube: string;
  kind: YouTubeKind | '';
  /** video or playlist id */
  vid: string;
};

export type Talent = { title: string; intro: string; items: TalentItem[] };

export type Content = {
  /** raised by one on every save; a save with an older rev is refused */
  rev: number;
  site: Site;
  events: SiteEvent[];
  pieces: Piece[];
  links: LinkItem[];
  rules: Rule[];
  faq: Faq[];
  alt: Alt;
  talent: Talent;
};

/* ---------- API ---------- */

/** The signed-in account, as /api/me and /api/login describe it. */
export type Me = { id: string; user: string; name: string; role: Role; perms: Permission[]; csrf: string };
export type MeResponse = ({ authed: true } & Me) | { authed: false; setup: boolean };
export type LoginResponse = Me;
export type UploadResponse = { path: string };
export type ApiError = { error: string };
