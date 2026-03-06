import { Users, FileText, Settings } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useIsAuthenticated, useLogout } from '../hooks/use-auth-guard'
import { Button } from '#/components/ui/button'
import { SessionHistoryPanel } from './SessionHistoryPanel'

interface SidebarProps {
  activeSessionId?: string | null
  onSelectSession?: (sessionId: string | null) => void
  isRecording?: boolean
}

export const Sidebar = ({
  activeSessionId = null,
  onSelectSession,
  isRecording = false,
}: SidebarProps) => {
  const { isAuthenticated } = useIsAuthenticated()
  const logout = useLogout()

  if (!isAuthenticated) {
    return null
  }

  return (
    <aside className="flex shrink-0 bg-white/60 backdrop-blur-xl border-r border-white/80 shadow-sm z-10 h-screen">
      <div className="w-20 flex flex-col items-center py-8">
      <div className="mb-12">
        <Link to="/">
          <span className="text-xl font-medium tracking-tight text-nala-teal lowercase">
            nala
          </span>
        </Link>
      </div>

      <nav className="flex flex-col gap-8 w-full items-center flex-1">
        <Button
          variant="ghost"
          size="icon"
          className="text-gray-400 hover:text-nala-teal w-full justify-center"
        >
          <Users strokeWidth={1.5} className="w-5 h-5" />
        </Button>
        <Link to="/templates">
          <Button
            variant="ghost"
            size="icon"
            className="text-gray-400 hover:text-nala-teal w-full justify-center"
          >
            <FileText strokeWidth={1.5} className="w-5 h-5" />
          </Button>
        </Link>
        <Button
          variant="ghost"
          size="icon"
          className="text-gray-400 hover:text-nala-teal w-full justify-center mt-auto"
        >
          <Settings strokeWidth={1.5} className="w-5 h-5" />
        </Button>
      </nav>

      <div className="mt-8 pt-8 border-t border-gray-200/50 w-full flex flex-col items-center gap-3">
        <div className="w-10 h-10 rounded-full bg-nala-teal/10 text-nala-teal flex items-center justify-center font-normal text-sm border border-nala-teal/20">
          DR
        </div>
        <Button
          variant="ghost"
          size="xs"
          type="button"
          onClick={logout}
          className="text-[11px] text-gray-500 hover:text-nala-teal h-auto py-0"
        >
          Keluar
        </Button>
      </div>
      </div>

      {onSelectSession && (
        <SessionHistoryPanel
          activeSessionId={activeSessionId}
          onSelectSession={(id) => !isRecording && onSelectSession(id)}
        />
      )}
    </aside>
  )
}
