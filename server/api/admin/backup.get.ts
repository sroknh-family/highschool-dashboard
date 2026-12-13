import { exportFullBackup } from '../../services/settings.service'

export default defineEventHandler(async (event) => {
  await requireUser(event, { roles: ['admin'] })
  const backup = await exportFullBackup(createSupabaseAdmin(event))
  const dateStamp = backup.exportedAt.slice(0, 10)
  setHeader(event, 'Content-Type', 'application/json; charset=utf-8')
  setHeader(event, 'Content-Disposition', `attachment; filename="class-manager-backup-${dateStamp}.json"`)
  return backup
})
