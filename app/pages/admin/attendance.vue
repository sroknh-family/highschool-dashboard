<script setup lang="ts">
import { toast } from 'vue-sonner'

definePageMeta({
  middleware: 'auth',
})

type AttendanceStatus = 'present' | 'absent' | 'late'

interface AttendanceResponse {
  sessionDate: string
  sessionId: string | null
  topic: string
  saved: boolean
  records: Array<{
    studentId: string
    fullName: string
    active: boolean
    status: AttendanceStatus
  }>
}

const sessionDate = ref(new Date().toISOString().slice(0, 10))
const topic = ref('')
const rows = ref<Array<{ studentId: string, fullName: string, status: AttendanceStatus }>>([])
const isSavedSession = ref(false)
const saving = ref(false)

const { data, pending, error, refresh } = await useFetch<AttendanceResponse>('/api/attendance', {
  query: computed(() => ({ date: sessionDate.value })),
})

watch(data, (val) => {
  if (!val)
    return
  topic.value = val.topic || ''
  isSavedSession.value = val.saved
  rows.value = val.records.map(r => ({
    studentId: r.studentId,
    fullName: r.fullName,
    status: r.status,
  }))
}, { immediate: true })

function markAllPresent() {
  for (const row of rows.value) {
    row.status = 'present'
  }
}

async function saveAll() {
  saving.value = true
  try {
    // Sends ONE bulk request for the entire session and all students
    await $fetch('/api/attendance', {
      method: 'POST',
      body: {
        sessionDate: sessionDate.value,
        topic: topic.value.trim() || null,
        records: rows.value.map(r => ({
          studentId: r.studentId,
          status: r.status,
        })),
      },
    })
    toast.success(`Saved attendance for ${sessionDate.value}`)
    await refresh()
  }
  catch (err: any) {
    toast.error(err?.data?.message || 'Failed to save attendance')
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <div class="flex flex-wrap items-center justify-between gap-4">
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-2xl font-bold tracking-tight">
            Attendance
          </h1>
          <Badge v-if="isSavedSession" variant="secondary">
            Saved
          </Badge>
        </div>
        <p class="text-sm text-muted-foreground">
          Pick a session date, mark everyone, and save in one request.
        </p>
      </div>
      <div class="flex gap-2">
        <Button variant="outline" :disabled="rows.length === 0" @click="markAllPresent">
          Mark All Present
        </Button>
        <Button :disabled="saving || pending" @click="saveAll">
          <Icon name="i-lucide-save" class="mr-2 size-4" />
          {{ saving ? 'Saving...' : 'Save Attendance' }}
        </Button>
      </div>
    </div>

    <Alert v-if="error" variant="destructive">
      <AlertDescription>{{ error.message }}</AlertDescription>
    </Alert>

    <Card>
      <CardContent class="grid gap-4 pt-6 sm:grid-cols-2">
        <div class="space-y-2">
          <Label for="session-date">Session Date</Label>
          <Input id="session-date" v-model="sessionDate" type="date" />
        </div>
        <div class="space-y-2">
          <Label for="session-topic">Topic (optional)</Label>
          <Input id="session-topic" v-model="topic" placeholder="e.g. Chapter 4 Review" />
        </div>
      </CardContent>
    </Card>

    <Card>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Student</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-if="pending">
            <TableCell colspan="2" class="py-8 text-center text-muted-foreground">
              Loading roster...
            </TableCell>
          </TableRow>
          <TableRow v-for="row in rows" v-else :key="row.studentId">
            <TableCell class="font-medium">
              {{ row.fullName }}
            </TableCell>
            <TableCell>
              <div class="flex flex-wrap gap-2">
                <Button
                  v-for="opt in (['present', 'absent', 'late'] as const)"
                  :key="opt"
                  size="sm"
                  :variant="row.status === opt ? 'default' : 'outline'"
                  class="capitalize"
                  @click="row.status = opt"
                >
                  {{ opt }}
                </Button>
              </div>
            </TableCell>
          </TableRow>
          <TableRow v-if="!pending && rows.length === 0">
            <TableCell colspan="2" class="py-8 text-center text-muted-foreground">
              No active students found. Add students first.
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Card>
  </div>
</template>
