import type { PublicLibraryDTO } from '#shared/types/domain'
import { listDocumentFolders } from '../../../services/documentFolders.service'
import { listDocuments } from '../../../services/documents.service'
import { getSchoolSettings } from '../../../services/settings.service'

export default defineEventHandler(async (event): Promise<PublicLibraryDTO> => {
  enforceRateLimit(event, 'public-docs', 60, 60 * 1000)
  const supabase = createSupabaseAdmin(event)
  const [settings, folders, documents] = await Promise.all([
    getSchoolSettings(supabase),
    listDocumentFolders(supabase, { publicOnly: true }),
    listDocuments(supabase, { publicOnly: true }),
  ])

  setHeader(event, 'Cache-Control', 'no-store')

  return {
    schoolName: settings.school_name,
    logoUrl: settings.logo_url,
    academicYear: settings.academic_year,
    folders,
    documents,
  }
})
