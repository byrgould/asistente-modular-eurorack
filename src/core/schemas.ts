import { z } from 'zod';

export const SignalTypeSchema = z.enum([
  'audio',
  'cv-pitch',
  'cv-mod',
  'gate',
  'trigger',
  'clock',
  'midi',
  'utility',
]);

export const PolaritySchema = z.enum([
  'unipolar-positive',
  'unipolar-negative',
  'bipolar',
  'digital',
  'audio',
  'passive',
]);

export const JackDirectionSchema = z.enum(['input', 'output', 'bidirectional']);

export const ControlTypeSchema = z.enum([
  'knob',
  'attenuverter',
  'switch',
  'button',
  'jumper',
  'menu',
  'touchplate',
]);

export const JackSpecSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1),
  direction: JackDirectionSchema,
  signalTypes: z.array(SignalTypeSchema).min(1),
  polarity: PolaritySchema.optional(),
  voltageRange: z.string().optional(),
  normalledFrom: z.string().optional(),
  group: z.string().optional(),
  description: z.string().trim().min(1),
});

export const ControlSpecSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1),
  type: ControlTypeSchema,
  range: z.string().optional(),
  options: z.array(z.string()).optional(),
  defaultValue: z.string().optional(),
  description: z.string().trim().min(1),
});

export const NormalizationSpecSchema = z.object({
  sourceJack: z.string().min(1),
  targetJack: z.string().min(1),
  brokenBy: z.string().min(1),
  note: z.string().min(1),
});

export const ModuleSpecSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  name: z.string().trim().min(1),
  manufacturer: z.string().trim().min(1),
  category: z.string().trim().min(1),
  hp: z.number().positive().optional(),
  revision: z.number().int().min(1),
  lastReviewed: z.string().min(1),
  sources: z.array(z.string()),
  summary: z.string().trim().min(1),
  roleInSystem: z.string().trim().min(1),
  jacks: z.array(JackSpecSchema).min(1),
  controls: z.array(ControlSpecSchema),
  normalizations: z.array(NormalizationSpecSchema),
  practicalNotes: z.array(z.string()),
});

export const RackInstanceSchema = z.object({
  instanceId: z.string().min(1),
  moduleId: z.string().min(1),
  alias: z.string().trim().min(1),
  active: z.boolean(),
  order: z.number().int().min(0),
  roleNote: z.string().optional(),
});

export const RackConfigSchema = z.object({
  schemaVersion: z.literal(1),
  name: z.string().trim().min(1),
  description: z.string(),
  instances: z.array(RackInstanceSchema),
});

export const EndpointRefSchema = z.object({
  instanceId: z.string().min(1),
  jackId: z.string().min(1),
});

export const PatchConnectionSchema = z.object({
  id: z.string().min(1),
  from: EndpointRefSchema,
  to: EndpointRefSchema,
  signalTypeOverride: SignalTypeSchema.optional(),
  note: z.string().optional(),
});

export const PatchControlStateSchema = z.object({
  instanceId: z.string().min(1),
  controlId: z.string().min(1),
  value: z.string(),
  note: z.string().optional(),
});

export const PatchDocumentSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  title: z.string().trim().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  tags: z.array(z.string()),
  goal: z.string(),
  personalNotes: z.string(),
  activeInstanceIds: z.array(z.string()),
  connections: z.array(PatchConnectionSchema),
  controlStates: z.array(PatchControlStateSchema),
});
