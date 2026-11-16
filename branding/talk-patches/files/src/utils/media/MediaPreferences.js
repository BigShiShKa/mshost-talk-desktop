/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
export class MediaPreferences {
	constructor(storage, server, account) {
		this.storage = storage
		this.scope = [server, account]
	}
	key(kind, actor = null) {
		const identity = actor ? [actor.actorType, actor.actorId,
			actor.actorType === 'users' ? '' : (actor.token ?? '')] : []
		return `mshost-media:${JSON.stringify([...this.scope, kind, ...identity])}`
	}
	read(key, maximum) {
		try {
			const raw = this.storage.getItem(key)
			const value = raw === null || raw === '' ? 100 : Number(raw)
			return Number.isFinite(value) ? Math.max(0, Math.min(maximum, value)) : 100
		} catch { return 100 }
	}
	write(key, value, maximum) {
		const percent = Number.isFinite(Number(value)) ? Math.max(0, Math.min(maximum, Number(value))) : 100
		this.storage.setItem(key, String(percent))
		return percent
	}
	getMicrophoneVolume() { return this.read(this.key('microphone'), 100) }
	setMicrophoneVolume(value) { return this.write(this.key('microphone'), value, 100) }
	getParticipantVolume(actor) { return this.read(this.key('participant', actor), 200) }
	setParticipantVolume(actor, value) { return this.write(this.key('participant', actor), value, 200) }
	getScreenVolume(actor) { return this.read(this.key('screen', actor), 200) }
	setScreenVolume(actor, value) { return this.write(this.key('screen', actor), value, 200) }
}
