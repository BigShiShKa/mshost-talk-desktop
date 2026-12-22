/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import { createApp } from 'vue'
import ParticipantVolumeMenu from '../../components/CallView/shared/ParticipantVolumeMenu.vue'
let closeCurrent = null
export function openParticipantVolume(event, participant, token, kind = 'participant') {
	if (!participant?.actorId || !participant?.actorType) return
	event?.preventDefault()
	event?.stopPropagation()
	closeCurrent?.()
	const previousFocus = document.activeElement
	const rect = event?.currentTarget?.getBoundingClientRect?.()
	const x = Math.max(8, Math.min(event?.clientX || rect?.left || 16, window.innerWidth - 294))
	const y = Math.max(8, Math.min(event?.clientY || rect?.bottom || 16, window.innerHeight - (kind === 'screen' ? 260 : 180)))
	const container = document.body.appendChild(document.createElement('div'))
	const app = createApp(ParticipantVolumeMenu, { actor: { ...participant, token }, kind, x, y, onClose: () => closeCurrent?.() })
	closeCurrent = () => { closeCurrent = null; app.unmount(); container.remove(); previousFocus?.focus?.() }
	app.mount(container)
}
