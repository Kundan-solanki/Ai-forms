import { Router } from 'express';
import {
  acceptInvite,
  changePassword,
  forgotPassword,
  getInviteInfo,
  getMe,
  login,
  logout,
  refresh,
  register,
  resendVerification,
  resetPassword,
  revokeAll,
  verifyEmail,
} from '../controllers/authController.js';
import { requireAuth } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validateRequest } from '../middleware/validate.js';
import {
  acceptInviteSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
} from '../validators/authValidators.js';

const router = Router();

router.post('/register', authRateLimiter, validateRequest({ body: registerSchema }), register);
router.post('/login', authRateLimiter, validateRequest({ body: loginSchema }), login);
router.post('/refresh', refresh);
router.post('/logout', logout);
router.post('/revoke-all', requireAuth, revokeAll);
router.post('/forgot', authRateLimiter, validateRequest({ body: forgotPasswordSchema }), forgotPassword);
router.post('/reset', authRateLimiter, validateRequest({ body: resetPasswordSchema }), resetPassword);
router.post('/verify', validateRequest({ body: verifyEmailSchema }), verifyEmail);
router.get('/invite-info', getInviteInfo);
router.post('/accept-invite', authRateLimiter, validateRequest({ body: acceptInviteSchema }), acceptInvite);
router.post('/resend-verification', requireAuth, resendVerification);
router.post('/change-password', requireAuth, validateRequest({ body: changePasswordSchema }), changePassword);
router.get('/me', requireAuth, getMe);

export default router;
