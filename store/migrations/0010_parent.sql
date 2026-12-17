ALTER TABLE `cards` ADD `parent_id` integer REFERENCES cards(id);
CREATE INDEX `cards_parent` ON `cards` (`parent_id`);