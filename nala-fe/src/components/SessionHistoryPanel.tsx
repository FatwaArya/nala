import { useState, useRef, useEffect } from 'react'
import { Clock, Pencil } from 'lucide-react'
import { useSessions, useUpdateSession } from '../hooks/use-sessions'
import type { Session } from '../hooks/use-sessions'
import { Input } from '#/components/ui/input'
import { Badge } from '#/components/ui/badge'

interface SessionHistoryPanelProps {
  activeSessionId: string | null
  onSelectSession: (sessionId: string) => void
}

const STATUS_LABELS: Record<Session['status'], string> = {
  recording: 'Rekaman',
  paused: 'Dijeda',
  processing: 'Memproses',
  review: 'Review',
  complete: 'Selesai',
  error: 'Gagal',
}

const STATUS_COLORS: Record<Session['status'], string> = {
  recording: 'bg-red-100 text-red-700',
  paused: 'bg-amber-100 text-amber-700',
  processing: 'bg-blue-100 text-blue-700',
  review: 'bg-nala-teal/10 text-nala-teal',
  complete: 'bg-nala-mint/20 text-nala-teal',
  error: 'bg-red-100 text-red-700',
}

function groupByDate(sessions: Session[]) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)

  const groups: { label: string; sessions: Session[] }[] = []
  const map = new Map<string, Session[]>()

  for (const s of sessions) {
    const d = new Date(s.created_at)
    d.setHours(0, 0, 0, 0)

    let label: string
    if (d.getTime() === today.getTime()) {
      label = 'Hari ini'
    } else if (d.getTime() === yesterday.getTime()) {
      label = 'Kemarin'
    } else {
      label = d.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    }

    if (!map.has(label)) {
      map.set(label, [])
    }
    map.get(label)!.push(s)
  }

  for (const [label, items] of map.entries()) {
    groups.push({ label, sessions: items })
  }

  return groups
}

function SessionHistoryItem({
  session,
  isActive,
  onSelect,
}: {
  session: Session
  isActive: boolean
  onSelect: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState(session.patient_ref ?? '')
  const inputRef = useRef<HTMLInputElement>(null)
  const updateSession = useUpdateSession()

  const time = new Date(session.created_at).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  })
  const displayName = session.patient_ref?.trim() || `Sesi ${time}`

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  const handleSave = () => {
    setEditing(false)
    const trimmed = editValue.trim()
    const prev = session.patient_ref ?? ''
    if (trimmed !== prev) {
      updateSession.mutate({
        sessionId: session.id,
        patient_ref: trimmed,
      })
    }
  }

  return (
    <div
      className={`w-full text-left rounded-lg px-2 py-1.5 transition-colors border ${
        isActive
          ? 'bg-nala-teal/5 border-nala-teal/20'
          : 'hover:bg-gray-50 border-transparent'
      }`}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onSelect}
        onKeyDown={(e) => e.key === 'Enter' && onSelect()}
        className="cursor-pointer outline-none"
      >
        <div className="flex items-center justify-between gap-2">
          {editing ? (
            <Input
              ref={inputRef}
              type="text"
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={handleSave}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave()
                if (e.key === 'Escape') {
                  setEditValue(session.patient_ref ?? '')
                  setEditing(false)
                }
              }}
              onClick={(e) => e.stopPropagation()}
              placeholder="Nama rekaman"
              className="flex-1 min-w-0 text-[11px] font-medium h-auto py-0.5 px-1.5 rounded border-nala-teal/30 focus:ring-nala-teal"
            />
          ) : (
            <span
              className="flex-1 text-[11px] font-medium text-gray-800 truncate min-w-0 group flex items-center gap-1"
              onClick={(e) => {
                e.stopPropagation()
                setEditValue(session.patient_ref ?? '')
                setEditing(true)
              }}
            >
              {displayName}
              <Pencil className="w-3 h-3 text-gray-400 opacity-0 group-hover:opacity-100 shrink-0 transition-opacity" />
            </span>
          )}
          <Badge
            variant="secondary"
            className={`text-[9px] shrink-0 px-1 py-0 ${STATUS_COLORS[session.status]}`}
          >
            {STATUS_LABELS[session.status]}
          </Badge>
        </div>
        <div className="flex items-center gap-1 mt-0.5 text-[10px] text-gray-400">
          <Clock className="w-3 h-3" strokeWidth={1.5} />
          <span>{time}</span>
          <span className="text-gray-300">·</span>
          <span>{session.note_format}</span>
        </div>
      </div>
    </div>
  )
}

export function SessionHistoryPanel({
  activeSessionId,
  onSelectSession,
}: SessionHistoryPanelProps) {
  const { data, isLoading } = useSessions()
  const sessions = data ?? []
  const groups = groupByDate(sessions)

  return (
    <aside className="w-44 shrink-0 bg-white/95 backdrop-blur-sm border-r border-gray-100 shadow-lg flex flex-col overflow-hidden rounded-r-xl">
      <div className="flex items-center px-3 py-2.5 border-b border-gray-100 shrink-0">
        <h3 className="text-[10px] font-semibold text-gray-700 uppercase tracking-wider truncate">Riwayat</h3>
      </div>

      <div
        className="flex-1 overflow-y-auto px-2 py-2 space-y-3"
        style={{
          scrollbarWidth: 'thin',
          scrollbarColor: '#E5E7EB transparent',
        }}
      >
        {isLoading ? (
          <div className="text-sm text-gray-400 text-center py-8">
            Memuat riwayat…
          </div>
        ) : sessions.length === 0 ? (
          <div className="text-sm text-gray-400 text-center py-8">
            Belum ada riwayat sesi.
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.label}>
              <div className="text-[9px] font-bold uppercase tracking-wider text-gray-400 px-1 mb-1.5 truncate">
                {group.label}
              </div>
              <div className="space-y-1">
                {group.sessions.map((s) => (
                  <SessionHistoryItem
                    key={s.id}
                    session={s}
                    isActive={s.id === activeSessionId}
                    onSelect={() => onSelectSession(s.id)}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </aside>
  )
}
