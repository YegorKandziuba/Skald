CREATE TABLE `playlist_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`playlist_id` integer NOT NULL,
	`track_id` text NOT NULL,
	`position` integer NOT NULL,
	FOREIGN KEY (`playlist_id`) REFERENCES `playlists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `playlist_items_playlist_idx` ON `playlist_items` (`playlist_id`,`position`);--> statement-breakpoint
CREATE TABLE `playlists` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`mode` text DEFAULT 'manual' NOT NULL,
	`shuffle` integer DEFAULT false NOT NULL,
	`repeat` integer DEFAULT true NOT NULL,
	`preset` text,
	`transition_ms` integer DEFAULT 6000 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `tracks` ADD `year` integer;--> statement-breakpoint
ALTER TABLE `tracks` ADD `genre` text;--> statement-breakpoint
ALTER TABLE `tracks` ADD `comment` text;--> statement-breakpoint
ALTER TABLE `tracks` ADD `user_fields` text DEFAULT '[]' NOT NULL;