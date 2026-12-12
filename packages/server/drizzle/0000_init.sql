CREATE TABLE `ambience_scenes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer,
	`name` text NOT NULL,
	`layers` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `pads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`page_id` integer NOT NULL,
	`slot` integer NOT NULL,
	`type` text NOT NULL,
	`label` text NOT NULL,
	`color` text,
	`config` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pads_page_slot_uq` ON `pads` (`page_id`,`slot`);--> statement-breakpoint
CREATE TABLE `pages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`project_id` integer NOT NULL,
	`name` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`cols` integer DEFAULT 8 NOT NULL,
	`rows` integer DEFAULT 5 NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`color` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_name_unique` ON `tags` (`name`);--> statement-breakpoint
CREATE TABLE `track_tags` (
	`track_id` text NOT NULL,
	`tag_id` integer NOT NULL,
	PRIMARY KEY(`track_id`, `tag_id`),
	FOREIGN KEY (`track_id`) REFERENCES `tracks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `track_tags_tag_idx` ON `track_tags` (`tag_id`);--> statement-breakpoint
CREATE TABLE `tracks` (
	`id` text PRIMARY KEY NOT NULL,
	`source_path` text NOT NULL,
	`rel_dir` text NOT NULL,
	`file_size` integer NOT NULL,
	`mtime_ms` integer NOT NULL,
	`title` text NOT NULL,
	`artist` text,
	`album` text,
	`track_no` integer,
	`duration_sec` real,
	`kind` text DEFAULT 'music' NOT NULL,
	`playback` text DEFAULT 'loop' NOT NULL,
	`cue_start_sec` real DEFAULT 0 NOT NULL,
	`gain_offset_db` real DEFAULT 0 NOT NULL,
	`loudness_lufs` real,
	`cover_path` text,
	`peaks_path` text,
	`cache_path` text,
	`cache_status` text DEFAULT 'pending' NOT NULL,
	`cache_error` text,
	`cached_from_size` integer,
	`cached_from_mtime_ms` integer,
	`missing` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tracks_source_path_uq` ON `tracks` (`source_path`);--> statement-breakpoint
CREATE INDEX `tracks_rel_dir_idx` ON `tracks` (`rel_dir`);--> statement-breakpoint
CREATE INDEX `tracks_kind_idx` ON `tracks` (`kind`);