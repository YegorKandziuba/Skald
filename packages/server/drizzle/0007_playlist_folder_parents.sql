ALTER TABLE `playlist_folders` ADD `parent_id` integer REFERENCES playlist_folders(id) ON DELETE set null;
