CREATE TABLE `brief_marks` (
	`key` text PRIMARY KEY NOT NULL,
	`read` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`done` text DEFAULT '[]' NOT NULL
);
CREATE TABLE `brief_imports` (
	`source` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL
);
