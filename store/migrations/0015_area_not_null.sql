CREATE TABLE `__new_cards` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`repo` text NOT NULL,
	`number` integer NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`priority` text NOT NULL,
	`type` text NOT NULL,
	`area` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`claim_holder` text,
	`claim_from` text,
	`claim_expires` integer,
	`not_before` text,
	`not_before_status` text,
	`not_before_reason` text,
	`claim_to` text,
	`parent_id` integer REFERENCES `cards`(`id`)
);
INSERT INTO `__new_cards` (`id`,`repo`,`number`,`title`,`body`,`status`,`priority`,`type`,`area`,`created_at`,`updated_at`,`claim_holder`,`claim_from`,`claim_expires`,`not_before`,`not_before_status`,`not_before_reason`,`claim_to`,`parent_id`)
SELECT `id`,`repo`,`number`,`title`,`body`,`status`,`priority`,`type`,COALESCE(`area`,'infra'),`created_at`,`updated_at`,`claim_holder`,`claim_from`,`claim_expires`,`not_before`,`not_before_status`,`not_before_reason`,`claim_to`,`parent_id` FROM `cards`;
DROP TABLE `cards`;
ALTER TABLE `__new_cards` RENAME TO `cards`;
CREATE UNIQUE INDEX `cards_repo_number` ON `cards` (`repo`,`number`);
CREATE INDEX `cards_repo_status` ON `cards` (`repo`,`status`);
CREATE INDEX `cards_status_priority` ON `cards` (`status`,`priority`);
CREATE INDEX `cards_claim_holder_expires` ON `cards` (`claim_holder`,`claim_expires`);
CREATE INDEX `cards_not_before` ON `cards` (`not_before`);
CREATE INDEX `cards_parent` ON `cards` (`parent_id`);
CREATE TRIGGER `cards_fts_insert` AFTER INSERT ON `cards` BEGIN
	INSERT INTO `cards_fts`(`rowid`, `title`, `body`, `comments`, `repo`) VALUES (new.`id`, new.`title`, new.`body`, '', new.`repo`);
END;
CREATE TRIGGER `cards_fts_delete` AFTER DELETE ON `cards` BEGIN
	DELETE FROM `cards_fts` WHERE `rowid` = old.`id`;
END;
CREATE TRIGGER `cards_fts_update` AFTER UPDATE OF `title`, `body` ON `cards` BEGIN
	UPDATE `cards_fts` SET `title` = new.`title`, `body` = new.`body` WHERE `rowid` = new.`id`;
END;
