<script setup lang="ts">
withDefaults(defineProps<{
  columns?: number
  rows?: number
}>(), {
  columns: 5,
  rows: 4,
})

function widthClass(col: number, total: number): string {
  if (col === 1)
    return 'w-32'
  if (col === total)
    return 'ml-auto w-24'
  return col % 2 === 0 ? 'w-20' : 'w-16'
}
</script>

<template>
  <TableBody>
    <TableRow v-for="r in rows" :key="r">
      <TableCell v-for="c in columns" :key="c">
        <Skeleton class="h-4" :class="widthClass(c, columns)" />
      </TableCell>
    </TableRow>
  </TableBody>
</template>
