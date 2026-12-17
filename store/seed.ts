import { join } from "node:path";
import { parseArgs } from "node:util";
import { insertCard } from "./cards";
import { DATA, openStore } from "./db";
import { cardSchema, issuesOf } from "./fields";

const { values } = parseArgs({
  options: {
    repo: { type: "string" },
    number: { type: "string" },
    title: { type: "string" },
    body: { type: "string" },
    status: { type: "string" },
    priority: { type: "string" },
    type: { type: "string" },
    area: { type: "string" },
    who: { type: "string" },
  },
});

function refuse(why: string): never {
  console.error(`[store seed] ${why}`);
  process.exit(2);
}

const parsed = cardSchema.safeParse({
  repo: values.repo,
  number: values.number === undefined ? undefined : Number(values.number),
  title: values.title,
  body: values.body ?? "",
  status: values.status,
  priority: values.priority,
  type: values.type,
  area: values.area,
});
if (!parsed.success) refuse(issuesOf(parsed.error));

const who = values.who;
if (!who) refuse("--who names who writes the card");

const db = openStore(Bun.env.CARD_STORE_DB ?? join(DATA, "cards.db"));

try {
  console.log(JSON.stringify(insertCard(db, { ...parsed.data, who }), null, 2));
} catch (error) {
  refuse(error instanceof Error ? error.message : String(error));
}
