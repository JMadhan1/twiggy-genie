// Food photography (Unsplash, free licence) and a small stroke-icon set.

const PHOTOS = {
  biryani: "1589302168068-964664d93dc0",
  dosa: "1694849789325-914b71ab4075",
  curry: "1631452180519-c014fe946bc7",
  noodles: "1585032226651-759b368d7246",
  thali: "1742281257687-092746ad6021",
  salad: "1512621776951-a57141f2eefd",
  sweet: "1666190092159-3171cf0fbb12",
  chaat: "1653850280260-aa3b9e00b230",
  fish: "1626508035297-0cd27c397d67",
};
export type Food = keyof typeof PHOTOS;

export const photo = (food: Food, size = 400) =>
  `https://images.unsplash.com/photo-${PHOTOS[food]}?w=${size}&h=${size}&fit=crop&auto=format&q=75`;

// Order matters: the first word that matches a dish or cuisine name wins.
const RULES: [RegExp, Food][] = [
  [/biryani|pulao|rice/i, "biryani"],
  [/dosa|idli|vada|uttapam|south/i, "dosa"],
  [/noodle|manchurian|momo|chinese|hakka/i, "noodles"],
  [/fish|prawn|crab|seafood/i, "fish"],
  [/salad|bowl|healthy|juice|smoothie/i, "salad"],
  [/jamun|kheer|cake|brownie|ice ?cream|halwa|rasmalai|dessert|sweet|kulfi|jalebi/i, "sweet"],
  [/chaat|puri|bhaji|samosa|roll|street|tikki/i, "chaat"],
  [/paneer|chicken|mutton|dal|curry|masala|north/i, "curry"],
];
export const foodFor = (label: string): Food => RULES.find(([re]) => re.test(label))?.[1] ?? "thali";

const PATHS: Record<string, string> = {
  mic: "M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm-7-3a7 7 0 0 0 14 0M12 19v3",
  send: "M5 12h14m-6-6 6 6-6 6",
  sound: "M4 9v6h4l5 4V5L8 9H4Zm12.5-.5a5 5 0 0 1 0 7M19 6a8 8 0 0 1 0 12",
  mute: "M4 9v6h4l5 4V5L8 9H4Zm13 1 4 4m0-4-4 4",
  bag: "M6 8h12l1 12H5L6 8Zm3 2V6a3 3 0 0 1 6 0v4",
  close: "M6 6l12 12M18 6 6 18",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4",
  book: "M4 5h6a2 2 0 0 1 2 2v13a3 3 0 0 0-3-2H4V5Zm16 0h-6a2 2 0 0 0-2 2v13a3 3 0 0 1 3-2h5V5Z",
  plus: "M12 5v14M5 12h14",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6",
  bike: "M5.5 20a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm13 0a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5.5 16.500 10 9h5l3.500 7.500M9 6h3",
  check: "M5 13l4 4L19 7",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5l3 2",
  star: "M12 3l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8L12 3Z",
  spark: "M12 3v5m0 8v5M3 12h5m8 0h5M6 6l3 3m6 6 3 3m0-12-3 3m-6 6-3 3",
  shield: "M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6l8-3Zm-3 9 2.500 2.500L16 10",
};

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name] ?? PATHS.spark} />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo" aria-hidden>
      <svg viewBox="0 0 32 32" width="34" height="34">
        <rect width="32" height="32" rx="10" fill="var(--hot)" />
        <path d="M7 17h18a9 9 0 0 1-18 0Z" fill="#fff" />
        <path className="steam" d="M12 13c-2-2 2-3 0-6M17 13c-2-2 2-3 0-6M22 13c-2-2 2-3 0-6" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}
