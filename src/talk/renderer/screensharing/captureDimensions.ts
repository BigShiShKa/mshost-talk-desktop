/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
/** Chromium can expose placeholder track settings before the source's first frame. */
export async function captureDimensions(stream: MediaStream): Promise<{ width: number, height: number }> {
	const video = document.createElement('video')
	video.muted = true
	video.srcObject = stream
	let callback = 0
	let timer: ReturnType<typeof setTimeout> | undefined
	try {
		return await new Promise((resolve, reject) => {
			timer = setTimeout(() => reject(new Error('Источник демонстрации не предоставил кадр')), 8000)
			callback = video.requestVideoFrameCallback((_time, frame) => resolve({ width: frame.width, height: frame.height }))
			void video.play().catch(reject)
		})
	} finally {
		clearTimeout(timer)
		video.cancelVideoFrameCallback(callback)
		video.pause()
		video.srcObject = null
	}
}
