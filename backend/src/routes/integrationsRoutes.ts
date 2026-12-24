import { Router } from 'express';
import { z } from 'zod';
import {
  createFormWebhook,
  deleteFormWebhook,
  getFormConnectors,
  listFormWebhooks,
  listWebhookDeliveries,
  testWebhook,
  updateFormConnectors,
  updateFormWebhook,
} from '../controllers/integrationsController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { uuidParamSchema } from '../validators/coreValidators.js';

const router = Router();
router.use(requireAuth);

const createWebhookSchema = z.object({
  url: z.string().trim().url('Valid https/http webhook URL is required'),
  secret: z.string().trim().min(8).max(120).optional(),
});

const updateWebhookSchema = z.object({
  url: z.string().trim().url().optional(),
  enabled: z.boolean().optional(),
});

const connectorsSchema = z.object({
  slackWebhookUrl: z.string().trim().url().or(z.literal('')).optional(),
  googleSheetWebhookUrl: z.string().trim().url().or(z.literal('')).optional(),
  notifyEmails: z.array(z.string().trim().email()).max(20).optional(),
  sendConfirmationEmail: z.boolean().optional(),
});

router.get('/forms/:id/webhooks', validateRequest({ params: uuidParamSchema }), listFormWebhooks);
router.post(
  '/forms/:id/webhooks',
  validateRequest({ params: uuidParamSchema, body: createWebhookSchema }),
  createFormWebhook
);
router.patch(
  '/webhooks/:id',
  validateRequest({ params: uuidParamSchema, body: updateWebhookSchema }),
  updateFormWebhook
);
router.delete('/webhooks/:id', validateRequest({ params: uuidParamSchema }), deleteFormWebhook);
router.get(
  '/webhooks/:id/deliveries',
  validateRequest({ params: uuidParamSchema }),
  listWebhookDeliveries
);
router.post('/webhooks/:id/test', validateRequest({ params: uuidParamSchema }), testWebhook);

router.get('/forms/:id/connectors', validateRequest({ params: uuidParamSchema }), getFormConnectors);
router.patch(
  '/forms/:id/connectors',
  validateRequest({ params: uuidParamSchema, body: connectorsSchema }),
  updateFormConnectors
);

export default router;
