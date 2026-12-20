ALTER TABLE `tracks` ADD `foundry_src` text;--> statement-breakpoint
ALTER TABLE `tracks` ADD `play_original` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tracks` ADD `norm_gain_db` real DEFAULT 0 NOT NULL;