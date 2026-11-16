/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import TrackSinkSource from './TrackSinkSource.js'

export default class MicrophoneGain extends TrackSinkSource {
	constructor() {
		super()
		this._addInputTrackSlot()
		this._addOutputTrackSlot()
		this._gain = 1
		this._context = null
		this._source = null
		this._gainNode = null
	}

	setGain(value) {
		this._gain = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1
		if (this._gainNode) this._gainNode.gain.value = this._gain
	}

	_handleInputTrack(id, track) {
		this.destroy()
		if (!track) return
		this._context = new window.AudioContext()
		this._source = this._context.createMediaStreamSource(new MediaStream([track]))
		this._gainNode = this._context.createGain()
		this._gainNode.gain.value = this._gain
		const destination = this._context.createMediaStreamDestination()
		this._source.connect(this._gainNode)
		this._gainNode.connect(destination)
		const output = destination.stream.getAudioTracks()[0]
		output.enabled = track.enabled
		this._setOutputTrack('default', output)
		if (this._context.state === 'suspended') void this._context.resume()
	}

	_handleInputTrackEnabled(id, enabled) {
		this._setOutputTrackEnabled('default', enabled)
	}

	destroy() {
		const output = this.getOutputTrack()
		this._setOutputTrack('default', null)
		output?.stop()
		this._source?.disconnect()
		this._gainNode?.disconnect()
		if (this._context) void this._context.close().catch(() => {})
		this._context = null
		this._source = null
		this._gainNode = null
	}
}
