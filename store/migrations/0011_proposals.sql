CREATE TABLE `proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`client` text NOT NULL,
	`title` text NOT NULL,
	`amount` real NOT NULL,
	`currency` text NOT NULL,
	`status` text NOT NULL,
	`sent_at` text,
	`decided_at` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
