-- Per-user login preference for the TAT attention dialog. The acknowledgement is not a global setting: one busy user
-- may turn it off without silencing the rest of the firm.

ALTER TABLE `user`
    ADD COLUMN `tat_alerts_on_login` BOOLEAN NOT NULL DEFAULT true AFTER `mfa_secret_enc`;
