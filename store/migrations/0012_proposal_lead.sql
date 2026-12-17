ALTER TABLE `proposals` ADD `what` text;
ALTER TABLE `proposals` ADD `budget` text;
ALTER TABLE `proposals` ADD `decides` text;
ALTER TABLE `proposals` ADD `live_by` text;
ALTER TABLE `proposals` ADD `lead_id` text;
CREATE UNIQUE INDEX `proposals_lead` ON `proposals` (`lead_id`) WHERE "proposals"."lead_id" IS NOT NULL;