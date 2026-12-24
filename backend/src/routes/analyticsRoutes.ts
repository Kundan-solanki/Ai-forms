import { Router } from 'express';
import { exportFormAnalyticsCsv, getFormAnalytics } from '../controllers/analyticsController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { uuidParamSchema } from '../validators/coreValidators.js';

const router = Router();
router.use(requireAuth);

router.get('/forms/:id', validateRequest({ params: uuidParamSchema }), getFormAnalytics);
router.get(
  '/forms/:id/export',
  validateRequest({ params: uuidParamSchema }),
  exportFormAnalyticsCsv
);

export default router;
