import { StateGraph } from "@langchain/langgraph"
import { StateAnnotation } from "./state"
import type { PipelineConfig } from "./nodes"
import { createNodes } from "./nodes"
import { createClient } from "@supabase/supabase-js"
import { logger } from "../lib/logger"

export type PipelineProgressEvent =
  | { stage: "transcription"; progress?: number }
  | { stage: "ner" }
  | { stage: "soap"; subjective?: string; objective?: string; assessment?: string; plan?: string }
  | { stage: "icd"; codes?: Array<{ code: string; description: string; probability: number }> }
  | { stage: "alerts"; alerts?: Array<{ category: string; severity: string; message: string }> }
  | { stage: "complete" }

export function createPipeline(config: PipelineConfig) {
  const nodes = createNodes(config)

  const supabase = createClient(config.supabase.url, config.supabase.serviceKey)

  function withCheckpoint(
    nodeName: string,
    fn: (state: typeof StateAnnotation.State) => Promise<Partial<typeof StateAnnotation.State>>,
  ) {
    return async (
      state: typeof StateAnnotation.State,
    ): Promise<Partial<typeof StateAnnotation.State>> => {
      // On entry: check if this node's output field is already in DB
      const { data, error } = await supabase
        .from('session_checkpoints')
        .select('output')
        .eq('session_id', state.sessionId)
        .eq('node_name', nodeName)
        .single()

      if (!error && data?.output) {
        logger.info('Resuming from checkpoint', {
          sessionId: state.sessionId,
          nodeName,
        })
        return data.output as Partial<typeof StateAnnotation.State>
      }

      // Run the node
      const result = await fn(state)

      // Persist result
      await supabase
        .from('session_checkpoints')
        .upsert(
          {
            session_id: state.sessionId,
            node_name: nodeName,
            output: result,
          },
          { onConflict: 'session_id,node_name' },
        )

      return result
    }
  }

  const builder = new StateGraph(StateAnnotation)
    .addNode("transcribeNode", withCheckpoint("transcribeNode", nodes.transcribeNode))
    .addNode("cleanNode", withCheckpoint("cleanNode", nodes.cleanNode))
    .addNode("skipClean", async (state) => ({
      cleanedTranscript: state.rawTranscript ?? "",
    }))
    .addNode("soapNode", withCheckpoint("soapNode", nodes.soapNode))
    .addNode("clarifyNode", withCheckpoint("clarifyNode", nodes.clarifyNode))
    .addNode("icd10Node", withCheckpoint("icd10Node", nodes.icd10Node))
    .addNode("pubmedNode", withCheckpoint("pubmedNode", nodes.pubmedNode))
    .addNode("alertsNode", withCheckpoint("alertsNode", nodes.alertsNode))

  // Entry
  builder.addEdge("__start__", "transcribeNode")

  // Conditionally bypass cleanNode if Deepgram confidence is high enough
  builder.addConditionalEdges("transcribeNode", (state) => {
    const CONFIDENCE_THRESHOLD = 0.88
    if (
      state.transcriptConfidence !== null &&
      state.transcriptConfidence >= CONFIDENCE_THRESHOLD
    ) {
      // Bypass cleanNode: copy rawTranscript to cleanedTranscript directly
      return "skipClean"
    }
    return "cleanNode"
  })

  // Clean or direct pass-through both feed into SOAP
  builder.addEdge("cleanNode", "soapNode")
  builder.addEdge("skipClean", "soapNode")

  // Fan-out from SOAP into truly parallel branches
  builder.addEdge("soapNode", "clarifyNode")
  builder.addEdge("soapNode", "icd10Node")
  builder.addEdge("soapNode", "pubmedNode")

  // alerts MUST wait for icd10
  builder.addEdge("icd10Node", "alertsNode")

  // Terminal nodes feeding into __end__
  builder.addEdge("clarifyNode", "__end__")
  builder.addEdge("alertsNode", "__end__")
  builder.addEdge("pubmedNode", "__end__")

  return builder.compile()
}

export async function* streamPipelineWithProgress(
  config: PipelineConfig,
  input: { sessionId: string; audioPath: string },
  onProgress?: (event: PipelineProgressEvent) => void
): AsyncGenerator<Record<string, unknown>, void, unknown> {
  const graph = createPipeline(config)

  for await (const chunk of await graph.stream(input, {
    streamMode: "values",
  })) {
    const lastKey = Object.keys(chunk).pop()
    if (lastKey && chunk[lastKey as keyof typeof chunk]) {
      const state = chunk[lastKey as keyof typeof chunk] as Record<string, unknown>

      if (state.rawTranscript && !state.cleanedTranscript) {
        onProgress?.({ stage: "transcription" })
      }
      if (state.soapNotes) {
        onProgress?.({
          stage: "soap",
          subjective: (state.soapNotes as { subjective?: string }).subjective,
          objective: (state.soapNotes as { objective?: string }).objective,
          assessment: (state.soapNotes as { assessment?: string }).assessment,
          plan: (state.soapNotes as { plan?: string }).plan,
        })
      }
      if (state.icd10Candidates) {
        onProgress?.({
          stage: "icd",
          codes: (state.icd10Candidates as Array<{ code: string; description: string; probability?: number }>).map(
            (c) => ({ code: c.code, description: c.description, probability: c.probability ?? 0.8 })
          ),
        })
      }
      if (state.alerts) {
        onProgress?.({
          stage: "alerts",
          alerts: state.alerts as Array<{ category: string; severity: string; message: string }>,
        })
      }
      if (state.finalReport) {
        onProgress?.({ stage: "complete" })
      }
    }
    yield chunk
  }
}
