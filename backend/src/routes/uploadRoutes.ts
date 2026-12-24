import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { validateRequest } from '../middleware/validate.js';
import { uploadImageBuffer } from '../services/cloudinaryService.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

const uploadQuerySchema = z.object({
  folder: z.enum(['hero-backgrounds', 'page-backgrounds', 'logos']).default('hero-backgrounds'),
});

router.post(
  '/image',
  requireAuth,
  validateRequest({ query: uploadQuerySchema }),
  upload.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) {
        throw new AppError('Image file is required.', 400);
      }
      const folder = String(req.query.folder || 'hero-backgrounds');
      const result = await uploadImageBuffer(
        req.file.buffer,
        req.file.mimetype,
        `${req.auth!.tenantId}/${folder}`
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
