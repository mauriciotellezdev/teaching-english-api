-- Keep existing student and lesson references valid while moving to three broad levels.
UPDATE students SET level_id = 3 WHERE level_id IN (4, 5);
UPDATE lessons SET level_id = 3 WHERE level_id IN (4, 5);
DELETE FROM levels WHERE id IN (4, 5);

UPDATE levels SET code = '1', sort_order = 10, label = '1 - Beginner',
  description = 'Foundational vocabulary, simple sentences, and predictable reading'
  WHERE id = 1;
UPDATE levels SET code = '2', sort_order = 20, label = '2 - Intermediate',
  description = 'Short situational passages and everyday vocabulary'
  WHERE id = 2;
UPDATE levels SET code = '3', sort_order = 30, label = '3 - Advanced',
  description = 'Longer passages, varied sentence structures, and more natural English'
  WHERE id = 3;
