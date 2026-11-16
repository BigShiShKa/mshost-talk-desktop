/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
export type ScreenShareProfile = { fps: 30 | 60, height: 360 | 480 | 720 | 1080 }
export type ScreenAudioMode = 'none' | 'application' | 'system-excluding-talk'
export type ScreenShareSelection = { sourceId: string, profile: ScreenShareProfile, audioMode: ScreenAudioMode }
export const DEFAULT_SCREEN_PROFILE: ScreenShareProfile = { fps: 30, height: 720 }

export function validateSelection(value: ScreenShareSelection): ScreenShareSelection {
	if (!value || !/^(?:(?:screen|window):\d+:\d+|entire-desktop:0:0)$/.test(value.sourceId)
		|| ![30, 60].includes(value.profile?.fps) || ![360, 480, 720, 1080].includes(value.profile?.height)) throw new Error('Недопустимый профиль демонстрации')
	const modes = value.sourceId.startsWith('window:') ? ['none', 'application'] : ['none', 'system-excluding-talk']
	if (!modes.includes(value.audioMode)) throw new Error('Режим звука не соответствует выбранному источнику')
	return { sourceId: value.sourceId, profile: { ...value.profile }, audioMode: value.audioMode }
}

export function profileConstraints(profile: ScreenShareProfile, width: number, height: number): MediaTrackConstraints {
	if (![30, 60].includes(profile.fps) || ![360, 480, 720, 1080].includes(profile.height)
		|| !Number.isFinite(width) || !Number.isFinite(height) || width < 2 || height < 2) throw new Error('Недопустимые размеры источника')
	const scale = Math.min(1, profile.height / height)
	const outputWidth = Math.max(2, Math.floor(width * scale / 2) * 2)
	const outputHeight = Math.max(2, Math.floor(height * scale / 2) * 2)
	return { width: { ideal: outputWidth, max: outputWidth }, height: { ideal: outputHeight, max: outputHeight }, frameRate: { ideal: profile.fps, max: profile.fps } }
}
