<!--
  - SPDX-FileCopyrightText: 2024 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<script setup lang="ts">
import type { ScreensharingSourceId } from './screensharing.types.ts'
import type { ScreenShareSelection } from './screensharing.profile.ts'

import { ref } from 'vue'
import DesktopMediaSourceDialog from './DesktopMediaSourceDialog.vue'

const showDialog = ref<boolean>(false)

let promiseWithResolvers: PromiseWithResolvers<ScreenShareSelection | { sourceId: '' }> | null = null

/**
 * @param sourceId - Selected screensharing sourceID
 */
function handlePrompt(selection: ScreenShareSelection | '') {
	promiseWithResolvers?.resolve(selection === '' ? { sourceId: '' } : selection)
	promiseWithResolvers = null
	showDialog.value = false
}

/**
 * Prompt user to select a desktop media source to share and return the selected sourceId or an empty string if canceled
 *
 * @return sourceId of the selected mediaSource or an empty string if canceled
 */
async function promptDesktopMediaSource(signal?: AbortSignal) {
	signal?.throwIfAborted()
	if (promiseWithResolvers) {
		return promiseWithResolvers.promise
	}
	showDialog.value = true
	promiseWithResolvers = Promise.withResolvers()
	const abort = () => handlePrompt('')
	signal?.addEventListener('abort', abort, { once: true })
	try { return await promiseWithResolvers.promise }
	finally { signal?.removeEventListener('abort', abort) }
}

defineExpose({ promptDesktopMediaSource })
</script>

<template>
	<DesktopMediaSourceDialog v-if="showDialog" @submit="handlePrompt($event)" @cancel="handlePrompt('')" />
</template>
