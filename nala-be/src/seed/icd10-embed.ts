import { pipeline } from "@xenova/transformers"
import { createClient } from "@supabase/supabase-js"
import fs from "fs"
import path from "path"

function parseJsonc(content: string) {
  const withoutLineComments = content
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n")
  return JSON.parse(withoutLineComments)
}

async function fetchAllUnembedded(supabase: ReturnType<typeof createClient>) {
  const all: { id: string; code: string; description: string }[] = []
  const pageSize = 1000
  let from = 0

  while (true) {
    const { data, error } = await supabase
      .from("icd10_codes")
      .select("id, code, description")
      .is("embedding", null)
      .range(from, from + pageSize - 1)

    if (error) throw new Error(`Fetch failed: ${error.message}`)
    if (!data || data.length === 0) break

    all.push(...data)
    if (data.length < pageSize) break
    from += pageSize
  }

  return all
}

async function embed() {
  const wranglerPath = path.resolve(process.cwd(), "wrangler.jsonc")
  const config = parseJsonc(fs.readFileSync(wranglerPath, "utf8"))
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = config.vars

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error("❌ SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing in wrangler.jsonc vars")
    process.exit(1)
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

  console.log("⏳ Loading Supabase/gte-small model…")
  const extractor = await pipeline("feature-extraction", "Supabase/gte-small")

  const codes = await fetchAllUnembedded(supabase)

  if (codes.length === 0) {
    console.log("✅ All ICD-10 codes already have embeddings.")
    return
  }

  console.log(`🔢 Generating embeddings for ${codes.length} codes…`)

  const BATCH = 32
  const EMBED_DIM = 384
  let processed = 0

  for (let i = 0; i < codes.length; i += BATCH) {
    const batch = codes.slice(i, i + BATCH)
    const texts = batch.map((c) => `${c.code} ${c.description}`)

    const output = await extractor(texts, { pooling: "mean", normalize: true })

    const flat: number[] = Array.from(output.data as Float32Array)
    const embeddings: number[][] = []
    for (let j = 0; j < batch.length; j++) {
      embeddings.push(flat.slice(j * EMBED_DIM, (j + 1) * EMBED_DIM))
    }

    const updates = batch.map((item, j) => ({
      id: item.id,
      code: item.code,
      description: item.description,
      embedding: embeddings[j],
    }))

    const { error } = await supabase
      .from("icd10_codes")
      .upsert(updates, { onConflict: "id" })

    if (error) {
      console.error(`❌ Batch update failed at offset ${i}: ${error.message}`)
    } else {
      processed += batch.length
    }

    console.log(`  ${Math.min(i + BATCH, codes.length)} / ${codes.length}`)
  }

  console.log(`✅ Embedding complete — ${processed}/${codes.length} codes updated.`)
}

embed().catch((err) => {
  console.error("❌ Unexpected error:", err)
  process.exit(1)
})
