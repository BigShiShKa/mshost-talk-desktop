/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */

const pendingUpdates = new WeakMap()

/** Apply the desktop screen profile after RTP encodings have been negotiated. */
export function configureScreenSenders(pc) {
	return Promise.all(pc.getSenders().filter(sender => sender.track?.kind === 'video').map(sender => {
		const update = (pendingUpdates.get(sender) ?? Promise.resolve()).catch(() => {}).then(async () => {
			if (pc.connectionState === 'closed' || !sender.track || sender.track.readyState === 'ended') return
			const parameters = sender.getParameters()
			if (!parameters.encodings?.length) return
			const frameRate = sender.track.getConstraints().frameRate
			const requestedRate = typeof frameRate === 'number' ? frameRate : frameRate?.max ?? frameRate?.ideal
			const maxFramerate = Number.isFinite(requestedRate) && requestedRate > 0 ? Math.min(60, requestedRate) : 60
			for (const encoding of parameters.encodings) {
				encoding.maxBitrate = 20000000
				encoding.maxFramerate = maxFramerate
			}
			await sender.setParameters(parameters)
		})
		pendingUpdates.set(sender, update)
		return update
	}))
}
