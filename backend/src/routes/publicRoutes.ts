import { Router } from 'express';
import multer from 'multer';
import {
  getPublicForm,
  recordPublicEvent,
  requestOtp,
  savePrivateDraft,
  submitPublicForm,
  uploadPublicFormFile,
  verifyOtp,
  verifyPrivateAccess,
} from '../controllers/publicController.js';
import { otpRateLimiter, publicSubmitLimiter } from '../middleware/rateLimit.js';
import { validateRequest } from '../middleware/validate.js';
import {
  otpRequestSchema,
  otpVerifySchema,
  privateAccessVerifySchema,
  publicEventSchema,
  saveDraftSchema,
  submitPublicFormSchema,
} from '../validators/coreValidators.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

router.get('/forms/:slug', getPublicForm);
router.post(
  '/forms/:slug/access',
  otpRateLimiter,
  validateRequest({ body: privateAccessVerifySchema }),
  verifyPrivateAccess
);
router.post(
  '/forms/:slug/otp/request',
  otpRateLimiter,
  validateRequest({ body: otpRequestSchema }),
  requestOtp
);
router.post(
  '/forms/:slug/otp/verify',
  otpRateLimiter,
  validateRequest({ body: otpVerifySchema }),
  verifyOtp
);
router.put(
  '/forms/:slug/draft',
  validateRequest({ body: saveDraftSchema }),
  savePrivateDraft
);
router.post(
  '/forms/:slug/upload',
  publicSubmitLimiter,
  upload.single('file'),
  uploadPublicFormFile
);
router.post(
  '/forms/:slug/submit',
  publicSubmitLimiter,
  validateRequest({ body: submitPublicFormSchema }),
  submitPublicForm
);
router.post(
  '/events',
  publicSubmitLimiter,
  validateRequest({ body: publicEventSchema }),
  recordPublicEvent
);

export default router;
