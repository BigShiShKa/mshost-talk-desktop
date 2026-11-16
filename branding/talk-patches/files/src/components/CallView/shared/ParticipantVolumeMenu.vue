<!-- SPDX-FileCopyrightText: 2026 MSHost contributors
     SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { mediaPreferences, setParticipantVolume, setScreenVolume } from '../../../utils/media/mshostMediaSettings.js'
const props = defineProps({ actor: { type: Object, required: true }, x: Number, y: Number, kind: { type: String, default: 'participant' } })
const emit = defineEmits(['close'])
const isScreen = computed(() => props.kind === 'screen')
const label = computed(() => isScreen.value ? 'Громкость демонстрации' : 'Громкость голоса')
const percent = ref(isScreen.value ? mediaPreferences().getScreenVolume(props.actor) : mediaPreferences().getParticipantVolume(props.actor))
const panel = ref(null)
const slider = ref(null)
function update(value) { percent.value = (isScreen.value ? setScreenVolume : setParticipantVolume)(props.actor, Number(value)) }
function outside(event) { if (!panel.value?.contains(event.target)) emit('close') }
function keydown(event) { if (event.key === 'Escape') { event.stopPropagation(); emit('close') } }
onMounted(() => {
	slider.value?.focus()
	document.addEventListener('pointerdown', outside)
	document.addEventListener('keydown', keydown)
})
onUnmounted(() => {
	document.removeEventListener('pointerdown', outside)
	document.removeEventListener('keydown', keydown)
})
</script>
<template>
	<div ref="panel" class="mshost-participant-volume" role="dialog" :aria-label="label"
		:style="{ left: x + 'px', top: y + 'px' }" @contextmenu.prevent>
		<label>{{ label }}: {{ percent }}%
			<input ref="slider" type="range" min="0" max="200" step="1" :value="percent"
				:aria-label="label" @input="update($event.target.value)">
		</label>
		<button type="button" @click="emit('close')">Закрыть</button>
	</div>
</template>
<style scoped>
.mshost-participant-volume { position: fixed; z-index: 100000; width: 270px; padding: 16px; border-radius: 12px; background: var(--color-main-background); color: var(--color-main-text); box-shadow: 0 4px 24px #0005; }
label { display: block; } input { display: block; width: 100%; } button { margin: 8px 8px 0 0; }
</style>
