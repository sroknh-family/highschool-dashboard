<script setup lang="ts">
import type { GradeDistributionDTO } from '#shared/types/domain'
import { CLASS_GRADES } from '#shared/constants/content'

interface GradeBucket {
  grade: string
  shortLabel: string
  studentCount: number
  documentCount: number
  monthlyExpectedUsd: number
}

interface BarHitBox {
  idx: number
  left: number
  right: number
  top: number
  bottom: number
}

const props = withDefaults(defineProps<{
  grades?: GradeDistributionDTO[]
}>(), {
  grades: () => [],
})

const { locale, displayCurrency } = useLocale()
const { exchangeRateKhr } = useSchoolSettings()
const { formatMoney } = useFormatters()
const colorMode = useColorMode()

const metric = ref<'students' | 'value'>('students')
const hoveredIdx = ref<number | null>(null)
const selectedIdx = ref<number | null>(null)

const canvasWrapRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const isCanvasHovering = ref(false)

const gradeBuckets = computed<GradeBucket[]>(() => {
  const map = new Map<string, GradeDistributionDTO>()
  for (const row of props.grades) {
    map.set(row.grade, row)
  }

  return CLASS_GRADES.map((g, idx) => {
    const match = map.get(g.value)
    return {
      grade: g.value,
      shortLabel: `G${7 + idx}`,
      studentCount: match?.studentCount ?? 0,
      documentCount: match?.documentCount ?? 0,
      monthlyExpectedUsd: match?.monthlyExpected ?? 0,
    }
  })
})

const unassignedGrade = computed(() =>
  props.grades.find(g => g.grade === 'Unassigned' && g.studentCount > 0) ?? null,
)

const gradeTotalStudents = computed(() =>
  gradeBuckets.value.reduce((acc, g) => acc + g.studentCount, 0),
)

const gradeTotalMonthlyUsd = computed(() =>
  gradeBuckets.value.reduce((acc, g) => acc + g.monthlyExpectedUsd, 0),
)

function metricValueFor(bucket: GradeBucket): number {
  if (metric.value === 'students')
    return bucket.studentCount
  if (displayCurrency.value === 'KHR')
    return Math.round(bucket.monthlyExpectedUsd * exchangeRateKhr.value)
  return Math.round(bucket.monthlyExpectedUsd * 100) / 100
}

const highestValueIdx = computed(() => {
  let bestIdx = 0
  let bestVal = -1
  gradeBuckets.value.forEach((b, idx) => {
    const val = metricValueFor(b)
    if (val > bestVal) {
      bestVal = val
      bestIdx = idx
    }
  })
  return bestIdx
})

const activeIdx = computed(() =>
  hoveredIdx.value ?? selectedIdx.value ?? highestValueIdx.value,
)

const activeBucket = computed(() =>
  gradeBuckets.value[activeIdx.value] ?? gradeBuckets.value[0]!,
)

const activeSharePercent = computed(() => {
  if (metric.value === 'students') {
    const denom = gradeTotalStudents.value
    if (denom <= 0)
      return 0
    return Math.round((activeBucket.value.studentCount / denom) * 100)
  }
  const denom = gradeTotalMonthlyUsd.value
  if (denom <= 0)
    return 0
  return Math.round((activeBucket.value.monthlyExpectedUsd / denom) * 100)
})

const chartAriaLabel = computed(() => {
  const parts = gradeBuckets.value.map((b) => {
    const label = metric.value === 'students'
      ? `${b.studentCount} students`
      : formatMoney(b.monthlyExpectedUsd, 'USD')
    return `${b.grade}: ${label}`
  })
  return `Grade 7 to 12 distribution: ${parts.join(', ')}`
})

function toggleGradeSelection(idx: number) {
  selectedIdx.value = selectedIdx.value === idx ? null : idx
}

function niceAxisMax(maxVal: number, isCurrency: boolean, cur: 'USD' | 'KHR'): number {
  const floorMax = isCurrency ? (cur === 'KHR' ? 40_000 : 100) : 6
  const raw = Math.max(floorMax, maxVal * 1.15)
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const residual = raw / magnitude
  const niceSteps = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]
  const chosen = niceSteps.find(s => s >= residual) ?? 10
  return chosen * magnitude
}

function formatAxisTick(val: number): string {
  if (metric.value === 'students')
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(val))
  if (displayCurrency.value === 'KHR') {
    if (val === 0)
      return '0 ៛'
    return `${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(val)} ៛`
  }
  if (val === 0)
    return '$0'
  return `$${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(val)}`
}

