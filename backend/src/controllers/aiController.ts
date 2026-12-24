import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { tenantQuery } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  generateFormFromPrompt,
  getTenantAiQuotaStatus,
  refineFormSchemaWithAi,
} from '../services/ai/formGeneratorService.js';
import { formSchemaDocumentValidator } from '../validators/coreValidators.js';
import type { FormSchemaDocument } from '../types/forms.js';

export const generateAiFormSchema = z.object({
  prompt: z.string().trim().min(8, 'Describe the form in at least 8 characters.').max(1500),
  formName: z.string().trim().min(2).max(160).optional(),
  formTitle: z.string().trim().min(2).max(200).optional(),
});

export const refineAiFormSchema = z.object({
  instruction: z.string().trim().min(3, 'Enter a short instruction.').max(800),
  currentSchema: formSchemaDocumentValidator.optional(),
});

export async function getAiQuota(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const status = await getTenantAiQuotaStatus(req.auth!.tenantId);
    res.json(status);
  } catch (err) {
    next(err);
  }
}

export async function handleGenerateAiForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { prompt, formName, formTitle } = req.body as z.infer<typeof generateAiFormSchema>;
    const result = await generateFormFromPrompt({
      tenantId: req.auth!.tenantId,
      userId: req.auth!.userId,
      prompt,
      formName,
      formTitle,
    });

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function handleRefineAiForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const formId = String(req.params.id);
    const { instruction, currentSchema } = req.body as z.infer<typeof refineAiFormSchema>;

    let schemaToRefine = currentSchema as FormSchemaDocument | undefined;
    if (!schemaToRefine) {
      const { rows } = await tenantQuery<{ schema: FormSchemaDocument }>(
        req.auth!.tenantId,
        `SELECT fv.schema
         FROM forms f
         JOIN form_versions fv ON fv.id = f.current_version_id
         WHERE f.tenant_id = $1 AND f.id = $2`,
        [formId]
      );
      if (!rows[0]) throw new AppError('Form not found.', 404);
      schemaToRefine = rows[0].schema;
    }

    const result = await refineFormSchemaWithAi({
      tenantId: req.auth!.tenantId,
      userId: req.auth!.userId,
      formId,
      instruction,
      currentSchema: schemaToRefine,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
}
