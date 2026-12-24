import { Router } from 'express';
import {
  createForm,
  deleteForm,
  duplicateForm,
  getForm,
  listForms,
  listVersions,
  publishForm,
  restoreVersion,
  updateForm,
} from '../controllers/formsController.js';
import {
  exportEntriesCsv,
  listEntries,
  listFormDrafts,
} from '../controllers/entriesController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createFormSchema,
  publishFormSchema,
  updateFormSchema,
  uuidParamSchema,
} from '../validators/coreValidators.js';

const router = Router();

router.use(requireAuth);

router.get('/', listForms);
router.post('/', validateRequest({ body: createFormSchema }), createForm);
router.get('/:id', validateRequest({ params: uuidParamSchema }), getForm);
router.patch(
  '/:id',
  validateRequest({ params: uuidParamSchema, body: updateFormSchema }),
  updateForm
);
router.delete('/:id', validateRequest({ params: uuidParamSchema }), deleteForm);
router.post('/:id/duplicate', validateRequest({ params: uuidParamSchema }), duplicateForm);
router.post(
  '/:id/publish',
  validateRequest({ params: uuidParamSchema, body: publishFormSchema }),
  publishForm
);
router.get('/:id/versions', validateRequest({ params: uuidParamSchema }), listVersions);
router.post('/:id/versions/:versionId/restore', restoreVersion);
router.get('/:id/entries', validateRequest({ params: uuidParamSchema }), listEntries);
router.get('/:id/entries/export', validateRequest({ params: uuidParamSchema }), exportEntriesCsv);
router.get('/:id/drafts', validateRequest({ params: uuidParamSchema }), listFormDrafts);

export default router;
