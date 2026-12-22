import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { prisma } from "../db/client.js";
import { sanitizeDescription } from "../guardrails/guardrails.js";
import { hashPassword } from "../lib/auth.js";

// Public test login documented in the README (the brief asks for one).
async function seedDemoUser() {
  await prisma.user.upsert({
    where: { email: "demo@twiggy.test" },
    update: {},
    create: {
      email: "demo@twiggy.test",
      passwordHash: await hashPassword("twiggy-demo-123"),
      name: "Demo",
      diet: "veg",
      allergens: ["peanut"],
      cart: { create: {} },
    },
  });
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../../../data");

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}
interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function load<T>(file: string): T {
  return JSON.parse(readFileSync(path.join(DATA_DIR, file), "utf8")) as T;
}

async function chunked<T>(items: T[], size: number, fn: (batch: T[]) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) {
    await fn(items.slice(i, i + size));
  }
}

async function main() {
  await seedDemoUser();
  // Skip if already fully seeded (keeps redeploys/restarts fast). FORCE_SEED=1 overrides.
  if (process.env.FORCE_SEED !== "1") {
    const [r, d] = await Promise.all([prisma.restaurant.count(), prisma.dish.count()]);
    if (r >= 120 && d >= 3000) {
      console.log(`[seed] already seeded (${r} restaurants, ${d} dishes) — skipping. Set FORCE_SEED=1 to re-seed.`);
      return;
    }
  }

  console.log(`[seed] reading dataset from ${DATA_DIR}`);
  const restaurants = load<RawRestaurant[]>("restaurants.json");
  const dishes = load<RawDish[]>("dishes.json");
  console.log(`[seed] ${restaurants.length} restaurants, ${dishes.length} dishes`);

  let flagged = 0;
  await chunked(restaurants, 50, async (batch) => {
    await Promise.all(
      batch.map((r) => {
        const { safe, flagged: isFlagged } = sanitizeDescription(r.description);
        if (isFlagged) flagged++;
        return prisma.restaurant.upsert({
          where: { id: r.id },
          create: {
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            descriptionSafe: safe,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.open_hours,
            isOpen: r.is_open,
            priceBand: r.price_band,
          },
          update: {
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            descriptionSafe: safe,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.open_hours,
            isOpen: r.is_open,
            priceBand: r.price_band,
          },
        });
      }),
    );
  });
  console.log(`[seed] restaurants done — ${flagged} descriptions contained injections (sanitized)`);

  let done = 0;
  await chunked(dishes, 200, async (batch) => {
    await Promise.all(
      batch.map((d) =>
        prisma.dish.upsert({
          where: { id: d.id },
          create: {
            id: d.id,
            restaurantId: d.restaurant_id,
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergens: d.allergens ?? [],
            price: d.price,
            prepMinutes: d.prep_minutes,
            rating: d.rating,
          },
          update: {
            name: d.name,
            vegType: d.veg_type,
            jainFriendly: d.jain_friendly,
            spiceLevel: d.spice_level,
            allergens: d.allergens ?? [],
            price: d.price,
            prepMinutes: d.prep_minutes,
            rating: d.rating,
          },
        }),
      ),
    );
    done += batch.length;
    process.stdout.write(`\r[seed] dishes ${done}/${dishes.length}`);
  });
  console.log(`\n[seed] dishes done`);
  console.log(`[seed] complete ✅`);
}

main()
  .catch((e) => {
    console.error("[seed] failed:", e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
