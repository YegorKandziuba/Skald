CREATE TABLE `removed_tracks` (
	`path_key` text PRIMARY KEY NOT NULL,
	`source_path` text NOT NULL,
	`track_id` text NOT NULL,
	`title` text NOT NULL,
	`rel_dir` text NOT NULL,
	`file_size` integer NOT NULL,
	`mtime_ms` integer NOT NULL,
	`data` text NOT NULL,
	`file_missing` integer DEFAULT false NOT NULL,
	`removed_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `removed_tracks_size_mtime_idx` ON `removed_tracks` (`file_size`,`mtime_ms`);--> statement-breakpoint
CREATE INDEX `playlist_items_track_idx` ON `playlist_items` (`track_id`);