function formatCalloutValue(bucket: GradeBucket): string {
  if (metric.value === 'students')
    return String(bucket.studentCount)
  return formatMoney(bucket.monthlyExpectedUsd, 'USD')
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
  ctx.lineTo(x + rad, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  ctx.lineTo(x, y + rad)
  ctx.quadraticCurveTo(x, y, x + rad, y)
  ctx.closePath()
}

function drawCylinderBodyPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  rx: number,
  ry: number,
  topY: number,
  bottomY: number,
) {
  ctx.beginPath()
  ctx.moveTo(cx - rx, topY)
  ctx.lineTo(cx - rx, bottomY)
  ctx.ellipse(cx, bottomY, rx, ry, 0, Math.PI, 0, true)
  ctx.lineTo(cx + rx, topY)
  ctx.ellipse(cx, topY, rx, ry, 0, 0, Math.PI, true)
  ctx.closePath()
}

// Canvas animation state
const currentHeights = [0, 0, 0, 0, 0, 0]
const highlightWeights = [0, 0, 0, 0, 0, 0]
let currentPillX = -1
let currentScaleMax = 6
let hitBoxes: BarHitBox[] = []
let rafId: number | null = null
let resizeObserver: ResizeObserver | null = null
let reducedMotion = false
let mountStartMs = 0

function scheduleDraw() {
  if (!import.meta.client)
    return
  if (rafId !== null)
    return
  rafId = requestAnimationFrame(renderFrame)
}

