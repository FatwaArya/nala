import { Check, Loader2, Mic, Pause, Play, Square } from 'lucide-react'
import type { Session } from '../hooks/use-sessions'
import { useFinalizeSession } from '../hooks/use-sessions'
import { Button } from '#/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import type { ClinicalNoteTemplate } from '../hooks/use-templates'

interface ClinicalHeaderProps {
  session?: Session | null
  isMicRecording: boolean
  isMicPaused: boolean
  durationMs: number
  onStopRecording: () => void
  onPauseRecording: () => void
  onResumeRecording: () => void
  onStartNewSession: () => void
  busy?: boolean
  templates?: ClinicalNoteTemplate[]
  selectedTemplateId?: string | null
  onTemplateChange?: (templateId: string | null) => void
}

type Phase =
  | 'idle'
  | 'recording'
  | 'paused'
  | 'transitioning'
  | 'processing'
  | 'review'
  | 'complete'
  | 'error'

function derivePhase(
  session: Session | null | undefined,
  isMicRecording: boolean,
  isMicPaused: boolean,
  busy: boolean,
): Phase {
  if (!session) {
    return isMicRecording || isMicPaused || busy ? 'transitioning' : 'idle'
  }

  if (session.status === 'recording' || session.status === 'paused') {
    if (isMicRecording) return 'recording'
    if (isMicPaused) return 'paused'
    return 'transitioning'
  }

  return session.status as Phase
}

