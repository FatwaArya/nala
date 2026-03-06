import { Context, Layer } from "effect"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"

export interface SupabaseConfig {
  readonly url: string
  readonly key: string
  readonly adminKey: string
}

export class Supabase extends Context.Tag("Supabase")<
  Supabase,
  SupabaseClient
>() {}

export class SupabaseAdmin extends Context.Tag("SupabaseAdmin")<
  SupabaseAdmin,
  SupabaseClient
>() {}

export const SupabaseLive = (config: SupabaseConfig) =>
  Layer.mergeAll(
    Layer.succeed(Supabase, createClient(config.url, config.key)),
    Layer.succeed(SupabaseAdmin, createClient(config.url, config.adminKey))
  )
