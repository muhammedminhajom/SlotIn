ALTER TABLE slotin.profiles ADD COLUMN theme_preference text CHECK (theme_preference IN ('light','dark','system'));
