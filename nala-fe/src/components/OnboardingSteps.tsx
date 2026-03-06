type OnboardingStep = 'org' | 'profile' | 'done'

interface OnboardingStepsProps {
  current: OnboardingStep
}

const steps: { id: OnboardingStep; title: string; description: string }[] = [
  {
    id: 'org',
    title: 'Fasilitas',
    description: 'Detail klinik dan BPJS',
  },
  {
    id: 'profile',
    title: 'Profil',
    description: 'Spesialisasi & STR dokter',
  },
  {
    id: 'done',
    title: 'Selesai',
    description: 'Siap mulai sesi klinis',
  },
]

export function OnboardingSteps({ current }: OnboardingStepsProps) {
  const currentIndex = steps.findIndex((s) => s.id === current)

  return (
    <div className="w-full max-w-xl mx-auto mb-8">
      <div className="flex items-center justify-between">
        {steps.map((step, index) => {
          const isCompleted = index < currentIndex
          const isActive = index === currentIndex

          return (
            <div key={step.id} className="flex-1 flex items-center">
              <div className="flex flex-col items-center gap-1">
                <div
                  className={[
                    'w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold border transition-all',
                    isCompleted
                      ? 'bg-nala-teal text-white border-nala-teal shadow-sm'
                      : isActive
                        ? 'bg-white text-nala-teal border-nala-teal'
                        : 'bg-gray-100 text-gray-400 border-gray-200',
                  ].join(' ')}
                >
                  {index + 1}
                </div>
                <div className="text-xs font-medium text-gray-700">
                  {step.title}
                </div>
                <div className="text-[11px] text-gray-400 text-center max-w-32">
                  {step.description}
                </div>
              </div>

              {index < steps.length - 1 && (
                <div className="flex-1 h-px mx-2">
                  <div
                    className={[
                      'h-px w-full rounded-full',
                      isCompleted
                        ? 'bg-nala-teal'
                        : isActive
                          ? 'bg-nala-teal/40'
                          : 'bg-gray-200',
                    ].join(' ')}
                  />
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

