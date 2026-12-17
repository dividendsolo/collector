PRAGMA foreign_keys=OFF;
CREATE TABLE `__new_attachments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`card_id` integer NOT NULL,
	`comment_id` integer,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`size` integer NOT NULL,
	`who` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`card_id`) REFERENCES `cards`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`comment_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action
);

INSERT INTO `__new_attachments`("id", "card_id", "comment_id", "name", "type", "size", "who", "at") SELECT "id", "card_id", "comment_id", "name", "type", "size", "who", "at" FROM `attachments`;
DROP TABLE `attachments`;
ALTER TABLE `__new_attachments` RENAME TO `attachments`;
PRAGMA foreign_keys=ON;
CREATE INDEX `attachments_card` ON `attachments` (`card_id`);