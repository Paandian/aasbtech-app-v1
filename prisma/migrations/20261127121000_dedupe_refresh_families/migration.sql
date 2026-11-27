-- One-off cleanup after the sign-in rule change: a browser that signed in repeatedly left several active
-- refresh-token families behind. Keep the newest family for each user + device + address and revoke the older ones.
-- The same rule now runs on every sign-in, so this cannot accumulate again.
UPDATE `refresh_token` rt
JOIN (
  SELECT user_id,
         user_agent,
         ip,
         MAX(created_at) AS newest
  FROM `refresh_token`
  WHERE revoked_at IS NULL
    AND expires_at > UTC_TIMESTAMP(3)
  GROUP BY user_id, user_agent, ip
  HAVING COUNT(DISTINCT family_id) > 1
) keep
  ON keep.user_id = rt.user_id
 AND (keep.user_agent = rt.user_agent OR (keep.user_agent IS NULL AND rt.user_agent IS NULL))
 AND (keep.ip = rt.ip OR (keep.ip IS NULL AND rt.ip IS NULL))
SET rt.revoked_at = UTC_TIMESTAMP(3)
WHERE rt.revoked_at IS NULL
  AND rt.expires_at > UTC_TIMESTAMP(3)
  AND rt.created_at < keep.newest;
