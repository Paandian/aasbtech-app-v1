-- ADM-6: tenant profile and branding. The slug is the workspace identifier used by sign-in links; the existing tenant
-- is backfilled from its code, and the footer note mirrors the current hard-coded footer. The logo is a URL so this slice
-- does not add a second binary store; an uploaded logo can replace it when tenant onboarding lands.
ALTER TABLE `tenant`
  ADD COLUMN `slug` VARCHAR(32) NULL,
  ADD COLUMN `short_name` VARCHAR(120) NULL,
  ADD COLUMN `footer_note` VARCHAR(255) NULL,
  ADD COLUMN `logo_url` VARCHAR(512) NULL;

UPDATE `tenant`
SET `slug` = LOWER(`code`),
    `short_name` = `name`,
    `footer_note` = COALESCE(`footer_note`, 'Licensed Loss Adjusters & Investigators');

ALTER TABLE `tenant`
  MODIFY `slug` VARCHAR(32) NOT NULL,
  MODIFY `short_name` VARCHAR(120) NOT NULL;

CREATE UNIQUE INDEX `tenant_slug_key` ON `tenant` (`slug`);
