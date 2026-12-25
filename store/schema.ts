import { sql } from "drizzle-orm";
import { type AnySQLiteColumn, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const cards = sqliteTable(
  "cards",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    repo: text("repo").notNull(),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    status: text("status").notNull(),
    priority: text("priority").notNull(),
    type: text("type").notNull(),
    area: text("area").notNull(),
    parentId: integer("parent_id").references((): AnySQLiteColumn => cards.id),
    notBefore: text("not_before"),
    notBeforeStatus: text("not_before_status"),
    notBeforeReason: text("not_before_reason"),
    claimHolder: text("claim_holder"),
    claimFrom: text("claim_from"),
    claimTo: text("claim_to"),
    claimExpires: integer("claim_expires"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (card) => [
    uniqueIndex("cards_repo_number").on(card.repo, card.number),
    index("cards_number").on(card.number),
    index("cards_repo_status").on(card.repo, card.status),
    index("cards_status_priority").on(card.status, card.priority),
    index("cards_claim_holder_expires").on(card.claimHolder, card.claimExpires),
    index("cards_not_before").on(card.notBefore),
    index("cards_parent").on(card.parentId),
  ],
);

export const links = sqliteTable(
  "links",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id),
    blockedById: integer("blocked_by_id")
      .notNull()
      .references(() => cards.id),
    who: text("who").notNull(),
    at: integer("at").notNull(),
  },
  (link) => [
    uniqueIndex("links_card_blocker").on(link.cardId, link.blockedById),
    index("links_blocker").on(link.blockedById),
  ],
);

export const proposalBlocks = sqliteTable(
  "proposal_blocks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id),
    proposalId: text("proposal_id").notNull(),
    who: text("who").notNull(),
    at: integer("at").notNull(),
  },
  (block) => [uniqueIndex("proposal_blocks_card_proposal").on(block.cardId, block.proposalId)],
);

export const labels = sqliteTable(
  "labels",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id),
    label: text("label").notNull(),
  },
  (label) => [uniqueIndex("labels_card_label").on(label.cardId, label.label)],
);

export const events = sqliteTable(
  "events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id),
    at: integer("at").notNull(),
    who: text("who").notNull(),
    field: text("field").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
  },
  (event) => [index("events_card_at").on(event.cardId, event.at), index("events_field_at").on(event.field, event.at)],
);

export const repoFloors = sqliteTable("repo_floors", {
  repo: text("repo").primaryKey(),
  floor: integer("floor").notNull(),
});

export const storeSettings = sqliteTable("store_settings", {
  id: integer("id").primaryKey(),
  numbering: text("numbering").notNull(),
  nextNumber: integer("next_number").notNull(),
});

export const cardOldNames = sqliteTable(
  "card_old_names",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    repo: text("repo").notNull(),
    number: integer("number").notNull(),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id),
  },
  (old) => [
    uniqueIndex("card_old_names_repo_number").on(old.repo, old.number),
    index("card_old_names_card").on(old.cardId),
  ],
);

export const proposals = sqliteTable(
  "proposals",
  {
    id: text("id").primaryKey(),
    client: text("client").notNull(),
    title: text("title").notNull(),
    amount: real("amount").notNull(),
    currency: text("currency").notNull(),
    email: text("email"),
    status: text("status").notNull(),
    sentAt: text("sent_at"),
    decidedAt: text("decided_at"),
    inquiryAt: text("inquiry_at"),
    notes: text("notes").notNull().default(""),
    letter: text("letter"),
    source: text("source"),
    what: text("what"),
    budget: text("budget"),
    decides: text("decides"),
    liveBy: text("live_by"),
    leadId: text("lead_id"),
    repo: text("repo"),
    liveUrl: text("live_url"),
    stageUrl: text("stage_url"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (proposal) => [uniqueIndex("proposals_lead").on(proposal.leadId).where(sql`${proposal.leadId} IS NOT NULL`)],
);

export const briefMarks = sqliteTable("brief_marks", {
  key: text("key").primaryKey(),
  read: integer("read").notNull().default(0),
  archived: integer("archived").notNull().default(0),
  done: text("done").notNull().default("[]"),
});

export const briefImports = sqliteTable("brief_imports", {
  source: text("source").primaryKey(),
  at: integer("at").notNull(),
});

export const attachments = sqliteTable(
  "attachments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    cardId: integer("card_id")
      .notNull()
      .references(() => cards.id),
    commentId: integer("comment_id").references(() => events.id),
    name: text("name").notNull(),
    type: text("type").notNull(),
    size: integer("size").notNull(),
    who: text("who").notNull(),
    at: integer("at").notNull(),
  },
  (attachment) => [index("attachments_card").on(attachment.cardId)],
);
