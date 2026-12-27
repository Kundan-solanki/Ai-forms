import { Router } from 'express';
import { z } from 'zod';
import {
  deleteContact,
  getContactDetail,
  importContacts,
  listContacts,
  mergeContacts,
  updateContact,
  upsertContact,
} from '../controllers/contactsController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { uuidParamSchema } from '../validators/coreValidators.js';

const router = Router();
router.use(requireAuth);

const upsertContactSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  name: z.string().trim().max(160).optional(),
  phone: z.string().trim().max(40).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  notes: z.string().max(5000).optional(),
});

const updateContactSchema = z.object({
  name: z.string().trim().max(160).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  notes: z.string().max(5000).optional(),
});

const mergeSchema = z.object({
  primaryId: z.string().uuid(),
  duplicateIds: z.array(z.string().uuid()).min(1).max(20),
});

const importSchema = z.object({
  contacts: z.array(upsertContactSchema).min(1).max(500),
});

router.get('/', listContacts);
router.post('/', validateRequest({ body: upsertContactSchema }), upsertContact);
router.post('/merge', validateRequest({ body: mergeSchema }), mergeContacts);
router.post('/import', validateRequest({ body: importSchema }), importContacts);
router.get('/:id', validateRequest({ params: uuidParamSchema }), getContactDetail);
router.patch(
  '/:id',
  validateRequest({ params: uuidParamSchema, body: updateContactSchema }),
  updateContact
);
router.delete('/:id', validateRequest({ params: uuidParamSchema }), deleteContact);

export default router;