function drawScene(nowMs: number): boolean {
  const canvas = canvasRef.value
  const wrap = canvasWrapRef.value
  if (!canvas || !wrap)
    return false

  const width = wrap.clientWidth
  const height = wrap.clientHeight
  if (width <= 0 || height <= 0)
    return false

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const targetW = Math.round(width * dpr)
  const targetH = Math.round(height * dpr)
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW
    canvas.height = targetH
  }

  const ctx = canvas.getContext('2d')
  if (!ctx)
    return false

  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, width, height)

  const isDark = colorMode.value === 'dark'
  const buckets = gradeBuckets.value
  const targetValues = buckets.map(metricValueFor)
  const targetMax = niceAxisMax(
    Math.max(0, ...targetValues),
    metric.value === 'value',
    displayCurrency.value,
  )

  // Smooth scale interpolation
  if (reducedMotion) {
    currentScaleMax = targetMax
  }
  else {
    currentScaleMax += (targetMax - currentScaleMax) * 0.16
    if (Math.abs(targetMax - currentScaleMax) < 0.05)
      currentScaleMax = targetMax
  }

  let needsMoreFrames = !reducedMotion && currentScaleMax !== targetMax
  const active = activeIdx.value

  for (let i = 0; i < buckets.length; i++) {
    const targetVal = targetValues[i] ?? 0
    const elapsedSinceMount = nowMs - mountStartMs - i * 42
    const gatedTarget = (!reducedMotion && elapsedSinceMount < 0) ? 0 : targetVal

    if (reducedMotion) {
      currentHeights[i] = targetVal
      highlightWeights[i] = i === active ? 1 : 0
    }
    else {
      const prevH = currentHeights[i] ?? 0
      const diffH = gatedTarget - prevH
      if (Math.abs(diffH) > 0.015 || elapsedSinceMount < 0) {
        currentHeights[i] = prevH + diffH * 0.15
        needsMoreFrames = true
      }
      else {
        currentHeights[i] = gatedTarget
      }

      const targetW = i === active ? 1 : 0
      const prevW = highlightWeights[i] ?? 0
      const diffW = targetW - prevW
      if (Math.abs(diffW) > 0.01) {
        highlightWeights[i] = prevW + diffW * 0.2
        needsMoreFrames = true
      }
      else {
        highlightWeights[i] = targetW
      }
    }
  }

  // Geometry metrics
  const compact = width < 440
  const padLeft = metric.value === 'value' ? (compact ? 48 : 58) : (compact ? 32 : 40)
  const padRight = compact ? 10 : 18
  const padTop = 44
  const padBottom = 34
  const plotW = Math.max(80, width - padLeft - padRight)
  const plotH = Math.max(80, height - padTop - padBottom)
  const baseY = padTop + plotH
  const trackTopY = padTop + 10

  const stepW = plotW / buckets.length
  const cylW = Math.min(48, Math.max(24, stepW * 0.52))
  const rx = cylW / 2
  const ry = Math.max(5.5, Math.min(9.5, rx * 0.36))
  const bottomCenterY = baseY - ry
  const effectiveTrackH = Math.max(24, bottomCenterY - trackTopY)

  // Colors matching frosted lavender/violet 3D reference in both light and dark modes
  const axisTextColor = isDark ? 'rgba(186, 198, 224, 0.72)' : 'rgba(100, 116, 139, 0.85)'
  const activeAxisTextColor = isDark ? '#e9d5ff' : '#4c1d95'
  const gridStroke = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(148, 163, 184, 0.14)'

  // Draw horizontal subtle gridlines + Y ticks
  ctx.font = '500 11px "Geist", system-ui, sans-serif'
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'

  const ticks = 4
  for (let t = 0; t < ticks; t++) {
    const ratio = t / (ticks - 1)
    const y = t === 0 ? baseY : bottomCenterY - ratio * effectiveTrackH
    const val = ratio * currentScaleMax

    ctx.strokeStyle = gridStroke
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(padLeft + 4, y)
    ctx.lineTo(width - padRight, y)
    ctx.stroke()

    ctx.fillStyle = axisTextColor
    ctx.fillText(formatAxisTick(val), padLeft - 6, y)
  }

  const nextHitBoxes: BarHitBox[] = []
  const centers: number[] = []

  // Render each 3D frosted cylinder column
  for (let i = 0; i < buckets.length; i++) {
    const bucket = buckets[i]!
    const cx = padLeft + stepW * (i + 0.5)
    centers.push(cx)

    const wFocus = highlightWeights[i] ?? 0
    const valRatio = currentScaleMax > 0
      ? Math.min(1, Math.max(0, (currentHeights[i] ?? 0) / currentScaleMax))
      : 0

    // 1. Frosted background glass cylinder tube (flush with baseY)
    const glassGrad = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0)
    if (isDark) {
      glassGrad.addColorStop(0, `rgba(255, 255, 255, ${0.025 + wFocus * 0.03})`)
      glassGrad.addColorStop(0.32, `rgba(216, 180, 254, ${0.07 + wFocus * 0.06})`)
      glassGrad.addColorStop(1, `rgba(255, 255, 255, ${0.015 + wFocus * 0.025})`)
    }
    else {
      glassGrad.addColorStop(0, `rgba(216, 180, 254, ${0.14 + wFocus * 0.08})`)
      glassGrad.addColorStop(0.35, `rgba(243, 232, 255, ${0.26 + wFocus * 0.14})`)
      glassGrad.addColorStop(1, `rgba(192, 132, 252, ${0.11 + wFocus * 0.08})`)
    }

    drawCylinderBodyPath(ctx, cx, rx, ry, trackTopY, bottomCenterY)
    ctx.fillStyle = glassGrad
    ctx.fill()

    // Glass tube top rim ellipse
    ctx.beginPath()
    ctx.ellipse(cx, trackTopY, rx, ry, 0, 0, Math.PI * 2)
    ctx.fillStyle = isDark
      ? `rgba(216, 180, 254, ${0.065 + wFocus * 0.08})`
      : `rgba(233, 213, 255, ${0.32 + wFocus * 0.22})`
    ctx.fill()
    ctx.strokeStyle = isDark
      ? `rgba(216, 180, 254, ${0.14 + wFocus * 0.26})`
      : `rgba(192, 132, 252, ${0.24 + wFocus * 0.36})`
    ctx.lineWidth = 1
    ctx.stroke()

    // Subtle glass bottom rim
    ctx.beginPath()
    ctx.ellipse(cx, bottomCenterY, rx, ry, 0, 0, Math.PI)
    ctx.strokeStyle = isDark ? 'rgba(216, 180, 254, 0.13)' : 'rgba(192, 132, 252, 0.22)'
    ctx.lineWidth = 1
    ctx.stroke()

    // 2. Filled 3D cylinder value column
    const minFillPx = targetValues[i]! > 0 ? Math.max(8, valRatio * effectiveTrackH) : 0
    const fillH = targetValues[i]! > 0
      ? Math.max(valRatio * effectiveTrackH, Math.min(minFillPx, (currentHeights[i] ?? 0) > 0.01 ? minFillPx : 0))
      : Math.max(0, valRatio * effectiveTrackH)

    if (fillH > 0.5) {
      const barTopY = Math.max(trackTopY, bottomCenterY - fillH)

      if (wFocus > 0.05) {
        ctx.save()
        ctx.beginPath()
        ctx.ellipse(cx, baseY - 1, rx * 1.12, ry * 0.9, 0, 0, Math.PI * 2)
        ctx.fillStyle = isDark
          ? `rgba(168, 85, 247, ${0.24 * wFocus})`
          : `rgba(147, 51, 234, ${0.16 * wFocus})`
        ctx.fill()
        ctx.restore()
      }

      // Cylindrical horizontal gradient across the shaft
      const leftHighlight = isDark
        ? lerpRgba([147, 94, 222, 0.55], [192, 132, 252, 0.98], wFocus)
        : lerpRgba([233, 198, 255, 0.88], [178, 102, 248, 0.98], wFocus)
      const midBody = isDark
        ? lerpRgba([126, 70, 204, 0.5], [168, 85, 247, 0.98], wFocus)
        : lerpRgba([221, 174, 253, 0.86], [147, 51, 234, 0.98], wFocus)
      const rightShade = isDark
        ? lerpRgba([95, 48, 168, 0.46], [126, 34, 206, 0.96], wFocus)
        : lerpRgba([206, 152, 247, 0.84], [126, 34, 206, 0.98], wFocus)

      const barGrad = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0)
      barGrad.addColorStop(0, midBody)
      barGrad.addColorStop(0.28, leftHighlight)
      barGrad.addColorStop(0.68, midBody)
      barGrad.addColorStop(1, rightShade)

      drawCylinderBodyPath(ctx, cx, rx, ry, barTopY, bottomCenterY)
      ctx.fillStyle = barGrad
      ctx.fill()

      // Top ellipse cap (brighter pastel on resting bars, deep vivid violet on active bar like reference)
      ctx.beginPath()
      ctx.ellipse(cx, barTopY, rx, ry, 0, 0, Math.PI * 2)
      ctx.fillStyle = isDark
        ? lerpRgba([167, 118, 235, 0.78], [107, 33, 168, 1], wFocus)
        : lerpRgba([240, 212, 255, 0.96], [107, 33, 168, 1], wFocus)
      ctx.fill()

      // Delicate top cap rim highlight
      ctx.strokeStyle = isDark
        ? lerpRgba([216, 180, 254, 0.25], [233, 213, 255, 0.55], wFocus)
        : lerpRgba([255, 255, 255, 0.55], [168, 85, 247, 0.5], wFocus)
      ctx.lineWidth = 0.9
      ctx.stroke()
    }

    // 3. X-axis label
    ctx.font = wFocus > 0.45
      ? '600 11.5px "Geist", system-ui, sans-serif'
      : '500 11.5px "Geist", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillStyle = wFocus > 0.45 ? activeAxisTextColor : axisTextColor
    ctx.fillText(compact ? bucket.shortLabel : bucket.grade, cx, baseY + 12)

    nextHitBoxes.push({
      idx: i,
      left: padLeft + stepW * i,
      right: padLeft + stepW * (i + 1),
      top: trackTopY - 26,
      bottom: baseY + 28,
    })
  }

  hitBoxes = nextHitBoxes

  // 4. Floating Pill Callout Badge above active cylinder's frosted glass cap
  const targetPillX = centers[active] ?? padLeft + stepW * 0.5
  if (currentPillX < 0 || reducedMotion) {
    currentPillX = targetPillX
  }
  else {
    const diffPill = targetPillX - currentPillX
    if (Math.abs(diffPill) > 0.4) {
      currentPillX += diffPill * 0.22
      needsMoreFrames = true
    }
    else {
      currentPillX = targetPillX
    }
  }

  const badgeText = formatCalloutValue(buckets[active]!)
  ctx.font = '600 11.5px "Geist Mono", "Geist", system-ui, sans-serif'
  const textW = ctx.measureText(badgeText).width
  const pillW = Math.max(38, textW + 18)
  const pillH = 22
  const clampedPillX = Math.max(
    padLeft + pillW / 2,
    Math.min(width - padRight - pillW / 2, currentPillX),
  )
  const pillX = clampedPillX - pillW / 2
  const pillY = Math.max(4, trackTopY - ry - pillH - 8)

  // Soft elevation shadow behind badge
  ctx.save()
  ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.35)' : 'rgba(15, 23, 42, 0.08)'
  ctx.shadowBlur = 8
  ctx.shadowOffsetY = 2
  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 11)
  ctx.fillStyle = isDark ? '#27243d' : '#f1f5f9'
  ctx.fill()
  ctx.restore()

  drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, 11)
  ctx.strokeStyle = isDark ? 'rgba(216, 180, 254, 0.35)' : 'rgba(148, 163, 184, 0.35)'
  ctx.lineWidth = 1
  ctx.stroke()

  ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(badgeText, pillX + pillW / 2, pillY + pillH / 2 + 0.5)

  ctx.restore()
  return needsMoreFrames
}

