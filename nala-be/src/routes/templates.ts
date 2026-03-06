import { Hono } from 'hono'
import { Effect } from 'effect'
import { runHandler } from '../lib/run-handler'
import { z } from 'zod'
import { zValidator } from '@hono/zod-validator'
import { SupabaseAdmin, SupabaseLive } from '../services/Supabase'
import { DBError, ValidationError } from '../errors'
import { auditLog } from '../lib/audit'

const CreateTemplateSchema = z.object({
  name: z.string().min(1).max(120),
  subjective: z.string().default(''),
  objective: z.string().default(''),
  assessment: z.string().default(''),
  plan: z.string().default(''),
  isOrgTemplate: z.boolean().default(false), // true = org-level (admin only), false = personal
})

const UpdateTemplateSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  subjective: z.string().optional(),
  objective: z.string().optional(),
  assessment: z.string().optional(),
  plan: z.string().optional(),
})

type Env = {
  Bindings: {
    SUPABASE_URL: string
    SUPABASE_ANON_KEY: string
    SUPABASE_SERVICE_ROLE_KEY: string
  }
  Variables: {
    provider: any
  }
}

export const templates = new Hono<Env>()

const SupabaseLayer = (c: { env: Env['Bindings'] }) =>
  SupabaseLive({
    url: c.env.SUPABASE_URL,
    key: c.env.SUPABASE_ANON_KEY,
    adminKey: c.env.SUPABASE_SERVICE_ROLE_KEY,
  })

// GET / — list templates for provider's org (org + personal)
templates.get('/', async (c) => {
  const provider = c.get('provider')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('clinical_note_templates')
        .select('*')
        .eq('organisation_id', provider.organisation_id)
        .or(`provider_id.is.null,provider_id.eq.${provider.id}`)
        .order('created_at', { ascending: false }),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (error) return yield* Effect.fail(new DBError({ message: error.message }))
    return data ?? []
  }).pipe(Effect.provide(SupabaseLayer(c)))
  return runHandler(c, program)
})

// POST / — create template (org if admin/owner, else personal)
templates.post('/', zValidator('json', CreateTemplateSchema), async (c) => {
  const provider = c.get('provider')
  const body = c.req.valid('json')

  const isAdmin = provider.role === 'admin' || provider.role === 'owner'
  const providerId = body.isOrgTemplate && isAdmin ? null : provider.id

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    if (body.isOrgTemplate && !isAdmin) {
      return yield* Effect.fail(new ValidationError({ field: 'isOrgTemplate', message: 'Only admins can create org templates' }))
    }

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('clinical_note_templates')
        .insert({
          organisation_id: provider.organisation_id,
          provider_id: providerId,
          name: body.name,
          subjective: body.subjective ?? '',
          objective: body.objective ?? '',
          assessment: body.assessment ?? '',
          plan: body.plan ?? '',
          is_default: false,
        })
        .select()
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    yield* auditLog(provider.id, 'template.created', `clinical_note_templates/${data.id}`)
    return data
  }).pipe(Effect.provide(SupabaseLayer(c)))
  return runHandler(c, program)
})

// PATCH /:id — update template (owner or org admin)
templates.patch('/:id', zValidator('json', UpdateTemplateSchema), async (c) => {
  const provider = c.get('provider')
  const templateId = c.req.param('id')
  const body = c.req.valid('json')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: existing, error: fetchError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('clinical_note_templates')
        .select('id, organisation_id, provider_id')
        .eq('id', templateId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (fetchError || !existing) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Template not found' }))
    }

    if (existing.organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Template not found' }))
    }

    const isOwner = existing.provider_id === provider.id
    const isAdmin = provider.role === 'admin' || provider.role === 'owner'
    const isOrgTemplate = existing.provider_id === null

    if (!isOwner && !(isAdmin && isOrgTemplate)) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Forbidden' }))
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    }
    if (body.name !== undefined) updates.name = body.name
    if (body.subjective !== undefined) updates.subjective = body.subjective
    if (body.objective !== undefined) updates.objective = body.objective
    if (body.assessment !== undefined) updates.assessment = body.assessment
    if (body.plan !== undefined) updates.plan = body.plan

    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('clinical_note_templates')
        .update(updates)
        .eq('id', templateId)
        .select()
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    yield* auditLog(provider.id, 'template.updated', `clinical_note_templates/${templateId}`)
    return data
  }).pipe(Effect.provide(SupabaseLayer(c)))
  return runHandler(c, program)
})

// DELETE /:id — delete template
templates.delete('/:id', async (c) => {
  const provider = c.get('provider')
  const templateId = c.req.param('id')

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: existing, error: fetchError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('clinical_note_templates')
        .select('id, organisation_id, provider_id')
        .eq('id', templateId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (fetchError || !existing) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Template not found' }))
    }

    if (existing.organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Template not found' }))
    }

    const isOwner = existing.provider_id === provider.id
    const isAdmin = provider.role === 'admin' || provider.role === 'owner'
    const isOrgTemplate = existing.provider_id === null

    if (!isOwner && !(isAdmin && isOrgTemplate)) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Forbidden' }))
    }

    const { error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin.from('clinical_note_templates').delete().eq('id', templateId),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    yield* auditLog(provider.id, 'template.deleted', `clinical_note_templates/${templateId}`)
    return { deleted: true }
  }).pipe(Effect.provide(SupabaseLayer(c)))
  return runHandler(c, program)
})

// PATCH /:id/default — set as org default (admin only)
templates.patch('/:id/default', async (c) => {
  const provider = c.get('provider')
  const templateId = c.req.param('id')

  if (provider.role !== 'admin' && provider.role !== 'owner') {
    return c.json({ error: { _tag: 'AuthError', message: 'Forbidden' } }, 403)
  }

  const program = Effect.gen(function* () {
    const supabaseAdmin = yield* SupabaseAdmin

    const { data: existing, error: fetchError } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('clinical_note_templates')
        .select('id, organisation_id, provider_id')
        .eq('id', templateId)
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (fetchError || !existing) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Template not found' }))
    }

    if (existing.organisation_id !== provider.organisation_id) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Template not found' }))
    }

    if (existing.provider_id !== null) {
      return yield* Effect.fail(new ValidationError({ field: 'id', message: 'Only org templates can be set as default' }))
    }

    // Clear other defaults in org
    yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('clinical_note_templates')
        .update({ is_default: false })
        .eq('organisation_id', provider.organisation_id),
      catch: (e) => new DBError({ message: String(e) })
    })

    // Set this as default
    const { data, error } = yield* Effect.tryPromise({
      try: () => supabaseAdmin
        .from('clinical_note_templates')
        .update({ is_default: true, updated_at: new Date().toISOString() })
        .eq('id', templateId)
        .select()
        .single(),
      catch: (e) => new DBError({ message: String(e) })
    })

    if (error) return yield* Effect.fail(new DBError({ message: error.message }))

    yield* auditLog(provider.id, 'template.set_default', `clinical_note_templates/${templateId}`)
    return data
  }).pipe(Effect.provide(SupabaseLayer(c)))
  return runHandler(c, program)
})
