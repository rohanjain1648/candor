/**
 * The demo rack. Product images are AI-generated studio shots of fictional garments (no
 * people), prepared by scripts/prep-assets.ts, which also measures each garment's colour
 * signature for the fidelity check.
 */
import type { GarmentRegion } from './pose';
import type { Need } from './readiness';
import signatures from './catalog-signatures.json';

export type Category = GarmentRegion;

export interface GarmentSignatureData {
  palette: { lab: { L: number; a: number; b: number }; weight: number }[];
  hist: number[];
  edge: number;
  swatch: string;
  width: number;
  height: number;
}

export interface Garment {
  id: string;
  name: string;
  category: Category;
  needs: Need;
  price: number;
  colorName: string;
  material: string;
  fit: string;
  /** Sent to Clothsy AI as `title`, which the docs say improves fit and placement. */
  title: string;
  blurb: string;
  image: string;
  signature: GarmentSignatureData | null;
}

/** Builds a precise, at most 120-character title: colour, garment, then length and sleeve details. */
export function composeTitle(parts: { color: string; garment: string; details?: string[] }): string {
  const title = [`${parts.color} ${parts.garment}`.trim(), ...(parts.details ?? [])].filter(Boolean).join(', ');
  return title.length <= 120 ? title : title.slice(0, 117).replace(/[,\s]+\S*$/, '') + '...';
}

const NEEDS: Record<Category, Need> = { top: 'upper', outerwear: 'upper', dress: 'full', bottom: 'full' };

/** The photo framing a garment of this kind needs: tops and jackets waist up, the rest full length. */
export const needsFor = (category: Category): Need => NEEDS[category];

type Def = Omit<Garment, 'needs' | 'title' | 'image' | 'signature'> & { garment: string; details: string[]; needs?: Need };

