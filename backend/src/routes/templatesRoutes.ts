import { Router } from 'express';
import { z } from 'zod';
import {
  createTemplate,
  deleteTemplate,
  listTemplates,
  useTemplate,
} from '../controllers/templatesController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { formSchemaDocumentValidator, uuidParamSchema } from '../validators/coreValidators.js';

const router = Router();
router.use(requireAuth);

const createTemplateSchema = z.object({
  name: z.string().trim().min(2).max(160),
  category: z
    .enum([
      'feedback',
      'lead_capture',
      'event',
      'job_application',
      'admission',
      'contact_us',
      'survey',
      'quiz',
      'custom',
    ])
    .default('custom'),
  formId: z.string().uuid().optional(),
  schema: formSchemaDocumentValidator.optional(),
});

router.get('/', listTemplates);
router.post('/', validateRequest({ body: createTemplateSchema }), createTemplate);
router.post('/:id/use', useTemplate);
router.delete('/:id', validateRequest({ params: uuidParamSchema }), deleteTemplate);

export default router;
