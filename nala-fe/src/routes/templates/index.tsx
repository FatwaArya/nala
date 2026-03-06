import { useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { Protected } from '../../hooks/use-auth-guard'
import { Sidebar } from '../../components/Sidebar'
import {
  useTemplates,
  useCreateTemplate,
  useUpdateTemplate,
  useDeleteTemplate,
  useSetDefaultTemplate,
  type ClinicalNoteTemplate,
} from '../../hooks/use-templates'
import { useProvider } from '../../hooks/use-provider'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Textarea } from '#/components/ui/textarea'
import { Label } from '#/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '#/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '#/components/ui/dialog'
import { ChevronLeft, FileText, Plus, Pencil, Trash2, Star } from 'lucide-react'

export const Route = createFileRoute('/templates/')({
  component: TemplatesRoute,
})

function TemplatesRoute() {
  return (
    <Protected>
      <div className="flex flex-1 min-w-0 min-h-0">
        <Sidebar />
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          <TemplatesPage />
        </div>
      </div>
    </Protected>
  )
}

type TemplateFormValues = {
  name: string
  subjective: string
  objective: string
  assessment: string
  plan: string
  isOrgTemplate: boolean
}

const emptyForm: TemplateFormValues = {
  name: '',
  subjective: '',
  objective: '',
  assessment: '',
  plan: '',
  isOrgTemplate: false,
}

