ALTER TABLE `cards` ADD `claim_holder` text;
ALTER TABLE `cards` ADD `claim_from` text;
ALTER TABLE `cards` ADD `claim_expires` integer;
CREATE INDEX `cards_claim_holder_expires` ON `cards` (`claim_holder`,`claim_expires`);