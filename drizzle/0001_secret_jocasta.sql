CREATE TABLE `account_link_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_account_link_token_hash` ON `account_link_challenges` (`token_hash`);--> statement-breakpoint
CREATE INDEX `idx_account_link_expiry` ON `account_link_challenges` (`expires_at`);--> statement-breakpoint
CREATE TABLE `auth_identities` (
	`id` text PRIMARY KEY NOT NULL,
	`provider` text NOT NULL,
	`subject` text NOT NULL,
	`owner` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_auth_identities_provider_subject` ON `auth_identities` (`provider`,`subject`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_auth_identities_provider_owner` ON `auth_identities` (`provider`,`owner`);--> statement-breakpoint
CREATE INDEX `idx_auth_identities_owner` ON `auth_identities` (`owner`);