CREATE TABLE `card_old_names` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`repo` text NOT NULL,
	`number` integer NOT NULL,
	`card_id` integer NOT NULL REFERENCES `cards`(`id`)
);
CREATE UNIQUE INDEX `card_old_names_repo_number` ON `card_old_names` (`repo`,`number`);
CREATE INDEX `card_old_names_card` ON `card_old_names` (`card_id`);
CREATE INDEX `cards_number` ON `cards` (`number`);
CREATE TABLE `store_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`numbering` text NOT NULL,
	`next_number` integer NOT NULL
);
INSERT INTO `store_settings` (`id`,`numbering`,`next_number`)
VALUES (1, CASE WHEN EXISTS (SELECT 1 FROM `cards`) THEN 'per-repo' ELSE 'one-sequence' END, COALESCE((SELECT MAX(`number`) FROM `cards`), 0) + 1);
