/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import type { AudioCaptureSelection, AudioCaptureStarted, AudioCaptureRead } from '../../../shared/audioCapture.types.ts'
import { showError } from '@nextcloud/dialogs'
export async function createApplicationAudio(selection: AudioCaptureSelection, videoTrack: MediaStreamTrack, signal?: AbortSignal) {
	let started: AudioCaptureStarted | undefined
	let context: AudioContext | undefined
	let stopped = false
	let node: AudioWorkletNode | undefined
	let destination: MediaStreamAudioDestinationNode | undefined
	let timer: ReturnType<typeof setTimeout> | undefined
	const videoEnded = () => videoTrack.readyState === 'ended'
	const stop = () => {
		if (stopped) return
		stopped = true
		clearTimeout(timer)
		node?.port.postMessage({ stop: true })
		node?.disconnect()
		destination?.stream.getTracks().forEach(track => track.stop())
		void context?.close().catch(() => {})
		if (started) void window.TALK_DESKTOP.stopAudioCapture(started.captureId).catch(() => {})
		videoTrack.removeEventListener('ended', stop)
		signal?.removeEventListener('abort', abort)
	}
	const abort = () => { void window.TALK_DESKTOP.cancelAudioCapture().catch(() => {}); stop() }
	try {
		signal?.throwIfAborted()
		signal?.addEventListener('abort', abort, { once: true })
		videoTrack.addEventListener('ended', stop)
		// Prepare the consumer before recording: worklet/module startup must not queue old sound.
		context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
		await context.audioWorklet.addModule(new URL('./pcm.worklet.js', import.meta.url).href)
		if (stopped || signal?.aborted || videoEnded()) throw new DOMException('Демонстрация отменена', 'AbortError')
		node = new AudioWorkletNode(context, 'mshost-pcm-source', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] })
		destination = context.createMediaStreamDestination()
		node.connect(destination)
		await context.resume()
		signal?.throwIfAborted()
		if (stopped || videoEnded()) throw new DOMException('Демонстрация отменена', 'AbortError')
		const result: AudioCaptureStarted = await window.TALK_DESKTOP.startAudioCapture(selection)
		started = result
		if (stopped || signal?.aborted || videoEnded()) { void window.TALK_DESKTOP.stopAudioCapture(result.captureId).catch(() => {}); throw new DOMException('Демонстрация отменена', 'AbortError') }
		const track = destination.stream.getAudioTracks()[0]
		async function poll() {
			if (stopped) return
			if (track.readyState === 'ended' || videoTrack.readyState === 'ended') { stop(); return }
			try {
				const result: AudioCaptureRead = await window.TALK_DESKTOP.readAudioCapture(started!.captureId)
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