function TemplatesPage() {
  const { data: templates = [], isLoading } = useTemplates()
  const { data: provider } = useProvider()
  const createTemplate = useCreateTemplate()
  const updateTemplate = useUpdateTemplate()
  const deleteTemplate = useDeleteTemplate()
  const setDefaultTemplate = useSetDefaultTemplate()

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<TemplateFormValues>(emptyForm)

  const isAdmin = provider?.role === 'admin' || provider?.role === 'owner'
  const orgTemplates = templates.filter((t) => t.provider_id === null)
  const personalTemplates = templates.filter((t) => t.provider_id !== null)

  const openCreate = (isOrg: boolean) => {
    setEditingId(null)
    setForm({
      ...emptyForm,
      isOrgTemplate: isOrg && isAdmin,
    })
    setDialogOpen(true)
  }

  const openEdit = (t: ClinicalNoteTemplate) => {
    setEditingId(t.id)
    setForm({
      name: t.name,
      subjective: t.subjective ?? '',
      objective: t.objective ?? '',
      assessment: t.assessment ?? '',
      plan: t.plan ?? '',
      isOrgTemplate: t.provider_id === null,
    })
    setDialogOpen(true)
  }

  const handleSubmit = async () => {
    if (!form.name.trim()) return
    try {
      if (editingId) {
        await updateTemplate.mutateAsync({
          id: editingId,
          name: form.name,
          subjective: form.subjective,
          objective: form.objective,
          assessment: form.assessment,
          plan: form.plan,
        })
      } else {
        await createTemplate.mutateAsync({
          name: form.name,
          subjective: form.subjective,
          objective: form.objective,
          assessment: form.assessment,
          plan: form.plan,
          isOrgTemplate: form.isOrgTemplate,
        })
      }
      setDialogOpen(false)
      setForm(emptyForm)
    } catch {
      // Error handled by mutation
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Hapus template ini?')) return
    try {
      await deleteTemplate.mutateAsync(id)
    } catch {
      // Error handled by mutation
    }
  }

  const handleSetDefault = async (id: string) => {
    try {
      await setDefaultTemplate.mutateAsync(id)
    } catch {
      // Error handled by mutation
    }
  }

  return (
    <div className="flex flex-col h-full">
      <header className="shrink-0 px-8 py-6 border-b border-gray-200/40 bg-white/30 backdrop-blur-sm">
        <div className="flex items-center gap-4">
          <Link to="/" className="text-gray-500 hover:text-nala-teal transition-colors">
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <div className="flex items-center gap-2">
            <FileText className="w-6 h-6 text-nala-teal" />
            <h1 className="text-xl font-medium tracking-tight text-gray-900">
              Template Catatan Klinis
            </h1>
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-8">
        {isLoading ? (
          <div className="text-sm text-gray-500">Memuat template…</div>
        ) : (
          <Tabs defaultValue="org" className="space-y-6">
            <TabsList variant="line" className="gap-4">
              <TabsTrigger value="org">
                Template Organisasi ({orgTemplates.length})
              </TabsTrigger>
              <TabsTrigger value="personal">
                Template Pribadi ({personalTemplates.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="org" className="space-y-4">
              {isAdmin && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openCreate(true)}
                  className="rounded-xl"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Template Organisasi
                </Button>
              )}
              {orgTemplates.length === 0 ? (
                <p className="text-sm text-gray-500">
                  Belum ada template organisasi. {isAdmin && 'Klik tombol di atas untuk menambah.'}
                </p>
              ) : (
                <div className="space-y-3">
                  {orgTemplates.map((t) => (
                    <TemplateCard
                      key={t.id}
                      template={t}
                      onEdit={() => openEdit(t)}
                      onDelete={() => handleDelete(t.id)}
                      onSetDefault={isAdmin ? () => handleSetDefault(t.id) : undefined}
                      isDefault={t.is_default}
                      setDefaultPending={setDefaultTemplate.isPending}
                    />
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="personal" className="space-y-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => openCreate(false)}
                className="rounded-xl"
              >
                <Plus className="w-4 h-4" />
                Tambah Template Pribadi
              </Button>
              {personalTemplates.length === 0 ? (
                <p className="text-sm text-gray-500">
                  Belum ada template pribadi. Klik tombol di atas untuk menambah.
                </p>
              ) : (
                <div className="space-y-3">
                  {personalTemplates.map((t) => (
                    <TemplateCard
                      key={t.id}
                      template={t}
                      onEdit={() => openEdit(t)}
                      onDelete={() => handleDelete(t.id)}
                      onSetDefault={undefined}
                      isDefault={false}
                      setDefaultPending={false}
                    />
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}
      </main>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? 'Edit Template' : 'Tambah Template'}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="name">Nama template</Label>
              <Input
                id="name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Contoh: Konsultasi Umum"
                className="rounded-xl"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="subjective">Subjective</Label>
              <Textarea
                id="subjective"
                value={form.subjective}
                onChange={(e) => setForm((f) => ({ ...f, subjective: e.target.value }))}
                placeholder="Template untuk bagian subjective..."
                className="rounded-xl min-h-[80px]"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="objective">Objective</Label>
              <Textarea
                id="objective"
                value={form.objective}
                onChange={(e) => setForm((f) => ({ ...f, objective: e.target.value }))}
                placeholder="Template untuk bagian objective..."
                className="rounded-xl min-h-[80px]"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="assessment">Assessment</Label>
              <Textarea
                id="assessment"
                value={form.assessment}
                onChange={(e) => setForm((f) => ({ ...f, assessment: e.target.value }))}
                placeholder="Template untuk bagian assessment..."
                className="rounded-xl min-h-[80px]"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="plan">Plan</Label>
              <Textarea
                id="plan"
                value={form.plan}
                onChange={(e) => setForm((f) => ({ ...f, plan: e.target.value }))}
                placeholder="Template untuk bagian plan..."
                className="rounded-xl min-h-[80px]"
              />
            </div>
            {!editingId && isAdmin && (
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="isOrgTemplate"
                  checked={form.isOrgTemplate}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, isOrgTemplate: e.target.checked }))
                  }
                />
                <Label htmlFor="isOrgTemplate" className="font-normal">
                  Template organisasi (dapat digunakan semua anggota)
                </Label>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Batal
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={
                !form.name.trim() ||
                createTemplate.isPending ||
                updateTemplate.isPending
              }
            >
              {editingId ? 'Simpan' : 'Tambah'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function TemplateCard({
  template,
  onEdit,
  onDelete,
  onSetDefault,
  isDefault,
  setDefaultPending,
}: {
  template: ClinicalNoteTemplate
  onEdit: () => void
  onDelete: () => void
  onSetDefault?: () => void
  isDefault: boolean
  setDefaultPending: boolean
}) {
  return (
    <div className="flex items-center justify-between p-4 rounded-2xl border border-gray-100 bg-white shadow-sm">
      <div className="flex items-center gap-3 min-w-0">
        <FileText className="w-5 h-5 text-nala-teal shrink-0" />
        <div className="min-w-0">
          <p className="font-medium text-gray-900 truncate">{template.name}</p>
          <p className="text-xs text-gray-500 truncate">
            {template.subjective || template.objective || template.assessment || template.plan
              ? 'Berisi konten template'
              : 'Template kosong'}
          </p>
        </div>
        {isDefault && (
          <span className="text-xs font-medium text-nala-teal bg-nala-teal/10 px-2 py-0.5 rounded-full shrink-0">
            Default
          </span>
        )}
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {onSetDefault && !isDefault && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onSetDefault}
            disabled={setDefaultPending}
            title="Jadikan default"
          >
            <Star className="w-4 h-4 text-gray-400 hover:text-nala-teal" />
          </Button>
        )}
        <Button variant="ghost" size="icon" onClick={onEdit} title="Edit">
          <Pencil className="w-4 h-4 text-gray-400 hover:text-nala-teal" />
        </Button>
        <Button variant="ghost" size="icon" onClick={onDelete} title="Hapus">
          <Trash2 className="w-4 h-4 text-gray-400 hover:text-red-500" />
        </Button>
      </div>
    </div>
  )
}
