CREATE TABLE `cards` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`repo` text NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`priority` text NOT NULL,
	`type` text NOT NULL,
	`area` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);

CREATE UNIQUE INDEX `cards_repo_number` ON `cards` (`repo`,`number`);
CREATE INDEX `cards_repo_status` ON `cards` (`repo`,`status`);
CREATE INDEX `cards_status_priority` ON `cards` (`status`,`priority`);
CREATE TABLE `events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`card_id` integer NOT NULL,
	`at` integer NOT NULL,
	`who` text NOT NULL,
	`field` text NOT NULL,
	`old_value` text,
	`new_value` text,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE INDEX `events_card_at` ON `events` (`card_id`,`at`);