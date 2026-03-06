import { createClient } from "@supabase/supabase-js"
import fs from "fs"
import path from "path"

type Icd10Row = {
  code: string
  description: string
  version: string
  is_billable: boolean
}

function parseJsonc(content: string) {
  const withoutLineComments = content
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n")

  return JSON.parse(withoutLineComments)
}

function parseCsvLine(line: string): string[] {
  const result: string[] = []
  let current = ""
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const char = line[i]

    if (char === '"') {
      inQuotes = !inQuotes
      continue
    }

    if (char === "," && !inQuotes) {
      result.push(current)
      current = ""
      continue
    }

    current += char
  }

  result.push(current)
  return result
}

async function seed() {
  const wranglerPath = path.resolve(process.cwd(), "wrangler.jsonc")
  const config = parseJsonc(fs.readFileSync(wranglerPath, "utf8"))
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = config.vars

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error("❌ SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing in wrangler.jsonc vars")
    process.exit(1)
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

  const csvPath = path.resolve(process.cwd(), "icd-10.csv")
  const csvContent = fs.readFileSync(csvPath, "utf8")
  const lines = csvContent.split(/\r?\n/).filter((line) => line.trim().length > 0)

  if (lines.length <= 1) {
    console.error("❌ icd-10.csv appears to be empty or missing data rows")
    process.exit(1)
  }

  const header = parseCsvLine(lines[0])
  header[0] = header[0].replace(/^\uFEFF/, "")

  const codeIdx = header.indexOf("CODE")
  const displayIdx = header.indexOf("DISPLAY")
  const versionIdx = header.indexOf("VERSION")

  if (codeIdx === -1 || displayIdx === -1) {
    console.error("❌ icd-10.csv must contain CODE and DISPLAY columns")
    process.exit(1)
  }

  const rows: Icd10Row[] = []

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i])
    const code = cols[codeIdx]?.trim()
    const description = cols[displayIdx]?.trim()
    const version = (versionIdx !== -1 ? cols[versionIdx] : undefined)?.trim() || "ICD10_2010"

    if (!code || !description) continue

    rows.push({
      code,
      description,
      version,
      is_billable: true,
    })
  }

  console.log(`🌱 Seeding ICD-10 library from icd-10.csv (${rows.length} rows)...`)

  const chunkSize = 500
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize)
    const { error } = await supabase.from("icd10_codes").upsert(chunk, { onConflict: "code" })

    if (error) {
      console.error(`❌ Seeding failed on chunk starting at row ${i}:`, error.message)
      process.exit(1)
    }

    console.log(`✅ Upserted ${Math.min(chunkSize, rows.length - i)} codes (total ${i + chunk.length}/${rows.length})`)
  }

  console.log("✅ ICD-10 seeding completed successfully.")
}

seed().catch((err) => {
  console.error("❌ Unexpected error while seeding ICD-10:", err)
  process.exit(1)
})