const DEFS: Def[] = [
  { id: 'field-parka', name: 'Field Parka', category: 'outerwear', price: 148, colorName: 'Sage', material: 'Water-resistant cotton blend', fit: 'Relaxed', garment: 'sage green hooded parka jacket', details: ['upper thigh length', 'long sleeves', 'drawstring hood', 'zip front with flap pockets'], blurb: 'A hooded parka with a drawstring hood, full-length zip and deep flap pockets.' },
  { id: 'olive-bomber', name: 'Hooded Bomber', category: 'outerwear', price: 124, colorName: 'Olive', material: 'Nylon twill', fit: 'Regular', garment: 'olive green hooded zip-up bomber jacket', details: ['hip length', 'long sleeves', 'ribbed cuffs and hem', 'flap pockets'], blurb: 'A hooded bomber in olive twill with ribbed cuffs and a chest flap pocket.' },
  { id: 'camel-trench', name: 'Belted Trench', category: 'outerwear', price: 189, colorName: 'Camel', material: 'Cotton gabardine', fit: 'Regular', garment: 'camel double-breasted trench coat', details: ['knee length', 'long sleeves', 'tied waist belt'], needs: 'full', blurb: 'A double-breasted trench in dense gabardine, belted at the waist and falling to the knee.' },
  { id: 'crimson-knit', name: 'Cable Crew', category: 'top', price: 96, colorName: 'Crimson', material: 'Lambswool', fit: 'Regular', garment: 'crimson red cable-knit crew-neck sweater', details: ['long sleeves'], blurb: 'A cable-knit crew in soft lambswool, in a red that stays rich in daylight.' },
  { id: 'cobalt-oxford', name: 'Oxford Shirt', category: 'top', price: 68, colorName: 'Cobalt', material: 'Cotton oxford', fit: 'Regular', garment: 'cobalt blue button-down oxford shirt', details: ['long sleeves'], blurb: 'A button-down oxford in a clear cobalt, cut for wearing tucked or loose.' },
  { id: 'blush-tee', name: 'Everyday Tee', category: 'top', price: 32, colorName: 'Blush', material: 'Organic cotton jersey', fit: 'Relaxed', garment: 'blush pink crew-neck t-shirt', details: ['short sleeves', 'relaxed fit'], blurb: 'A relaxed crew-neck tee in heavyweight organic jersey.' },
  { id: 'breton-stripe', name: 'Breton Top', category: 'top', price: 58, colorName: 'Navy stripe', material: 'Cotton interlock', fit: 'Regular', garment: 'navy and white striped Breton top', details: ['boat neckline', 'long sleeves'], blurb: 'The classic boat-neck stripe. A good test of pattern fidelity.' },
  { id: 'denim-jacket', name: 'Trucker Jacket', category: 'outerwear', price: 110, colorName: 'Light wash', material: 'Rigid denim', fit: 'Regular', garment: 'light-wash blue denim trucker jacket', details: ['hip length', 'long sleeves', 'button front'], blurb: 'A light-wash trucker in rigid denim that softens with wear.' },
  { id: 'emerald-blouse', name: 'Satin Blouse', category: 'top', price: 84, colorName: 'Emerald', material: 'Silk satin', fit: 'Relaxed', garment: 'emerald green satin blouse', details: ['V neckline', 'long sleeves'], blurb: 'A fluid V-neck blouse in emerald silk satin.' },
  { id: 'mustard-cardigan', name: 'Chunky Cardigan', category: 'outerwear', price: 92, colorName: 'Mustard', material: 'Wool blend', fit: 'Relaxed', garment: 'mustard yellow chunky knit cardigan', details: ['button front', 'long sleeves'], blurb: 'A chunky button cardigan in warm mustard.' },
  { id: 'floral-midi', name: 'Floral Midi Dress', category: 'dress', price: 128, colorName: 'Cream floral', material: 'Viscose crepe', fit: 'Flowing', garment: 'cream midi dress with a small red floral print', details: ['puff sleeves', 'square neckline', 'midi length'], blurb: 'A flowing midi with puff sleeves and a fine red floral print.' },
  { id: 'black-slip', name: 'Slip Dress', category: 'dress', price: 118, colorName: 'Black', material: 'Satin', fit: 'Bias cut', garment: 'black satin slip dress', details: ['thin straps', 'cowl neckline', 'midi length'], blurb: 'A bias-cut satin slip with a soft cowl neck.' },
  { id: 'ivory-kurta', name: 'Chikankari Kurta', category: 'dress', price: 74, colorName: 'Ivory', material: 'Cotton with hand embroidery', fit: 'Straight', garment: 'ivory cotton kurta with white chikankari embroidery', details: ['mandarin collar', 'three-quarter sleeves', 'knee length'], blurb: 'A straight kurta with fine white chikankari embroidery. A hard test: white on white.' },
  { id: 'indigo-jeans', name: 'Straight Jeans', category: 'bottom', price: 88, colorName: 'Indigo', material: 'Selvedge denim', fit: 'Straight', garment: 'dark indigo straight-leg jeans', details: ['full length'], blurb: 'Dark indigo straight-leg jeans in rigid denim.' },
  { id: 'charcoal-trousers', name: 'Wide-Leg Trousers', category: 'bottom', price: 98, colorName: 'Charcoal', material: 'Wool blend', fit: 'Wide', garment: 'charcoal grey wide-leg pleated trousers', details: ['full length'], blurb: 'Pleated wide-leg trousers with a high rise.' },
  { id: 'plaid-blazer', name: 'Glen Plaid Blazer', category: 'outerwear', price: 165, colorName: 'Grey plaid', material: 'Wool', fit: 'Tailored', garment: 'grey and black glen plaid single-breasted blazer', details: ['notch lapels', 'long sleeves'], blurb: 'A tailored glen-plaid blazer. Fine checks are hard to render.' },
  { id: 'sage-skirt', name: 'Pleated Midi Skirt', category: 'bottom', price: 79, colorName: 'Sage', material: 'Recycled polyester', fit: 'Flowing', garment: 'sage green pleated midi skirt', details: ['midi length'], blurb: 'A knife-pleated midi skirt in soft sage.' },
];

const SIGNATURES = signatures as Record<string, GarmentSignatureData>;

/** Every garment we have an image for. */
export const CATALOG: Garment[] = DEFS.filter((d) => SIGNATURES[d.id]).map((d) => ({
  id: d.id,
  name: d.name,
  category: d.category,
  needs: d.needs ?? NEEDS[d.category],
  price: d.price,
  colorName: d.colorName,
  material: d.material,
  fit: d.fit,
  blurb: d.blurb,
  title: composeTitle({ color: '', garment: d.garment, details: d.details }),
  image: `/catalog/${d.id}.jpg`,
  signature: SIGNATURES[d.id] ?? null,
}));

/** Ids of garments defined but still missing an image, so tooling can report them. */
export const PENDING_GARMENTS = DEFS.filter((d) => !SIGNATURES[d.id]).map((d) => d.id);

export function getGarment(id: string): Garment | undefined {
  return CATALOG.find((g) => g.id === id);
}

export const CATEGORY_LABEL: Record<Category, string> = {
  top: 'Tops',
  outerwear: 'Outerwear',
  dress: 'Dresses',
  bottom: 'Bottoms',
};
