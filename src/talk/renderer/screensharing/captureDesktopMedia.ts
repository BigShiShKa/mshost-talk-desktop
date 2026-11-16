/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import { showError } from '@nextcloud/dialogs'
import { createApplicationAudio } from './audioCaptureClient.ts'
import { profileConstraints, validateSelection, type ScreenShareSelection } from './screensharing.profile.ts'
export async function captureDesktopMedia(value: ScreenShareSelection | { sourceId: '' }): Promise<MediaStream> {
	if (!value.sourceId) throw new DOMException('Демонстрация отменена', 'NotAllowedError')
	const selection = validateSelection(value as ScreenShareSelection)
	let stream: MediaStream | undefined
	try {
		const mandatory = { chromeMediaSource: 'desktop', maxFrameRate: selection.profile.fps,
			...(selection.sourceId === 'entire-desktop:0:0' ? {} : { chromeMediaSourceId: selection.sourceId }) }
		// Electron's desktop capture uses Chromium-specific mandatory constraints.
		stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory } } as unknown as MediaStreamConstraints)
		const video = stream.getVideoTracks()[0]
		const settings = video.getSettings()
		await video.applyConstraints(profileConstraints(selection.profile, settings.width ?? 1920, settings.height ?? 1080))
		video.contentHint = 'motion'
		if (selection.audioMode !== 'none') {
			const audio = await createApplicationAudio({ sourceId: selection.sourceId, audioMode: selection.audioMode }, video)
			stream.addTrack(audio.track)
		}
		return stream
	} catch (error) {
		stream?.getTracks().forEach(track => track.stop())
		showError('Не удалось запустить демонстрацию с выбранными параметрами. Проверьте источник и режим звука.')
		throw error
	}
}
