-- The pre-ADM-6 tenant name was the internal label "AASB Adjusters". The footer now shows the legal name, so correct the
-- existing AASB row while leaving any other tenant untouched. Only the old default is replaced.
UPDATE `tenant`
SET `name` = 'Associated Adjusters Sdn Bhd',
    `short_name` = 'AASB'
WHERE `code` = 'AASB'
  AND `name` = 'AASB Adjusters';
