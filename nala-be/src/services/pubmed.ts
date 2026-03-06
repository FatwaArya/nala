import { Effect } from "effect"
import { AIError } from "../errors"

const BASE = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils"
const MAX_QUERY_LENGTH = 200
const MAX_RESULTS = 5

export interface PubMedReference {
  readonly pmid: string
  readonly title: string
  readonly abstract: string
  readonly url: string
  readonly publishedDate?: string
}

function parseAbstractsFromXml(xml: string, idlist: string[]): PubMedReference[] {
  const urlBase = "https://pubmed.ncbi.nlm.nih.gov/"
  const articleBlocks = xml.split(/<PubmedArticle>/).slice(1)
  return idlist.map((id, i) => {
    const block = articleBlocks[i] ?? ""
    const titleMatch = block.match(/<ArticleTitle>([\s\S]*?)<\/ArticleTitle>/)
    const abstractMatch = block.match(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/)
    const pubDateMatch = block.match(/<PubDate[^>]*>([\s\S]*?)<\/PubDate>/)
    return {
      pmid: id,
      title: titleMatch ? decodeXml(titleMatch[1]) : "No title",
      abstract: abstractMatch ? decodeXml(abstractMatch[1]) : "",
      url: `${urlBase}${id}/`,
      publishedDate: pubDateMatch ? decodeXml(pubDateMatch[1]).trim() : undefined,
    }
  })
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
}

/** Fetch up to 5 PubMed references for a query (e.g. assessment text). No API key. Non-fatal: returns [] on failure. */
export const searchPubMed = (query: string): Effect.Effect<PubMedReference[]> => {
  const trimmed = query.trim().slice(0, MAX_QUERY_LENGTH)
  if (!trimmed) return Effect.succeed([])

  return Effect.tryPromise({
    try: async () => {
      const searchRes = await fetch(
        `${BASE}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(trimmed)}&retmax=${MAX_RESULTS}&retmode=json`
      )
      const searchJson = (await searchRes.json()) as { esearchresult?: { idlist?: string[] } }
      const idlist = searchJson?.esearchresult?.idlist ?? []
      if (idlist.length === 0) return []

      const idParam = idlist.join(",")
      const fetchRes = await fetch(
        `${BASE}/efetch.fcgi?db=pubmed&id=${idParam}&rettype=abstract&retmode=xml`
      )
      const xml = await fetchRes.text()
      return parseAbstractsFromXml(xml, idlist)
    },
    catch: () => new AIError({ reason: 'timeout', detail: 'PubMed fetch failed' }),
  }).pipe(Effect.catchTag('AIError', () => Effect.succeed([])))
}