function lerpRgba(
  a: [number, number, number, number],
  b: [number, number, number, number],
  t: number,
): string {
  const clamped = Math.max(0, Math.min(1, t))
  const r = Math.round(a[0] + (b[0] - a[0]) * clamped)
  const g = Math.round(a[1] + (b[1] - a[1]) * clamped)
  const bl = Math.round(a[2] + (b[2] - a[2]) * clamped)
  const al = (a[3] + (b[3] - a[3]) * clamped).toFixed(3)
  return `rgba(${r}, ${g}, ${bl}, ${al})`
}

function renderFrame(nowMs: number) {
  rafId = null
  const more = drawScene(nowMs)
  if (more) {
    rafId = requestAnimationFrame(renderFrame)
  }
}

function pointerColumnIndex(event: PointerEvent): number | null {
  const canvas = canvasRef.value
  if (!canvas)
    return null
  const rect = canvas.getBoundingClientRect()
  const x = event.clientX - rect.left
  const y = event.clientY - rect.top
  for (const box of hitBoxes) {
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)
      return box.idx
  }
  return null
}

function handlePointerMove(event: PointerEvent) {
  const idx = pointerColumnIndex(event)
  hoveredIdx.value = idx
  isCanvasHovering.value = idx !== null
}

function handlePointerLeave() {
  hoveredIdx.value = null
  isCanvasHovering.value = false
}

