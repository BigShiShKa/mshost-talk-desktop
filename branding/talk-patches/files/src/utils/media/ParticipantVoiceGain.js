/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
export default class ParticipantVoiceGain {
	constructor(stream, percent = 100) {
		this.context = new window.AudioContext()
		this.source = this.context.createMediaStreamSource(stream)
		this.gainNode = this.context.createGain()
		this.destination = this.context.createMediaStreamDestination()
		this.source.connect(this.gainNode)
		this.gainNode.connect(this.destination)
		this.stream = this.destination.stream
		this.setVolume(percent)
		if (this.context.state === 'suspended') void this.context.resume()
	}
	setVolume(percent) {
		this.gainNode.gain.value = Number.isFinite(percent) ? Math.max(0, Math.min(200, percent)) / 100 : 1
	}
	destroy() {
		this.source.disconnect()
		this.gainNode.disconnect()
		this.stream.getTracks().forEach(track => track.stop())
		void this.context.close().catch(() => {})
	}
}
