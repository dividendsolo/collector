CREATE TABLE `links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`card_id` integer NOT NULL,
	`blocked_by_id` integer NOT NULL,
	`who` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`blocked_by_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE UNIQUE INDEX `links_card_blocker` ON `links` (`card_id`,`blocked_by_id`);
CREATE INDEX `links_blocker` ON `links` (`blocked_by_id`);
ALTER TABLE `cards` ADD `not_before` text;
ALTER TABLE `cards` ADD `not_before_status` text;
ALTER TABLE `cards` ADD `not_before_reason` text;
CREATE INDEX `cards_not_before` ON `cards` (`not_before`);