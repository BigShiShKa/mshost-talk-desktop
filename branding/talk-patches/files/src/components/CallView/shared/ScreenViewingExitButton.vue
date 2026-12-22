<!-- SPDX-FileCopyrightText: 2026 MSHost contributors
     SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import IconMonitorOff from 'vue-material-design-icons/MonitorOff.vue'
import { getWatchedScreen, requestExitScreen, SCREEN_VIEWING_EVENT } from '../../../utils/media/ScreenShareViewing.js'
const props = defineProps({ token: { type: String, required: true }, localPeerId: { type: String, default: null } })
const selected = ref(getWatchedScreen(props.token))
const watching = computed(() => selected.value !== null && selected.value !== props.localPeerId)
function refresh() { selected.value = getWatchedScreen(props.token) }
watch(() => props.token, refresh)
onMounted(() => { window.addEventListener(SCREEN_VIEWING_EVENT, refresh); refresh() })
onUnmounted(() => window.removeEventListener(SCREEN_VIEWING_EVENT, refresh))
</script>
<template>
	<NcButton v-if="watching" id="screen-viewing-exit-button" variant="error"
		aria-label="Выйти с трансляции" title="Выйти с трансляции"
		@click.stop="requestExitScreen(token, selected)">
		<template #icon><IconMonitorOff :size="20" /></template>
	</NcButton>
</template>
