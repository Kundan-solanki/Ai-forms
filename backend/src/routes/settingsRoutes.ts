import { Router } from 'express';
import {
  createApiKey,
  deleteAccount,
  exportTenantData,
  getServicesStatus,
  getSettings,
  revokeApiKey,
  sendTestEmail,
  updateOrgSettings,
  updateProfile,
} from '../controllers/settingsController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  createApiKeySchema,
  deleteAccountSchema,
  testEmailSchema,
  updateOrgSchema,
  updateProfileSchema,
  uuidParamSchema,
} from '../validators/coreValidators.js';

const router = Router();

router.use(requireAuth);

router.get('/', getSettings);
router.get('/services-status', getServicesStatus);
router.post('/test-email', validateRequest({ body: testEmailSchema }), sendTestEmail);
router.patch('/org', validateRequest({ body: updateOrgSchema }), updateOrgSettings);
router.patch('/profile', validateRequest({ body: updateProfileSchema }), updateProfile);
router.post('/api-keys', validateRequest({ body: createApiKeySchema }), createApiKey);
router.delete('/api-keys/:id', validateRequest({ params: uuidParamSchema }), revokeApiKey);
router.get('/export', exportTenantData);
router.delete('/account', validateRequest({ body: deleteAccountSchema }), deleteAccount);

export default router;
