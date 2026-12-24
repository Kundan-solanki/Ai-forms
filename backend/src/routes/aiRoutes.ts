import { Router } from 'express';
import {
  generateAiFormSchema,
  getAiQuota,
  handleGenerateAiForm,
  handleRefineAiForm,
  refineAiFormSchema,
} from '../controllers/aiController.js';
import { requireAuth } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validateRequest } from '../middleware/validate.js';
import { uuidParamSchema } from '../validators/coreValidators.js';

const router = Router();

router.use(requireAuth);

router.get('/quota', getAiQuota);
router.post(
  '/forms/generate',
  authRateLimiter,
  validateRequest({ body: generateAiFormSchema }),
  handleGenerateAiForm
);
router.post(
  '/forms/:id/refine',
  authRateLimiter,
  validateRequest({ params: uuidParamSchema, body: refineAiFormSchema }),
  handleRefineAiForm
);

export default router;
