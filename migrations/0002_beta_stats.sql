ALTER TABLE beta_applications ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0 CHECK(is_test IN (0,1));
-- Mark the explicitly labelled deployment smoke test without storing its email in Git.
UPDATE beta_applications SET is_test=1
WHERE json_extract(answers, '$.feedback') = 'Deployment smoke test: verify the application, D1 persistence, and both-platform invitation email. Survey values are test data.';
