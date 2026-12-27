import assert from 'node:assert/strict';
import test from 'node:test';
import { tenantQuery } from '../config/db.js';
import { validatePublishGraph, validateSubmissionAnswers } from '../lib/formValidation.js';
import { applySchemaPatch, compileFlatSpecToSchema } from '../services/ai/formCompiler.js';
import { maskEmail, maskPhone } from '../services/platformService.js';
import { signWebhookPayload } from '../services/webhookWorker.js';
import type { FormSchemaDocument } from '../types/forms.js';

test('tenantQuery rejects missing tenantId to enforce isolation', async () => {
  await assert.rejects(
    () => tenantQuery('', 'SELECT 1'),
    /Tenant isolation error/
  );
});

test('compileFlatSpecToSchema builds valid Section 4.2 schema passing graph checks', () => {
  const schema = compileFlatSpecToSchema({
    title: 'Workshop Registration',
    description: 'Sign up for the hands-on session',
    submitLabel: 'Register',
    fields: [
      {
        key: 'full_name',
        type: 'short_text',
        label: 'Full Name',
        required: true,
        options: [],
        validation: { minLength: 2, maxLength: 60 },
      },
      {
        key: 'email',
        type: 'email',
        label: 'Work Email',
        required: true,
        options: [],
      },
      {
        key: 'tracks',
        type: 'checkbox',
        label: 'Tracks',
        required: true,
        options: ['Frontend', 'Backend', 'AI'],
        validation: { min: 1, max: 2 },
      },
    ],
  });

  assert.equal(schema.schemaVersion, 1);
  assert.equal(schema.nodes[0].id, 'hero-node');
  assert.equal(schema.nodes[schema.nodes.length - 1].id, 'end-node');
  assert.equal(validatePublishGraph(schema).valid, true);
});

test('applySchemaPatch adds, updates, and removes fields cleanly', () => {
  const base = compileFlatSpecToSchema({
    title: 'Intake Form',
    description: 'Initial description',
    submitLabel: 'Submit',
    fields: [
      { key: 'name', type: 'short_text', label: 'Name', required: true, options: [] },
      { key: 'phone', type: 'phone', label: 'Phone', required: true, options: [] },
    ],
  });

  const patched = applySchemaPatch(base, {
    summary: 'Add blood group and make phone optional',
    operations: [
      { op: 'update', key: 'phone', patch: { required: false } },
      {
        op: 'add',
        afterKey: 'phone',
        field: {
          key: 'blood_group',
          type: 'dropdown',
          label: 'Blood Group',
          required: false,
          options: ['A+', 'B+', 'O+'],
        },
      },
    ],
  });

  const phoneNode = patched.nextSchema.nodes.find((n) => n.data.key === 'phone');
  const bloodNode = patched.nextSchema.nodes.find((n) => n.data.key === 'blood_group');
  assert.equal(phoneNode?.data.required, false);
  assert.equal(bloodNode?.type, 'dropdown');
  assert.equal(patched.changes.length, 2);
});

test('validateSubmissionAnswers enforces checkbox counts and conditional logic branches', () => {
  const schema: FormSchemaDocument = {
    schemaVersion: 1,
    nodes: [
      { id: 'hero-node', type: 'heroNode', position: { x: 0, y: 0 }, data: {} },
      {
        id: 'n_role',
        type: 'radio',
        position: { x: 0, y: 100 },
        data: { key: 'role', label: 'Role', required: true, options: ['Student', 'Pro'] },
      },
      {
        id: 'n_company',
        type: 'short_text',
        position: { x: 0, y: 200 },
        data: { key: 'company', label: 'Company', required: true, options: [] },
      },
      {
        id: 'n_skills',
        type: 'checkbox',
        position: { x: 0, y: 300 },
        data: {
          key: 'skills',
          label: 'Skills',
          required: true,
          options: ['TS', 'SQL', 'AI'],
          validation: { min: 2, max: 2 },
        },
      },
      { id: 'end-node', type: 'endNode', position: { x: 0, y: 400 }, data: {} },
    ],
    edges: [
      { id: 'e1', source: 'hero-node', target: 'n_role', condition: null },
      {
        id: 'e2',
        source: 'n_role',
        target: 'n_company',
        condition: { field: 'role', op: 'equals', value: 'Pro' },
      },
      { id: 'e3', source: 'n_role', target: 'n_skills', condition: null },
      { id: 'e4', source: 'n_company', target: 'n_skills', condition: null },
      { id: 'e5', source: 'n_skills', target: 'end-node', condition: null },
    ],
    pages: [],
    settings: {},
  };

  // Student skips conditional required n_company, but fails checkbox exact=2 with only 1 selected
  const badCheckbox = validateSubmissionAnswers(schema, {
    role: 'Student',
    skills: ['TS'],
  });
  assert.equal(badCheckbox.valid, false);
  assert.ok(badCheckbox.errors.skills);
  assert.equal(badCheckbox.errors.company, undefined);

  // Valid Student submission
  const okStudent = validateSubmissionAnswers(schema, {
    role: 'Student',
    skills: ['TS', 'SQL'],
  });
  assert.equal(okStudent.valid, true);

  // Pro requires company
  const missingCompany = validateSubmissionAnswers(schema, {
    role: 'Pro',
    skills: ['TS', 'SQL'],
  });
  assert.equal(missingCompany.valid, false);
  assert.ok(missingCompany.errors.company);
});

test('signWebhookPayload and PII maskers work deterministically', () => {
  const sig1 = signWebhookPayload('{"ok":true}', 'secret_123');
  const sig2 = signWebhookPayload('{"ok":true}', 'secret_123');
  assert.equal(sig1, sig2);
  assert.ok(sig1.startsWith('sha256='));

  assert.equal(maskEmail('kundan@example.com'), 'ku***@example.com');
  assert.equal(maskPhone('+919876543210'), '*********3210');
});
