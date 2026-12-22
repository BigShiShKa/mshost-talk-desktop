/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
// Live audio must recover freshness after a stalled consumer, not replay its backlog.
// Capacity tolerates normal pipe/IPC batching; it is not a mandatory playout delay.
const MAX_PCM_BYTES = 48000 * 2 * 4 * 0.08
export class CaptureAudioBuffer {
	ready = false
	private handshake = Buffer.alloc(0)
	private pcm = Buffer.alloc(0)
	append(bytes: Buffer) {
		if (!this.ready) {
			this.handshake = Buffer.concat([this.handshake, bytes])
			const end = this.handshake.indexOf(10)
			if (end < 0) { if (this.handshake.length > 4096) throw new Error('Invalid capture handshake'); return }
			if (end > 4096) throw new Error('Invalid capture handshake')
			const info = JSON.parse(this.handshake.subarray(0, end).toString('utf8')) as { protocol?: unknown, sampleRate?: unknown, channels?: unknown, format?: unknown } | null
			if (info?.protocol !== 1 || info.sampleRate !== 48000 || info.channels !== 2 || info.format !== 'f32le') throw new Error('Unsupported capture protocol')
			bytes = this.handshake.subarray(end + 1)
			this.handshake = Buffer.alloc(0)
			this.ready = true
		}
		this.pcm = Buffer.concat([this.pcm, bytes])
		if (this.pcm.length > MAX_PCM_BYTES) {
			const discard = Math.ceil((this.pcm.length - MAX_PCM_BYTES) / 8) * 8
			this.pcm = this.pcm.subarray(discard)
		}
	}
	read(): Uint8Array {
		const length = Math.floor(this.pcm.length / 8) * 8
		const result = Uint8Array.from(this.pcm.subarray(0, length))
		this.pcm = this.pcm.subarray(length)
		return result
	}
}
