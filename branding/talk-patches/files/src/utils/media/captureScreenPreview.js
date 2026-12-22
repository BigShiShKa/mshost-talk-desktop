/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import { awaitScreenFrame } from './awaitScreenFrame.js'

export const MAX_PREVIEW_URL_LENGTH = 32000

// Accept only bounded JPEGs with dimensions matching their SOF header, never remote URLs.
export function validPreviewImage(value) {
	if (!value || !Number.isInteger(value.width) || !Number.isInteger(value.height)
		|| value.width < 1 || value.width > 640 || value.height < 1 || value.height > 360
		|| typeof value.image !== 'string' || value.image.length > MAX_PREVIEW_URL_LENGTH
		|| !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value.image)) return false
	try {
		const bytes = Uint8Array.from(atob(value.image.slice(23)), c => c.charCodeAt(0))
		if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return false
		for (let offset = 2; offset + 8 < bytes.length;) {
			if (bytes[offset] !== 255) return false
			const marker = bytes[offset + 1], length = bytes[offset + 2] * 256 + bytes[offset + 3]
			if (length < 2 || offset + 2 + length > bytes.length) return false
			if ([192,193,194].includes(marker)) return bytes[offset + 5] * 256 + bytes[offset + 6] === value.height && bytes[offset + 7] * 256 + bytes[offset + 8] === value.width
			offset += length + 2
		}
	} catch { return false }
	return false
}

export function captureScreenPreview(stream, { signal } = {}) {
	return awaitScreenFrame(stream, { signal, timeoutMs: 8000, onFrame(video) {
		if (!video.videoWidth || !video.videoHeight) throw new Error('Screen dimensions unavailable')
		const scale = Math.min(1, 640 / video.videoWidth, 360 / video.videoHeight)
		const canvas = document.createElement('canvas')
		canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
		canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
		for (let attempt = 0; attempt < 4; attempt++) {
			canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
			const value = { image: canvas.toDataURL('image/jpeg', 0.65), width: canvas.width, height: canvas.height }
			if (validPreviewImage(value)) return value
			canvas.width = Math.max(1, Math.floor(canvas.width / 2))
			canvas.height = Math.max(1, Math.floor(canvas.height / 2))
		}
		throw new Error('Screen preview exceeds size limit')
	} })
}