function handleCanvasClick(event: PointerEvent) {
  const idx = pointerColumnIndex(event)
  if (idx !== null) {
    toggleGradeSelection(idx)
  }
}

watch(
  [canvasRef, gradeBuckets, metric, displayCurrency, exchangeRateKhr, () => colorMode.value, activeIdx],
  () => {
    scheduleDraw()
  },
  { deep: true },
)

onMounted(() => {
  reducedMotion = typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  mountStartMs = performance.now()
  scheduleDraw()

  if (canvasWrapRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      scheduleDraw()
    })
    resizeObserver.observe(canvasWrapRef.value)
  }
})

onBeforeUnmount(() => {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  }
})
</script>

<template>
  <Card class="motion-card overflow-hidden">
    <CardHeader class="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <CardTitle class="text-base font-semibold">
            {{ locale === 'km' ? 'ទិន្នន័យសិស្សថ្នាក់ទី ៧–១២' : 'Grade 7–12 Student Overview' }}
          </CardTitle>
          <Badge variant="secondary" class="tabular-nums text-[11px]">
            {{ gradeTotalStudents }} {{ locale === 'km' ? 'នាក់' : 'students' }}
          </Badge>
          <Badge v-if="unassignedGrade" variant="outline" class="tabular-nums text-[11px] text-muted-foreground">
            +{{ unassignedGrade.studentCount }} {{ locale === 'km' ? 'មិនទាន់កំណត់ថ្នាក់' : 'unassigned' }}
          </Badge>
        </div>
        <CardDescription class="tabular-nums">
          {{
            locale === 'km'
              ? `តម្លៃសិក្សាប្រចាំខែសរុប ${formatMoney(gradeTotalMonthlyUsd, 'USD')} នៅគ្រប់កម្រិតថ្នាក់ទី ៧–១២`
              : `Total monthly student value: ${formatMoney(gradeTotalMonthlyUsd, 'USD')} across Grades 7–12`
          }}
        </CardDescription>
      </div>

      <div class="inline-flex shrink-0 self-start rounded-lg bg-muted/60 p-1 sm:self-auto" role="tablist" aria-label="Grade chart metric">
        <button
          type="button"
          role="tab"
          :aria-selected="metric === 'students'"
          class="motion-pill pressable rounded-md px-3 py-1 text-xs font-medium transition-colors"
          :class="metric === 'students' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
          @click="metric = 'students'"
        >
          {{ locale === 'km' ? 'ចំនួនសិស្ស' : 'Students' }}
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="metric === 'value'"
          class="motion-pill pressable rounded-md px-3 py-1 text-xs font-medium transition-colors"
          :class="metric === 'value' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'"
          @click="metric = 'value'"
        >
          {{ locale === 'km' ? 'តម្លៃថ្លៃសិក្សា' : 'Tuition Value' }}
        </button>
      </div>
    </CardHeader>

    <CardContent>
      <div class="grid items-stretch gap-5 lg:grid-cols-12">
        <!-- Left: 3D Glass Cylinder Canvas -->
        <div class="lg:col-span-8">
          <div ref="canvasWrapRef" class="relative h-[250px] w-full sm:h-[272px]">
            <ClientOnly>
              <canvas
                ref="canvasRef"
                role="img"
                :aria-label="chartAriaLabel"
                class="block size-full select-none"
                :class="isCanvasHovering ? 'cursor-pointer' : 'cursor-default'"
                @pointermove="handlePointerMove"
                @pointerleave="handlePointerLeave"
                @click="handleCanvasClick"
              />
              <template #fallback>
                <Skeleton class="size-full rounded-xl" />
              </template>
            </ClientOnly>
          </div>
        </div>

        <!-- Right: Selected Grade Inspector -->
        <div class="flex flex-col justify-between gap-4 rounded-xl border bg-muted/20 p-4 lg:col-span-4">
          <div class="space-y-3">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="size-2.5 rounded-full bg-violet-600 dark:bg-violet-400" />
                <h3 class="text-sm font-semibold text-foreground">
                  {{ activeBucket.grade }}
                </h3>
              </div>
              <Badge variant="outline" class="tabular-nums text-[11px]">
                {{ activeSharePercent }}% {{ locale === 'km' ? 'នៃសរុប' : 'share' }}
              </Badge>
            </div>

            <div class="divide-y text-xs">
              <div class="motion-row -mx-2 flex items-center justify-between rounded-md px-2 py-2">
                <span class="text-muted-foreground">{{ locale === 'km' ? 'សិស្សសកម្ម' : 'Active Students' }}</span>
                <span class="font-semibold text-foreground tabular-nums">{{ activeBucket.studentCount }}</span>
              </div>
              <div class="motion-row -mx-2 flex items-center justify-between rounded-md px-2 py-2">
                <span class="text-muted-foreground">{{ locale === 'km' ? 'តម្លៃថ្លៃសិក្សាប្រចាំខែ' : 'Monthly Tuition Value' }}</span>
                <span class="font-semibold text-foreground tabular-nums">{{ formatMoney(activeBucket.monthlyExpectedUsd, 'USD') }}</span>
              </div>
              <div class="motion-row -mx-2 flex items-center justify-between rounded-md px-2 py-2">
                <span class="text-muted-foreground">{{ locale === 'km' ? 'ឯកសារសិក្សា' : 'Study Documents' }}</span>
                <span class="font-semibold text-foreground tabular-nums">{{ activeBucket.documentCount }}</span>
              </div>
            </div>
          </div>

          <div class="space-y-3 border-t pt-3">
            <div class="grid grid-cols-6 gap-1">
              <button
                v-for="(bucket, idx) in gradeBuckets"
                :key="bucket.grade"
                type="button"
                class="motion-pill pressable rounded-md border py-1 text-center text-[11px] font-medium tabular-nums transition-colors"
                :class="activeIdx === idx
                  ? 'border-violet-500/40 bg-violet-600 text-white shadow-xs dark:bg-violet-500'
                  : 'border-border/60 bg-background/70 text-muted-foreground hover:bg-muted hover:text-foreground'"
                :aria-label="bucket.grade"
                @click="toggleGradeSelection(idx)"
              >
                {{ bucket.shortLabel }}
              </button>
            </div>

            <div class="flex items-center justify-between gap-2 text-xs">
              <NuxtLink
                to="/admin/classes"
                class="motion-pill pressable group inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground"
              >
                <span>{{ locale === 'km' ? 'មើលថ្នាក់រៀន' : 'Classes' }}</span>
                <Icon name="i-lucide-arrow-right" class="motion-icon-nudge size-3.5" />
              </NuxtLink>
              <NuxtLink
                :to="`/admin/documents?grade=${encodeURIComponent(activeBucket.grade)}`"
                class="motion-pill pressable group inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                <span>{{ activeBucket.grade }} {{ locale === 'km' ? 'ឯកសារ' : 'docs' }}</span>
                <Icon name="i-lucide-arrow-right" class="motion-icon-nudge size-3.5" />
              </NuxtLink>
            </div>
          </div>
        </div>
      </div>
    </CardContent>
  </Card>
</template>
