import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { Protected } from '../../hooks/use-auth-guard'
import { useProvider, useUpdateProfile } from '../../hooks/use-provider'
import { useUpdateOrganisation } from '../../hooks/use-organisation'
import { OnboardingSteps } from '../../components/OnboardingSteps'
import { OrgFormSchema, ProfileFormSchema, type OrgFormValues, type ProfileFormValues } from './validation'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Textarea } from '#/components/ui/textarea'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '#/components/ui/tabs'

type Step = 'org' | 'profile'

type OrgErrors = Partial<Record<keyof OrgFormValues, string>>
type ProfileErrors = Partial<Record<keyof ProfileFormValues, string>>

export const Route = createFileRoute('/onboarding/')({
  component: OnboardingRoute,
})

function OnboardingRoute() {
  return (
    <Protected>
      <OnboardingWizard />
    </Protected>
  )
}

function OnboardingWizard() {
  const router = useRouter()
  const { data: provider, isLoading } = useProvider()
  const updateOrg = useUpdateOrganisation()
  const updateProfile = useUpdateProfile()

  const [step, setStep] = useState<Step>('org')
  const [hasSubmittedAnyStep, setHasSubmittedAnyStep] = useState(false)

  const initialOrgValues: OrgFormValues = useMemo(
    () => ({
      name: provider?.organisations.name ?? '',
      address: provider?.organisations.address ?? '',
      phone: provider?.organisations.phone ?? '',
      clinicType: (provider?.organisations.clinic_type as OrgFormValues['clinicType']) ?? '',
      bpjsCode: provider?.organisations.bpjs_code ?? '',
    }),
    [provider],
  )

  const initialProfileValues: ProfileFormValues = useMemo(
    () => ({
      displayName: provider?.display_name ?? '',
      specialty: provider?.specialty ?? '',
      strNumber: provider?.str_number ?? '',
      language: provider?.language ?? 'id',
    }),
    [provider],
  )

  const [orgValues, setOrgValues] = useState<OrgFormValues>(initialOrgValues)
  const [profileValues, setProfileValues] = useState<ProfileFormValues>(initialProfileValues)
  const [orgErrors, setOrgErrors] = useState<OrgErrors>({})
  const [profileErrors, setProfileErrors] = useState<ProfileErrors>({})
  const [orgTouched, setOrgTouched] = useState<Partial<Record<keyof OrgFormValues, boolean>>>({})
  const [profileTouched, setProfileTouched] = useState<Partial<Record<keyof ProfileFormValues, boolean>>>({})

  useEffect(() => {
    if (!provider) return
    const org = provider.organisations
    const orgComplete = !!org.clinic_type
    const profileComplete = !!provider.onboarded_at

    if (orgComplete && !profileComplete) {
      setStep('profile')
    } else {
      setStep('org')
    }

    setOrgValues({
      name: org.name ?? '',
      address: org.address ?? '',
      phone: org.phone ?? '',
      clinicType: (org.clinic_type as OrgFormValues['clinicType']) ?? '',
      bpjsCode: org.bpjs_code ?? '',
    })

    setProfileValues({
      displayName: provider.display_name ?? '',
      specialty: provider.specialty ?? '',
      strNumber: provider.str_number ?? '',
      language: provider.language ?? 'id',
    })
  }, [provider])

  const canSkip = !hasSubmittedAnyStep

  const handleSkip = () => {
    if (!canSkip) return
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('nala_onboarding_skipped', 'true')
    }
    router.navigate({ to: '/' })
  }

  const validateOrg = (values: OrgFormValues): OrgErrors => {
    const result = OrgFormSchema.safeParse(values)
    if (result.success) return {}
    const next: OrgErrors = {}
    for (const issue of result.error.issues) {
      const field = issue.path[0] as keyof OrgFormValues
      if (!next[field]) {
        next[field] = issue.message
      }
    }
    return next
  }

  const validateProfile = (values: ProfileFormValues): ProfileErrors => {
    const result = ProfileFormSchema.safeParse(values)
    if (result.success) return {}
    const next: ProfileErrors = {}
    for (const issue of result.error.issues) {
      const field = issue.path[0] as keyof ProfileFormValues
      if (!next[field]) {
        next[field] = issue.message
      }
    }
    return next
  }

  const handleOrgSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!provider) return

    const errors = validateOrg(orgValues)
    setOrgErrors(errors)
    setOrgTouched({
      name: true,
      address: true,
      phone: true,
      clinicType: true,
      bpjsCode: orgTouched.bpjsCode,
    })
    if (Object.keys(errors).length > 0) return

    updateOrg.mutate(
      {
        orgId: provider.organisation_id,
        name: orgValues.name,
        address: orgValues.address,
        phone: orgValues.phone,
        clinicType: orgValues.clinicType,
        bpjsCode: orgValues.bpjsCode || undefined,
      },
      {
        onSuccess: () => {
          setHasSubmittedAnyStep(true)
          setStep('profile')
        },
      },
    )
  }

  const handleProfileSubmit = (e: React.FormEvent) => {
    e.preventDefault()

    const errors = validateProfile(profileValues)
    setProfileErrors(errors)
    setProfileTouched({
      displayName: true,
      specialty: profileTouched.specialty,
      strNumber: profileTouched.strNumber,
      language: true,
    })
    if (Object.keys(errors).length > 0) return

    updateProfile.mutate(
      {
        displayName: profileValues.displayName.trim(),
        specialty: profileValues.specialty || undefined,
        strNumber: profileValues.strNumber || undefined,
        language: profileValues.language,
      },
      {
        onSuccess: () => {
          setHasSubmittedAnyStep(true)
          router.navigate({ to: '/' })
        },
      },
    )
  }

  const setOrgField = (field: keyof OrgFormValues, value: string) => {
    setOrgValues((prev) => ({ ...prev, [field]: value }))
    if (orgTouched[field]) {
      const errors = validateOrg({ ...orgValues, [field]: value })
      setOrgErrors(errors)
    }
  }

  const setProfileField = (field: keyof ProfileFormValues, value: string) => {
    setProfileValues((prev) => ({ ...prev, [field]: value }))
    if (profileTouched[field]) {
      const errors = validateProfile({ ...profileValues, [field]: value })
      setProfileErrors(errors)
    }
  }

  if (isLoading || !provider) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-gray-500">
        Menyiapkan onboarding Anda...
      </div>
    )
  }

  const org = provider.organisations
  const orgComplete = !!org.clinic_type
  const profileComplete = !!provider.onboarded_at

  const currentStep: Step = step

  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <div className="w-full max-w-2xl">
        <OnboardingSteps current={currentStep === 'org' ? 'org' : profileComplete ? 'done' : 'profile'} />

        <div className="bg-white/95 backdrop-blur-sm rounded-3xl shadow-sm border border-gray-100 px-8 py-10 space-y-8 relative">
          <div className="absolute top-6 right-8">
            {canSkip && (
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={handleSkip}
                className="text-xs text-gray-400 hover:text-gray-600 h-auto p-0"
              >
                Lewati untuk sekarang
              </Button>
            )}
          </div>

          {currentStep === 'org' ? (
            <OrgStepView
              values={orgValues}
              errors={orgErrors}
              touched={orgTouched}
              onFieldChange={setOrgField}
              onFieldBlur={(field) => setOrgTouched((prev) => ({ ...prev, [field]: true }))}
              onSubmit={handleOrgSubmit}
              isSubmitting={updateOrg.isPending}
            />
          ) : (
            <ProfileStepView
              values={profileValues}
              errors={profileErrors}
              touched={profileTouched}
              onFieldChange={setProfileField}
              onFieldBlur={(field) => setProfileTouched((prev) => ({ ...prev, [field]: true }))}
              onSubmit={handleProfileSubmit}
              isSubmitting={updateProfile.isPending}
              onBack={() => setStep('org')}
            />
          )}
        </div>
      </div>
    </div>
  )
}

