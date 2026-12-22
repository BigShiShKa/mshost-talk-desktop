/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */

const states = new WeakMap()

function negotiate(peer, state) {
	if (state.queued) return
	state.queued = true
	queueMicrotask(async () => {
		state.queued = false
		const pc = peer.pc
		if (!state.pending || state.busy || pc.signalingState !== 'stable' || !pc.remoteDescription) return
		state.busy = true
		state.pending = false
		try {
			const offer = await pc.createOffer()
			if (pc.signalingState !== 'stable') { state.pending = true; return }
			await pc.setLocalDescription(offer)
			peer.send('offer', pc.localDescription)
		} catch (error) {
			state.pending = true
			console.warn('Could not update screen subscription:', error.name)
		} finally { state.busy = false }
	})
}

export function applyScreenReceiverState(peer, enabled, { force = false, allowOffer = true } = {}) {
	if (!peer || peer.type !== 'screen' || peer.sharemyscreen || peer.closed || typeof enabled !== 'boolean') return
	let state = states.get(peer)
	if (!state) {
		state = { enabled: undefined, pending: false, queued: false, busy: false }
		states.set(peer, state)
		if (!peer.receiverOnly) peer.pc.addEventListener('signalingstatechange', () => negotiate(peer, state))
	}
	const changed = state.enabled !== enabled
	state.enabled = enabled
	// Mute locally immediately, including newly attached tracks. Never stop a remote track:
	// the same live stream must resume when the participant card is selected again.
	for (const receiver of peer.pc.getReceivers()) if (receiver.track) receiver.track.enabled = enabled
	if (peer.receiverOnly) {
		if (changed || force) peer.send('selectStream', { audio: enabled, video: enabled })
		return
	}
	// Direct calls negotiate only this receiving screen connection, never camera/voice.
	for (const transceiver of peer.pc.getTransceivers()) {
		if (transceiver.stopped) continue
		const direction = enabled ? 'recvonly' : 'inactive'
		if (transceiver.direction !== direction) { transceiver.direction = direction; state.pending = true }
	}
	if (!allowOffer) state.pending = false // The answer being prepared carries these directions.
	else negotiate(peer, state)
}