function formatMs(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

const PHASE_CONFIG: Record<
  Phase,
  { label: string; barColor: string; labelColor: string; pillBorder: string }
> = {
  idle: {
    label: 'Siap',
    barColor: 'bg-gray-300',
    labelColor: 'text-gray-400',
    pillBorder: 'border-gray-100',
  },
  recording: {
    label: 'Rekaman',
    barColor: 'bg-nala-teal',
    labelColor: 'text-nala-teal',
    pillBorder: 'border-nala-teal/20',
  },
  paused: {
    label: 'Dijeda',
    barColor: 'bg-amber-400',
    labelColor: 'text-amber-500',
    pillBorder: 'border-amber-200',
  },
  transitioning: {
    label: 'Menyiapkan…',
    barColor: 'bg-gray-300',
    labelColor: 'text-gray-400',
    pillBorder: 'border-gray-100',
  },
  processing: {
    label: 'Memproses',
    barColor: 'bg-nala-teal',
    labelColor: 'text-nala-teal',
    pillBorder: 'border-nala-teal/10',
  },
  review: {
    label: 'Siap Ditinjau',
    barColor: 'bg-nala-teal',
    labelColor: 'text-nala-teal',
    pillBorder: 'border-nala-teal/10',
  },
  complete: {
    label: 'Selesai',
    barColor: 'bg-emerald-400',
    labelColor: 'text-emerald-500',
    pillBorder: 'border-emerald-100',
  },
  error: {
    label: 'Gagal',
    barColor: 'bg-red-400',
    labelColor: 'text-red-500',
    pillBorder: 'border-red-200',
  },
}

const BAR_HEIGHTS = [12, 18, 14]

export const ClinicalHeader = ({
  session,
  isMicRecording,
  isMicPaused,
  durationMs,
  onStopRecording,
  onPauseRecording,
  onResumeRecording,
  onStartNewSession,
  busy,
  templates = [],
  selectedTemplateId = null,
  onTemplateChange,
}: ClinicalHeaderProps) => {
  const finalizeSession = useFinalizeSession()
  const phase = derivePhase(session, isMicRecording, isMicPaused, !!busy)
  const config = PHASE_CONFIG[phase]
  const showTimer = (phase === 'recording' || phase === 'paused') && durationMs > 0

  return (
    <header className="h-20 px-8 flex items-center justify-between shrink-0 border-b border-gray-200/40 bg-white/30 backdrop-blur-sm relative z-10">
      {/* Left: spacer */}
      <div className="flex items-center min-w-[100px]" />

      {/* Center: status pill */}
      <div
        className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-3 px-5 py-2 rounded-full bg-white/80 border shadow-sm transition-all duration-300 ${config.pillBorder}`}
      >
        <div className="flex items-center gap-1">
          {BAR_HEIGHTS.map((h, i) => (
            <div
              key={i}
              className={`w-1 rounded-full transition-all duration-300 ${config.barColor}`}
              style={{
                height: phase === 'recording' ? undefined : `${h}px`,
                animation:
                  phase === 'recording'
                    ? `header-wave 1.2s ease-in-out ${i * 0.2}s infinite`
                    : phase === 'processing'
                      ? `header-pulse 2s ease-in-out ${i * 0.3}s infinite`
                      : 'none',
              }}
            />
          ))}
        </div>

        <span
          className={`text-xs font-medium tracking-widest uppercase transition-colors duration-300 ${config.labelColor}`}
        >
          {config.label}
        </span>

        {showTimer && (
          <span
            className={`text-xs font-medium tabular-nums transition-colors duration-300 ${
              phase === 'paused' ? 'text-amber-400' : 'text-gray-600'
            }`}
          >
            {formatMs(durationMs)}
          </span>
        )}

        {phase === 'transitioning' && (
          <Loader2 className="w-3.5 h-3.5 text-gray-400 animate-spin" />
        )}
      </div>

      {/* Right: action buttons */}
      <div className="flex items-center gap-2 min-w-[100px] justify-end">
        {(phase === 'idle' || phase === 'review' || phase === 'complete' || phase === 'error') && (
          <>
            {templates.length > 0 && onTemplateChange && (
              <Select
                value={selectedTemplateId ?? ''}
                onValueChange={(v) => onTemplateChange(v === '' ? null : v)}
                disabled={phase !== 'idle' && phase !== 'complete' && phase !== 'error'}
              >
                <SelectTrigger className="w-[180px] rounded-full h-9 border-gray-200">
                  <SelectValue placeholder="Template" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">Kosong</SelectItem>
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.is_default ? `${t.name} (default)` : t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </>
        )}
        {phase === 'idle' && (
          <Button
            type="button"
            onClick={onStartNewSession}
            disabled={busy}
            className="rounded-full shadow-sm"
          >
            <Mic strokeWidth={1.5} className="w-4 h-4" />
            Mulai Rekaman
          </Button>
        )}

        {phase === 'recording' && (
          <>
            <Button
              type="button"
              variant="outline"
              onClick={onPauseRecording}
              disabled={busy}
              className="rounded-full shadow-sm"
            >
              <Pause strokeWidth={1.5} className="w-4 h-4" />
              Jeda
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={onStopRecording}
              disabled={busy}
              className="rounded-full shadow-sm text-gray-900 hover:text-gray-900"
            >
              <Square strokeWidth={1.5} className="w-4 h-4" />
              Akhiri
            </Button>
          </>
        )}

        {phase === 'paused' && (
          <>
            <Button
              type="button"
              onClick={onResumeRecording}
              disabled={busy}
              className="rounded-full shadow-sm"
            >
              <Play strokeWidth={1.5} className="w-4 h-4" />
              Lanjutkan
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={onStopRecording}
              disabled={busy}
              className="rounded-full shadow-sm text-gray-900 hover:text-gray-900"
            >
              <Square strokeWidth={1.5} className="w-4 h-4" />
              Akhiri
            </Button>
          </>
        )}

        {phase === 'transitioning' && (
          <span className="flex items-center gap-2 px-4 py-2 text-sm text-gray-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            Menyiapkan…
          </span>
        )}

        {phase === 'review' && (
          <>
            <Button
              type="button"
              onClick={() => session && finalizeSession.mutate(session.id)}
              disabled={finalizeSession.isPending}
              className="rounded-full shadow-sm"
            >
              <Check strokeWidth={1.5} className="w-4 h-4" />
              {finalizeSession.isPending ? 'Menyimpan…' : 'Simpan Sesi'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onStartNewSession}
              disabled={busy}
              className="rounded-full shadow-sm"
            >
              <Mic strokeWidth={1.5} className="w-4 h-4" />
              Sesi Baru
            </Button>
          </>
        )}

        {(phase === 'complete' || phase === 'error') && (
          <Button
            type="button"
            onClick={onStartNewSession}
            disabled={busy}
            className="rounded-full shadow-sm"
          >
            <Mic strokeWidth={1.5} className="w-4 h-4" />
            Sesi Baru
          </Button>
        )}
      </div>

      <style
        dangerouslySetInnerHTML={{
          __html: `
            @keyframes header-wave {
              0%, 100% { height: 8px; }
              50% { height: 20px; }
            }
            @keyframes header-pulse {
              0%, 100% { opacity: 0.4; }
              50% { opacity: 1; }
            }
          `,
        }}
      />
    </header>
  )
}
