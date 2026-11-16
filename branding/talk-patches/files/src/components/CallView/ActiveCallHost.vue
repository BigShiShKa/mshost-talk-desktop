<!-- SPDX-FileCopyrightText: 2026 MSHost contributors
     SPDX-License-Identifier: AGPL-3.0-or-later -->
<script setup>
import { computed, provide, toRef } from 'vue'
import { useRouter } from 'vue-router'
import { useStore } from 'vuex'
import { useActorStore } from '../../stores/actor.ts'
import { ACTIVE_CALL_TOKEN } from '../../stores/activeCall.js'
import { localMediaModel } from '../../utils/webrtc/index.js'
import CallView from './CallView.vue'
import TopBar from '../TopBar/TopBar.vue'
const props = defineProps({ token: { type: String, required: true }, expanded: Boolean })
provide(ACTIVE_CALL_TOKEN, toRef(props, 'token'))
const store = useStore()
const router = useRouter()
const actorStore = useActorStore()
const name = computed(() => store.getters.conversation(props.token)?.displayName || 'Разговор')
function toggleMicrophone() {
	if (localMediaModel.attributes.audioEnabled) localMediaModel.disableAudio()
	else localMediaModel.enableAudio()
}
async function leave() { await store.dispatch('leaveCall', { token: props.token, participantIdentifier: actorStore.participantIdentifier }) }
</script>
<template>
	<section class="mshost-active-call" :class="{ 'mshost-active-call--expanded': expanded }" aria-label="Текущий звонок">
		<div v-if="!expanded" class="mshost-active-call__bar">
			<strong>{{ name }}</strong>
			<button type="button" @click="toggleMicrophone">{{ localMediaModel.attributes.audioEnabled ? 'Выключить микрофон' : 'Включить микрофон' }}</button>
			<button type="button" @click="router.push({ name: 'conversation', params: { token } })">Вернуться в звонок</button>
			<button type="button" @click="leave">Завершить звонок</button>
		</div>
		<div v-show="expanded" class="mshost-active-call__view"><TopBar :isInCall="true" /><CallView :token="token" /></div>
	</section>
</template>
<style scoped>
.mshost-active-call { flex: 0 0 auto; min-width: 0; }
.mshost-active-call--expanded { flex: 1 1 auto; height: 100%; min-height: 0; }
.mshost-active-call__view { height: 100%; display: flex; flex-direction: column; min-height: 0; }
.mshost-active-call__bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 60px; padding: 8px 16px; padding-inline-start: calc(var(--default-clickable-area, 44px) + 2 * var(--app-navigation-padding, 8px)); background: var(--color-primary-element-light); }
.mshost-active-call__bar strong { flex: 1 1 160px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
