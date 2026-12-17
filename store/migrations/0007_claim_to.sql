ALTER TABLE `cards` ADD `claim_to` text;
UPDATE `cards` SET `claim_to` = 'agent-in-progress' WHERE `claim_holder` IS NOT NULL;