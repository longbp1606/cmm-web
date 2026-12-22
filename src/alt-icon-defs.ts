/* Font Awesome drawings for the Alternative page's tab icons. Only these are bundled. */
import {
  faCalendarDays, faCamera, faCircleInfo, faCircleQuestion, faClock, faEnvelope, faFlagCheckered, faGift, faHeart, faHouse, faImages,
  faLocationDot, faMicrophone, faMusic, faPenToSquare, faRocket, faStar, faTicket, faUsers, faUtensils, type IconDefinition
} from '@fortawesome/free-solid-svg-icons';
import type { AltIcon } from '../shared/alt-icons';

export const ALT_ICON_DEFS: Record<AltIcon, IconDefinition> = {
  star: faStar, house: faHouse, rocket: faRocket, info: faCircleInfo, users: faUsers, ticket: faTicket, pen: faPenToSquare,
  calendar: faCalendarDays, clock: faClock, location: faLocationDot, images: faImages, camera: faCamera, music: faMusic,
  microphone: faMicrophone, gift: faGift, heart: faHeart, utensils: faUtensils, question: faCircleQuestion, envelope: faEnvelope, flag: faFlagCheckered
};
/** viewBox and path data of an icon, for drawing it as inline SVG. */
export function iconPaths(def: IconDefinition): { box: string; paths: string[] } {
  const [w, h, , , d] = def.icon;
  return { box: '0 0 ' + w + ' ' + h, paths: Array.isArray(d) ? d : [d] };
}