interface OrgStepViewProps {
  values: OrgFormValues
  errors: OrgErrors
  touched: Partial<Record<keyof OrgFormValues, boolean>>
  onFieldChange: (field: keyof OrgFormValues, value: string) => void
  onFieldBlur: (field: keyof OrgFormValues) => void
  onSubmit: (e: React.FormEvent) => void
  isSubmitting: boolean
}

function OrgStepView({
  values,
  errors,
  touched,
  onFieldChange,
  onFieldBlur,
  onSubmit,
  isSubmitting,
}: OrgStepViewProps) {
  const nameInvalid = touched.name && !!errors.name
  const addressInvalid = touched.address && !!errors.address
  const phoneInvalid = touched.phone && !!errors.phone
  const clinicTypeInvalid = touched.clinicType && !!errors.clinicType

  return (
    <>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
          Lengkapi detail fasilitas kesehatan
        </h1>
        <p className="text-sm text-gray-500">
          Informasi ini digunakan untuk audit HIPAA dan pengaturan akses multi-dokter di klinik Anda.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">Nama fasilitas kesehatan</Label>
            <Input
              id="name"
              type="text"
              value={values.name}
              onChange={(e) => onFieldChange('name', e.target.value)}
              onBlur={() => onFieldBlur('name')}
              placeholder="Klinik Sehat Sentosa"
              aria-invalid={nameInvalid}
              className={[
                'rounded-xl h-auto py-2.5',
                nameInvalid ? 'border-red-300 focus-visible:ring-red-100' : '',
              ].join(' ')}
            />
            {nameInvalid && <p className="text-xs text-red-600">{errors.name}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="phone">Nomor telepon klinik</Label>
            <Input
              id="phone"
              type="tel"
              value={values.phone}
              onChange={(e) => onFieldChange('phone', e.target.value)}
              onBlur={() => onFieldBlur('phone')}
              placeholder="021-12345678 / 0812-xxxx-xxxx"
              aria-invalid={phoneInvalid}
              className={[
                'rounded-xl h-auto py-2.5',
                phoneInvalid ? 'border-red-300 focus-visible:ring-red-100' : '',
              ].join(' ')}
            />
            {phoneInvalid && <p className="text-xs text-red-600">{errors.phone}</p>}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="address">Alamat lengkap</Label>
          <Textarea
            id="address"
            rows={3}
            value={values.address}
            onChange={(e) => onFieldChange('address', e.target.value)}
            onBlur={() => onFieldBlur('address')}
            placeholder="Jl. Contoh No. 123, Kecamatan, Kota, Provinsi"
            aria-invalid={addressInvalid}
            className={[
              'rounded-xl resize-none min-h-0',
              addressInvalid ? 'border-red-300 focus-visible:ring-red-100' : '',
            ].join(' ')}
          />
          {addressInvalid && <p className="text-xs text-red-600">{errors.address}</p>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="clinicType">Tipe fasilitas</Label>
            <Select
              value={values.clinicType || ''}
              onValueChange={(v) => onFieldChange('clinicType', v)}
              onOpenChange={(open) => !open && onFieldBlur('clinicType')}
            >
              <SelectTrigger
                id="clinicType"
                aria-invalid={clinicTypeInvalid}
                className={[
                  'w-full rounded-xl h-auto py-2.5',
                  clinicTypeInvalid ? 'border-red-300' : '',
                ].join(' ')}
              >
                <SelectValue placeholder="Pilih tipe fasilitas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="gp">Praktik umum / GP</SelectItem>
                <SelectItem value="specialist">Poliklinik / Spesialis</SelectItem>
                <SelectItem value="hospital">Rumah sakit</SelectItem>
                <SelectItem value="puskesmas">Puskesmas / Klinik pemerintah</SelectItem>
              </SelectContent>
            </Select>
            {clinicTypeInvalid && <p className="text-xs text-red-600">{errors.clinicType}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bpjsCode">Kode fasilitas BPJS (opsional)</Label>
            <Input
              id="bpjsCode"
              type="text"
              value={values.bpjsCode}
              onChange={(e) => onFieldChange('bpjsCode', e.target.value)}
              onBlur={() => onFieldBlur('bpjsCode')}
              placeholder="Contoh: 0123U001"
              className="rounded-xl h-auto py-2.5"
            />
            {errors.bpjsCode && touched.bpjsCode && (
              <p className="text-xs text-red-600">{errors.bpjsCode}</p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between pt-2">
          <p className="text-[11px] text-gray-400 max-w-xs">
            Data fasilitas dapat diubah kembali nanti di menu pengaturan organisasi.
          </p>
          <Button
            type="submit"
            disabled={isSubmitting}
            className="rounded-full"
          >
            {isSubmitting ? 'Menyimpan...' : 'Lanjut ke profil dokter'}
          </Button>
        </div>
      </form>
    </>
  )
}

interface ProfileStepViewProps {
  values: ProfileFormValues
  errors: ProfileErrors
  touched: Partial<Record<keyof ProfileFormValues, boolean>>
  onFieldChange: (field: keyof ProfileFormValues, value: string) => void
  onFieldBlur: (field: keyof ProfileFormValues) => void
  onSubmit: (e: React.FormEvent) => void
  isSubmitting: boolean
  onBack: () => void
}

function ProfileStepView({
  values,
  errors,
  touched,
  onFieldChange,
  onFieldBlur,
  onSubmit,
  isSubmitting,
  onBack,
}: ProfileStepViewProps) {
  const displayNameInvalid = touched.displayName && !!errors.displayName

  return (
    <>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
          Lengkapi profil profesional Anda
        </h1>
        <p className="text-sm text-gray-500">
          Data ini muncul di header catatan klinis dan membantu Nala menyesuaikan saran klinis sesuai konteks
          Anda.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-6">
        <div className="space-y-1.5">
          <Label htmlFor="displayName">Nama tampilan di catatan</Label>
          <Input
            id="displayName"
            type="text"
            value={values.displayName}
            onChange={(e) => onFieldChange('displayName', e.target.value)}
            onBlur={() => onFieldBlur('displayName')}
            placeholder="dr. Ayu, Sp.PD"
            aria-invalid={displayNameInvalid}
            className={[
              'rounded-xl h-auto py-2.5',
              displayNameInvalid ? 'border-red-300 focus-visible:ring-red-100' : '',
            ].join(' ')}
          />
          {displayNameInvalid && <p className="text-xs text-red-600">{errors.displayName}</p>}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="specialty">Spesialisasi medis</Label>
            <Input
              id="specialty"
              type="text"
              value={values.specialty}
              onChange={(e) => onFieldChange('specialty', e.target.value)}
              onBlur={() => onFieldBlur('specialty')}
              placeholder="Dokter Umum, Penyakit Dalam, Anak, dsb."
              className="rounded-xl h-auto py-2.5"
            />
            {errors.specialty && touched.specialty && (
              <p className="text-xs text-red-600">{errors.specialty}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="strNumber">Nomor STR (opsional)</Label>
            <Input
              id="strNumber"
              type="text"
              value={values.strNumber}
              onChange={(e) => onFieldChange('strNumber', e.target.value)}
              onBlur={() => onFieldBlur('strNumber')}
              placeholder="xxxxxxxxxxxxxxxx"
              className="rounded-xl h-auto py-2.5"
            />
            {errors.strNumber && touched.strNumber && (
              <p className="text-xs text-red-600">{errors.strNumber}</p>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label>Bahasa utama output AI</Label>
          <Tabs
            value={values.language}
            onValueChange={(v) => {
              onFieldChange('language', v as 'id' | 'en')
              onFieldBlur('language')
            }}
          >
            <TabsList className="rounded-full bg-gray-100 p-1 h-auto w-fit">
              <TabsTrigger value="id" className="rounded-full data-[state=active]:bg-white data-[state=active]:shadow-sm">
                Bahasa Indonesia
              </TabsTrigger>
              <TabsTrigger value="en" className="rounded-full data-[state=active]:bg-white data-[state=active]:shadow-sm">
                English
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {errors.language && touched.language && (
            <p className="text-xs text-red-600">{errors.language}</p>
          )}
        </div>

        <div className="flex items-center justify-between pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onBack}
            className="rounded-full"
          >
            Kembali
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting}
            className="rounded-full"
          >
            {isSubmitting ? 'Menyimpan...' : 'Selesai & buka dashboard'}
          </Button>
        </div>
      </form>
    </>
  )
}

