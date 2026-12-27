import { Router } from 'express';
import { z } from 'zod';
import {
  listActivityLog,
  listTeamMembers,
  removeTeamMember,
  resendTeamInvite,
  revokeTeamInvite,
  sendTeamInvite,
} from '../controllers/teamController.js';
import { requireAuth } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { uuidParamSchema } from '../validators/coreValidators.js';

const router = Router();
router.use(requireAuth);

const inviteSchema = z.object({
  email: z.string().trim().email('Valid email address is required').toLowerCase(),
});

router.get('/members', listTeamMembers);
router.post('/invites', validateRequest({ body: inviteSchema }), sendTeamInvite);
router.post('/invites/:id/resend', validateRequest({ params: uuidParamSchema }), resendTeamInvite);
router.delete('/invites/:id', validateRequest({ params: uuidParamSchema }), revokeTeamInvite);
router.delete('/members/:id', validateRequest({ params: uuidParamSchema }), removeTeamMember);
router.get('/activity', listActivityLog);

export default router;
