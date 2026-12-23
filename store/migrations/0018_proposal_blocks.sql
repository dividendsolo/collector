CREATE TABLE `proposal_blocks` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `card_id` integer NOT NULL,
  `proposal_id` text NOT NULL,
  `who` text NOT NULL,
  `at` integer NOT NULL,
  FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE no action
);
CREATE UNIQUE INDEX `proposal_blocks_card_proposal` ON `proposal_blocks` (`card_id`, `proposal_id`);
