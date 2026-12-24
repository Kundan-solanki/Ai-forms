import { Router } from 'express';
import {
  bulkUpdateEntries,
  deleteEntry,
  listAllDrafts,
  listEntries,
  updateEntry,
} from '../controllers/entriesController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  bulkEntrySchema,
  updateEntrySchema,
  uuidParamSchema,
} from '../validators/coreValidators.js';

const router = Router();

router.use(requireAuth);

router.get('/', listEntries);
router.get('/drafts', listAllDrafts);
router.post('/bulk', validateRequest({ body: bulkEntrySchema }), bulkUpdateEntries);
router.patch(
  '/:id',
  validateRequest({ params: uuidParamSchema, body: updateEntrySchema }),
  updateEntry
);
router.delete('/:id', validateRequest({ params: uuidParamSchema }), deleteEntry);

export default router;
