/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
/* global AudioWorkletProcessor, registerProcessor */
class MshostPcmSource extends AudioWorkletProcessor {
	constructor() {
		super()
		this.chunks = []
		this.offset = 0
		this.queued = 0
		this.stopped = false
		this.port.onmessage = ({ data }) => {
			if (data.stop) { this.stopped = true; this.chunks = []; this.queued = 0; return }
			if (!(data.samples instanceof Float32Array) || !data.samples.length || data.samples.length % 2) return
			this.chunks.push(data.samples)
			this.queued += data.samples.length
			while (this.queued > 48000 && this.chunks.length) {
				const remaining = this.chunks[0].length - this.offset
				const discard = Math.min(remaining, this.queued - 48000)
				this.offset += discard
				this.queued -= discard
				if (this.offset === this.chunks[0].length) { this.chunks.shift(); this.offset = 0 }
			}
		}
	}
	process(inputs, outputs) {
		const channels = outputs[0]
		for (const channel of channels) channel.fill(0)
		if (this.stopped) return false
		for (let frame = 0; frame < channels[0].length; frame++) {
			if (!this.chunks.length) break
			const chunk = this.chunks[0]
			for (let channel = 0; channel < Math.min(2, channels.length); channel++) channels[channel][frame] = chunk[this.offset + channel]
			this.offset += 2; this.queued -= 2
			if (this.offset === chunk.length) { this.chunks.shift(); this.offset = 0 }
		}
		return true
	}
}
registerProcessor('mshost-pcm-source', MshostPcmSource)
