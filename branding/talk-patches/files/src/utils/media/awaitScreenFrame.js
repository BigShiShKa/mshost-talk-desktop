/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
export function awaitScreenFrame(stream, { signal, timeoutMs = 12000, onFrame } = {}) {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) { reject(new DOMException('Cancelled', 'AbortError')); return }
		if (!stream?.getVideoTracks().some(track => track.readyState === 'live')) { reject(new Error('Screen unavailable')); return }
		const video = document.createElement('video')
		let settled = false, frameId
		const finish = (error, result) => {
			if (settled) return
			settled = true
			clearTimeout(timer)
			signal?.removeEventListener('abort', abort)
			video.removeEventListener('error', fail)
			video.removeEventListener('loadeddata', ready)
			if (frameId !== undefined) video.cancelVideoFrameCallback(frameId)
			video.pause()
			video.srcObject = null
			video.remove()
			if (error) reject(error)
			else resolve(result)
		}
		const abort = () => finish(new DOMException('Cancelled', 'AbortError'))
		const fail = () => finish(new Error('Screen playback failed'))
		const ready = () => {
			try { finish(undefined, onFrame?.(video)) } catch (error) { finish(error) }
		}
		const timer = setTimeout(() => finish(new DOMException('Screen did not open', 'TimeoutError')), timeoutMs)
		video.muted = true
		video.playsInline = true
		video.srcObject = stream
		signal?.addEventListener('abort', abort, { once: true })
		video.addEventListener('error', fail, { once: true })
		if (video.requestVideoFrameCallback) frameId = video.requestVideoFrameCallback(ready)
		else video.addEventListener('loadeddata', ready, { once: true })
		video.play().catch(finish)
	})
}
