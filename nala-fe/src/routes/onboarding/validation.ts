import { z } from 'zod'

export const OrgFormSchema = z.object({
  name: z
    .string()
    .min(2, 'Nama fasilitas minimal 2 karakter.')
    .max(120, 'Nama fasilitas terlalu panjang.'),
  address: z
    .string()
    .min(10, 'Alamat terlalu pendek, tambahkan sedikit detail lagi.')
    .max(255, 'Alamat terlalu panjang.'),
  phone: z
    .string()
    .min(6, 'Nomor telepon terlalu pendek.')
    .max(32, 'Nomor telepon terlalu panjang.'),
  clinicType: z.enum(['gp', 'specialist', 'hospital', 'puskesmas'], {
    errorMap: () => ({ message: 'Pilih tipe fasilitas.' }),
  }),
  bpjsCode: z
    .string()
    .max(32, 'Kode BPJS terlalu panjang.')
    .optional(),
})

export type OrgFormValues = z.infer<typeof OrgFormSchema>

export const ProfileFormSchema = z.object({
  displayName: z
    .string()
    .min(2, 'Nama tampilan minimal 2 karakter.')
    .max(120, 'Nama tampilan terlalu panjang.'),
  specialty: z
    .string()
    .max(120, 'Spesialisasi terlalu panjang.')
    .optional(),
  strNumber: z
    .string()
    .max(64, 'Nomor STR terlalu panjang.')
    .optional(),
  language: z.enum(['id', 'en'], {
    errorMap: () => ({ message: 'Pilih bahasa utama output AI.' }),
  }),
})

export type ProfileFormValues = z.infer<typeof ProfileFormSchema>

