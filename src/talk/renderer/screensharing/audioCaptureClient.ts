/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import type { AudioCaptureSelection, AudioCaptureStarted, AudioCaptureRead } from '../../../shared/audioCapture.types.ts'
import { showError } from '@nextcloud/dialogs'
export async function createApplicationAudio(selection: AudioCaptureSelection, videoTrack: MediaStreamTrack) {
	const started: AudioCaptureStarted = await window.TALK_DESKTOP.startAudioCapture(selection)
	const context = new AudioContext({ sampleRate: started.sampleRate })
	let stopped = false
	let node: AudioWorkletNode | undefined
	let destination: MediaStreamAudioDestinationNode | undefined
	let timer: ReturnType<typeof setTimeout> | undefined
	const stop = () => {
		if (stopped) return
		stopped = true
		clearTimeout(timer)
		node?.port.postMessage({ stop: true })
		node?.disconnect()
		destination?.stream.getTracks().forEach(track => track.stop())
		void context.close().catch(() => {})
		void window.TALK_DESKTOP.stopAudioCapture(started.captureId).catch(() => {})
		videoTrack.removeEventListener('ended', stop)
	}
	try {
		await context.audioWorklet.addModule(new URL('./pcm.worklet.js', import.meta.url).href)
		node = new AudioWorkletNode(context, 'mshost-pcm-source', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] })
		destination = context.createMediaStreamDestination()
		node.connect(destination)
		await context.resume()
		const track = destination.stream.getAudioTracks()[0]
		videoTrack.addEventListener('ended', stop)
		async function poll() {
			if (stopped) return
			if (track.readyState === 'ended' || videoTrack.readyState === 'ended') { stop(); return }
			try {
				const result: AudioCaptureRead = await window.TALK_DESKTOP.readAudioCapture(started.captureId)
				if (stopped) return
				if (result.ended) { showError('Передача звука приложения остановлена'); stop(); return }
				if (result.data.length) {
					const samples = new Float32Array(Uint8Array.from(result.data).buffer)
					node!.port.postMessage({ samples }, [samples.buffer])
				}
				timer = setTimeout(poll, 10)
			} catch {
				if (!stopped) { showError('Не удалось продолжить передачу звука приложения'); stop() }
			}
		}
		void poll()
		return { track, stop }
	} catch (error) { stop(); throw error }
}
