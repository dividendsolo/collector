CREATE VIRTUAL TABLE `cards_fts` USING fts5(`title`, `body`, `comments`, `repo` UNINDEXED, tokenize = 'unicode61');

CREATE TRIGGER `cards_fts_insert` AFTER INSERT ON `cards` BEGIN
	INSERT INTO `cards_fts`(`rowid`, `title`, `body`, `comments`, `repo`) VALUES (new.`id`, new.`title`, new.`body`, '', new.`repo`);
END;

CREATE TRIGGER `cards_fts_update` AFTER UPDATE OF `title`, `body` ON `cards` BEGIN
	UPDATE `cards_fts` SET `title` = new.`title`, `body` = new.`body` WHERE `rowid` = new.`id`;
END;

CREATE TRIGGER `cards_fts_delete` AFTER DELETE ON `cards` BEGIN
	DELETE FROM `cards_fts` WHERE `rowid` = old.`id`;
END;

CREATE TRIGGER `cards_fts_comment` AFTER INSERT ON `events` WHEN new.`field` = 'comment' BEGIN
	UPDATE `cards_fts` SET `comments` = `comments` || ' ' || COALESCE(new.`new_value`, '') WHERE `rowid` = new.`card_id`;
END;

INSERT INTO `cards_fts`(`rowid`, `title`, `body`, `comments`, `repo`)
SELECT `cards`.`id`, `cards`.`title`, `cards`.`body`,
	COALESCE((SELECT group_concat(`events`.`new_value`, ' ') FROM `events` WHERE `events`.`card_id` = `cards`.`id` AND `events`.`field` = 'comment'), ''),
	`cards`.`repo`
FROM `cards`;
