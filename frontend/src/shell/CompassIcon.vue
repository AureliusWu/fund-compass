<script setup lang="ts">
import { pictograms, type Glyph } from './navigation'
defineProps<{ name: Glyph; size?: number }>()
</script>

<template>
  <svg :width="size ?? 20" :height="size ?? 20" fill="none" viewBox="0 0 24 24" stroke="currentColor"
    stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path :d="pictograms[name]" />
  </svg>
</template>
