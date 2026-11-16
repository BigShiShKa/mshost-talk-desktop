/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import { getCurrentUser } from '@nextcloud/auth'
import BrowserStorage from '../../services/BrowserStorage.js'
import { MediaPreferences } from './MediaPreferences.js'

export const MICROPHONE_VOLUME_EVENT = 'mshost-microphone-volume'
export const PARTICIPANT_VOLUME_EVENT = 'mshost-participant-volume'
export const SCREEN_VOLUME_EVENT = 'mshost-screen-volume'

export function mediaPreferences() {
	return new MediaPreferences(BrowserStorage, window.location.origin, getCurrentUser()?.uid ?? 'guest')
}
export function setMicrophoneVolume(value) {
	const percent = mediaPreferences().setMicrophoneVolume(value)
	window.dispatchEvent(new CustomEvent(MICROPHONE_VOLUME_EVENT, { detail: percent }))
	return percent
}
export function setParticipantVolume(actor, value) {
	const percent = mediaPreferences().setParticipantVolume(actor, value)
	window.dispatchEvent(new CustomEvent(PARTICIPANT_VOLUME_EVENT))
	return percent
}
export function setScreenVolume(actor, value) {
	const percent = mediaPreferences().setScreenVolume(actor, value)
	window.dispatchEvent(new CustomEvent(SCREEN_VOLUME_EVENT))
	return percent
}
