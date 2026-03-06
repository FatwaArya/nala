import {
  Check,
  X,
  Layers,
  Activity,
  Calendar,
  CheckCircle,
  MessageSquarePlus,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { useDiagnose, useAcknowledgeAlert, useUpdateCodeSuggestion } from '../hooks/use-clinical';
import { useSession, type Session } from '../hooks/use-sessions';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/query-keys';
import { Card, CardHeader, CardTitle, CardContent } from '#/components/ui/card';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import type { TrackedQuestion } from '@/types/liveAnalysis';
import type { LiveClinicalEntities } from '@/types/liveAnalysis';
import { EMPTY_ENTITIES } from '@/types/liveAnalysis';

interface IntelligencePaneProps {
  sessionId?: string;
  assessmentText?: string;
  questions?: TrackedQuestion[];
  entities?: LiveClinicalEntities;
  sessionStatus?: Session['status'];
  onAskQuestion?: (questionId: string) => void;
  onDismissQuestion?: (questionId: string) => void;
}

type CodeItem = {
  id?: string
  code: string
  description: string
  probability: number
  is_billable?: boolean
  status?: 'pending' | 'accepted' | 'rejected'
}

export const IntelligencePane = ({
  sessionId,
  assessmentText = '',
  questions,
  entities,
  sessionStatus,
  onAskQuestion,
  onDismissQuestion,
}: IntelligencePaneProps) => {
  const safeSessionId = sessionId ?? '';
  const queryClient = useQueryClient()
  const { data: session } = useSession(safeSessionId);
  const alerts = session?.clinical_alerts ?? [];

  const liveEntities = entities ?? EMPTY_ENTITIES;

  const effectiveAssessment =
    assessmentText || session?.clinical_notes?.assessment || '';

  const diagnose = useDiagnose();
  const acknowledgeAlert = useAcknowledgeAlert();
  const updateCodeSuggestion = useUpdateCodeSuggestion();

  const codes: CodeItem[] = (session?.code_suggestions ?? []).filter((c) => c.status !== 'rejected');
  const canFetchIcd = effectiveAssessment.length >= 10 && !!safeSessionId;

  const hasVitals =
    !!liveEntities.vitals.bloodPressure ||
    !!liveEntities.vitals.heartRate ||
    !!liveEntities.vitals.temperature ||
    !!liveEntities.vitals.oxygenSaturation ||
    !!liveEntities.vitals.respiratoryRate;
  const hasSymptoms = liveEntities.symptoms.length > 0;
  const hasMedications = liveEntities.medications.length > 0;
  const hasAllergies = liveEntities.allergies.length > 0;
  const hasHistory = liveEntities.medicalHistory.length > 0;
  const hasChiefComplaint = !!liveEntities.chiefComplaint;

  const hasEntityContext =
    hasVitals || hasSymptoms || hasMedications || hasAllergies || hasHistory || hasChiefComplaint;

  const hasLiveData = Boolean(codes?.length || alerts.length || hasEntityContext);
  const trackedQuestions: TrackedQuestion[] = questions ?? [];

  const connectionLabel =
    sessionStatus === 'recording' || sessionStatus === 'paused'
      ? hasLiveData
        ? 'TERHUBUNG'
        : 'MEREKAM'
      : hasLiveData
        ? 'TERHUBUNG'
        : 'DEMO';

  return (
    <section className="w-5/12 flex flex-col gap-5">
      <Card className="flex-1 flex flex-col overflow-hidden rounded-2xl border-gray-100">
        <CardHeader className="flex flex-row items-center justify-between px-5 py-4 border-b border-gray-50 space-y-0">
          <CardTitle className="text-base font-medium text-gray-800 flex items-center gap-2">
            <Layers strokeWidth={1.5} className="w-5 h-5 text-nala-teal" />
            Informasi Terdeteksi
          </CardTitle>
          <Badge variant="secondary" className="bg-nala-mint/20 text-nala-teal font-semibold">
            {connectionLabel}
          </Badge>
        </CardHeader>

        <CardContent
          className="p-5 space-y-6 overflow-y-auto flex-1"
          style={{ scrollbarWidth: 'thin', scrollbarColor: '#E5E7EB transparent' }}
        >
          {/* Contextual Flags – live entities-backed context */}
          <div>
            <span className="text-xs font-semibold text-gray-400 uppercase tracking-widest block mb-3">
              Konteks & Pemicu
            </span>
            {hasEntityContext ? (
              <div className="space-y-3">
                {hasChiefComplaint && (
                  <div className="p-3 bg-nala-gray rounded-xl border border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Activity strokeWidth={1.5} className="w-5 h-5 text-gray-400" />
                      <div className="flex flex-col">
                        <span className="text-xs font-semibold uppercase tracking-widest text-gray-500">
                          Keluhan Utama
                        </span>
                        <span className="text-sm text-gray-700 line-clamp-2">
                          {liveEntities.chiefComplaint}
                        </span>
                      </div>
                    </div>
                    <CheckCircle strokeWidth={1.5} className="w-5 h-5 text-nala-mint" />
                  </div>
                )}

                {hasVitals && (
                  <div className="p-3 bg-nala-gray rounded-xl border border-gray-100 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Calendar strokeWidth={1.5} className="w-5 h-5 text-gray-400" />
                      <div className="flex flex-wrap gap-2 text-xs text-gray-700">
                        {liveEntities.vitals.bloodPressure && (
                          <span className="inline-flex items-center rounded-full bg-white px-2 py-1 border border-gray-200">
                            BP{' '}
                            {liveEntities.vitals.bloodPressure.systolic}/
                            {liveEntities.vitals.bloodPressure.diastolic}
                          </span>
                        )}
                        {liveEntities.vitals.heartRate && (
                          <span className="inline-flex items-center rounded-full bg-white px-2 py-1 border border-gray-200">
                            HR {liveEntities.vitals.heartRate.value}
                            {liveEntities.vitals.heartRate.unit
                              ? ` ${liveEntities.vitals.heartRate.unit}`
                              : ''}
                          </span>
                        )}
                        {liveEntities.vitals.oxygenSaturation && (
                          <span className="inline-flex items-center rounded-full bg-white px-2 py-1 border border-gray-200">
                            SpO₂ {liveEntities.vitals.oxygenSaturation.value}%
                          </span>
                        )}
                        {liveEntities.vitals.temperature && (
                          <span className="inline-flex items-center rounded-full bg-white px-2 py-1 border border-gray-200">
                            Suhu {liveEntities.vitals.temperature.value}
                            {liveEntities.vitals.temperature.unit
                              ? `°${liveEntities.vitals.temperature.unit}`
                              : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    <CheckCircle strokeWidth={1.5} className="w-5 h-5 text-nala-mint" />
                  </div>
                )}

                {(hasSymptoms || hasMedications || hasAllergies || hasHistory) && (
                  <div className="p-3 bg-nala-gray rounded-xl border border-gray-100 flex items-center justify-between">
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-semibold uppercase tracking-widest text-gray-500">
                        Ringkasan Klinis
                      </span>
                      <div className="flex flex-wrap gap-2 text-xs text-gray-700">
                        {hasSymptoms && (
                          <span className="inline-flex items-center rounded-full bg-white px-2 py-1 border border-gray-200">
                            Gejala: {liveEntities.symptoms[0]?.name}
                            {liveEntities.symptoms.length > 1
                              ? ` +${liveEntities.symptoms.length - 1} lain`
                              : ''}
                          </span>
                        )}
                        {hasMedications && (
                          <span className="inline-flex items-center rounded-full bg-white px-2 py-1 border border-gray-200">
                            Obat: {liveEntities.medications[0]?.name}
                            {liveEntities.medications.length > 1
                              ? ` +${liveEntities.medications.length - 1} lain`
                              : ''}
                          </span>
                        )}
                        {hasAllergies && (
                          <span className="inline-flex items-center rounded-full bg-white px-2 py-1 border border-gray-200">
                            Alergi: {liveEntities.allergies[0]?.substance}
                            {liveEntities.allergies.length > 1
                              ? ` +${liveEntities.allergies.length - 1} lain`
                              : ''}
                          </span>
                        )}
                        {hasHistory && (
                          <span className="inline-flex items-center rounded-full bg-white px-2 py-1 border border-gray-200">
                            Riwayat: {liveEntities.medicalHistory[0]?.condition}
                            {liveEntities.medicalHistory.length > 1
                              ? ` +${liveEntities.medicalHistory.length - 1} lain`
                              : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3 bg-nala-gray rounded-xl border border-dashed border-gray-200 text-xs text-gray-500">
                Belum ada konteks klinis yang terdeteksi dari percakapan. Mulai
                atau lanjutkan rekaman untuk melihat ringkasan otomatis di sini.
              </div>
            )}
          </div>

          {/* ICD-10 Suggestions */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-gray-400 uppercase tracking-widest">
                ICD-10 Suggestions
              </span>
              {canFetchIcd && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs text-nala-teal hover:bg-nala-teal/10"
                  disabled={diagnose.isPending}
                  onClick={() =>
                    diagnose.mutate({
                      sessionId: safeSessionId,
                      assessmentText: effectiveAssessment,
                    })
                  }
                >
                  <RefreshCw className={`w-3.5 h-3.5 mr-1 ${diagnose.isPending ? 'animate-spin' : ''}`} />
                  {diagnose.isPending ? 'Mencari…' : 'Dapatkan saran'}
                </Button>
              )}
            </div>
          {codes.length > 0 && (
              <div className="space-y-3">
                {codes.map((code) => (
                  <div
                    key={code.id ?? code.code}
                    className={`p-3 rounded-xl border flex items-center justify-between ${
                      code.status === 'accepted'
                        ? 'bg-nala-mint/10 border-nala-mint/30'
                        : 'bg-nala-gray border-gray-100'
                    }`}
                  >
                    <div className="flex flex-col">
                      <span className="text-sm font-medium text-gray-800">
                        {code.code} — {code.description}
                      </span>
                      <span className="text-xs text-gray-500">
                        Probabilitas {((code.probability ?? 0) * 100).toFixed(0)}%
                        {code.is_billable ? ' • Billable' : ''}
                      </span>
                    </div>
                    {code.status !== 'accepted' && code.id && (
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-nala-teal hover:bg-nala-teal/10"
                          onClick={() => {
                            updateCodeSuggestion.mutate({
                              codeSuggestionId: code.id!,
                              status: 'accepted',
                            })
                            queryClient.invalidateQueries({ queryKey: queryKeys.session(safeSessionId) })
                          }}
                          title="Terima"
                        >
                          <Check className="w-4 h-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-red-500 hover:bg-red-50"
                          onClick={() => {
                            updateCodeSuggestion.mutate({
                              codeSuggestionId: code.id!,
                              status: 'rejected',
                            })
                            queryClient.invalidateQueries({ queryKey: queryKeys.session(safeSessionId) })
                          }}
                          title="Tolak"
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
          )}
          </div>

          {/* Clinical Alerts */}
          {alerts.length > 0 && (
            <div>
              <span className="text-xs font-semibold text-gray-400 uppercase tracking-widest block mb-3">
                Clinical Alerts
              </span>
              <div className="space-y-3">
                {alerts
                  .slice()
                  .sort((a, b) => {
                    const order = ['critical', 'high', 'medium', 'low'] as const;
                    return order.indexOf(a.severity) - order.indexOf(b.severity);
                  })
                  .map((alert) => (
                    <div
                      key={alert.id}
                      className="p-3 bg-nala-gray rounded-xl border border-gray-100 flex items-center justify-between"
                    >
                      <div className="flex flex-col">
                        <span className="text-xs font-semibold uppercase tracking-widest text-gray-500">
                          {alert.severity.toUpperCase()}
                        </span>
                        <span className="text-sm text-gray-800">{alert.message}</span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() =>
                          acknowledgeAlert.mutate({
                            alertId: alert.id,
                            acknowledged: !alert.acknowledged,
                          })
                        }
                        className="text-xs rounded-full border-nala-teal text-nala-teal hover:bg-nala-teal/5"
                      >
                        {alert.acknowledged ? 'Batalkan' : 'Tandai Dibaca'}
                      </Button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* PubMed References */}
          {(session?.session_references?.length ?? 0) > 0 && (
            <div>
              <span className="text-xs font-semibold text-gray-400 uppercase tracking-widest block mb-3">
                Referensi PubMed
              </span>
              <div className="space-y-3">
                {session!.session_references!.map((ref) => (
                  <a
                    key={ref.id}
                    href={ref.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block p-3 bg-nala-gray rounded-xl border border-gray-100 hover:border-nala-teal/30 hover:bg-nala-teal/5 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-gray-800 line-clamp-2">
                        {ref.title || `PMID ${ref.pmid}`}
                      </span>
                      <ExternalLink className="w-4 h-4 shrink-0 text-nala-teal" />
                    </div>
                    {ref.published_date && (
                      <span className="text-xs text-gray-500 mt-1 block">{ref.published_date}</span>
                    )}
                  </a>
                ))}
              </div>
            </div>
          )}

          {/* Suggested Questions (live when available, static fallback otherwise) */}
          <div>
            <span className="text-xs font-semibold text-gray-400 uppercase tracking-widest block mb-3">
              Saran Pertanyaan Lanjutan
            </span>
            <div className="flex flex-col gap-3">
              {trackedQuestions.length > 0 ? (
                trackedQuestions.map((q) => (
                  <div
                    key={q.id}
                    className="w-full flex items-start justify-between gap-3 p-4 rounded-xl bg-nala-gray border border-gray-100 shadow-sm"
                  >
                    <div className="flex items-start gap-3 flex-1">
                      <div className="mt-0.5 text-nala-teal opacity-70">
                        <MessageSquarePlus strokeWidth={1.5} className="w-4 h-4" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-sm text-gray-800 leading-relaxed text-left">
                          {q.text}
                        </span>
                        <span className="text-[11px] uppercase tracking-widest text-gray-400">
                          {q.status === 'shown' && 'Disarankan'}
                          {q.status === 'asked' && 'Sedang ditanyakan'}
                          {q.status === 'answered' && 'Terjawab'}
                          {q.status === 'unanswered' && 'Tidak terjawab'}
                          {q.status === 'dismissed' && 'Diabaikan'}
                        </span>
                        {q.answerSummary && (
                          <span className="text-xs text-gray-600">
                            Ringkasan jawaban: {q.answerSummary}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col gap-2 shrink-0">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={q.status === 'asked' || q.status === 'answered'}
                        onClick={() => onAskQuestion?.(q.id)}
                        className="rounded-full border-nala-teal text-nala-teal hover:bg-nala-teal/5 h-7 px-3 text-[11px]"
                      >
                        Tanya
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={q.status === 'dismissed' || q.status === 'answered'}
                        onClick={() => onDismissQuestion?.(q.id)}
                        className="h-7 px-3 text-[11px] text-gray-500 hover:text-red-500 hover:bg-red-50 rounded-full"
                      >
                        Lewati
                      </Button>
                    </div>
                  </div>
                ))
              ) : (
                [
                  'Apakah Bapak merasa keringat dingin saat sesaknya muncul?',
                  'Apakah ada riwayat hipertensi atau diabetes sebelumnya?',
                ].map((q, i) => (
                  <Button
                    key={i}
                    variant="outline"
                    className="group w-full justify-start h-auto p-4 rounded-xl hover:border-nala-teal hover:bg-nala-teal/5 shadow-sm hover:shadow-md gap-3 font-normal"
                  >
                    <div className="mt-0.5 text-nala-teal opacity-60 group-hover:opacity-100 transition-opacity">
                      <MessageSquarePlus strokeWidth={1.5} className="w-4 h-4" />
                    </div>
                    <span className="text-sm text-gray-700 group-hover:text-gray-900 leading-relaxed text-left">
                      {q}
                    </span>
                  </Button>
                ))
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
};

