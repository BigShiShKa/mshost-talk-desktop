/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import { captureScreenPreview, validPreviewImage } from './captureScreenPreview.js'

export const SCREEN_PREVIEW_MESSAGE = 'mshostScreenPreview'
export const SCREEN_PREVIEW_REQUEST = 'mshostScreenPreviewRequest'

export class ScreenPreviewService {
	constructor({ webrtc, signaling, participants, isInCall, capture = captureScreenPreview, clock = globalThis }) {
		Object.assign(this, { webrtc, signaling, participants, isInCall, capture, clock })
		this.received = new Map()
		this.requests = new Map()
		this.replied = new Map()
		this.current = null
		this.destroyed = false
		this.onStart = () => this.start(webrtc.getLocalScreen())
		this.onStop = () => this.stop()
		this.onMessage = message => this.receive(message)
		this.onScreenPeer = (model, peer) => { if (peer) this.request(model, true) }
		this.onAdd = (collection, model) => this.watchModel(model)
		this.onRemove = (collection, model) => this.remove(model)
		webrtc.on('localScreenAdded', this.onStart)
		webrtc.on('localScreenStopped', this.onStop)
		signaling.on('message', this.onMessage)
		participants.on('add', this.onAdd)
		participants.on('remove', this.onRemove)
		for (const model of participants.callParticipantModels) this.watchModel(model)
		if (webrtc.getLocalScreen()) this.onStart()
	}

	now() { return this.clock.now?.() ?? Date.now() }

	send(to, type, payload) {
		if (this.destroyed || !this.isInCall() || !this.participants.get(to)) return
		if (type === SCREEN_PREVIEW_MESSAGE && (this.webrtc.screenPreviewEncryptionRequired || this.webrtc.screenPreviewEncryption)) {
			payload = this.webrtc.screenPreviewEncryption?.encryptScreenPreview(to, payload)
			if (!payload) return
		}
		this.signaling.emit('message', { to, roomType: 'video', type, payload })
	}

	publish(payload) {
		if (this.webrtc.screenPreviewEncryptionRequired || this.webrtc.screenPreviewEncryption) {
			for (const model of this.participants.callParticipantModels) this.send(model.get('peerId'), SCREEN_PREVIEW_MESSAGE, payload)
		} else this.webrtc.sendToAll(SCREEN_PREVIEW_MESSAGE, payload)
	}

	watchModel(model) {
		model.on('change:screenPeer', this.onScreenPeer)
		this.request(model)
	}

	request(model, force = false) {
		const peerId = model.get('peerId')
		if (!peerId || (!force && this.requests.has(peerId))) return
		for (const timer of this.requests.get(peerId) ?? []) this.clock.clearTimeout(timer)
		const timers = []
		this.requests.set(peerId, timers)
		const send = () => this.send(peerId, SCREEN_PREVIEW_REQUEST, { version: 1 })
		send()
		for (const delay of [1000, 3000]) timers.push(this.clock.setTimeout(send, delay))
	}

	remove(model) {
		model.off('change:screenPeer', this.onScreenPeer)
		const id = model.get('peerId')
		for (const timer of this.requests.get(id) ?? []) this.clock.clearTimeout(timer)
		this.requests.delete(id)
		this.received.delete(id)
		this.replied.delete(id)
		model.set('screenPreview', null)
	}

	start(stream) {
		if (this.current?.stream === stream) return
		this.stop()
		if (!stream || !this.isInCall() || this.destroyed) return
		const state = this.current = { stream, id: crypto.randomUUID(), revision: 0, attempts: 0, controller: new AbortController(), busy: false, latest: null }
		state.interval = this.clock.setInterval(() => this.snapshot(state), 60000)
		this.snapshot(state)
	}

	async snapshot(state) {
		if (this.current !== state || state.busy || !this.isInCall()) return
		state.busy = true
		state.attempts++
		try {
			const image = await this.capture(state.stream, { signal: state.controller.signal })
			if (this.current !== state || state.controller.signal.aborted || !this.isInCall() || !validPreviewImage(image)) return
			state.latest = { version: 1, shareId: state.id, revision: ++state.revision, ...image }
			this.publish(state.latest)
		} catch (error) {
			if (this.current === state && !state.controller.signal.aborted && !state.latest && state.attempts < 3) state.retry = this.clock.setTimeout(() => this.snapshot(state), 1000)
		} finally { state.busy = false }
	}

	stop() {
		const state = this.current
		this.current = null
		if (!state) return
		state.controller.abort()
		this.clock.clearInterval(state.interval)
		this.clock.clearTimeout(state.retry)
		if (!this.destroyed && this.isInCall()) this.publish({ version: 1, shareId: state.id, revision: ++state.revision, ended: true })
	}

	receive(message) {
		if (this.destroyed || !this.isInCall() || !message?.from) return
		const model = this.participants.get(message.from)
		if (!model) return
		if (message.type === SCREEN_PREVIEW_REQUEST && message.payload?.version === 1) {
			if (!this.current?.latest || this.now() - (this.replied.get(message.from) ?? -Infinity) < 1000) return
			this.replied.set(message.from, this.now())
			this.send(message.from, SCREEN_PREVIEW_MESSAGE, this.current.latest)
			return
		}
		if (message.type === 'unshareScreen') { this.retire(message.from, model); return }
		if (message.type !== SCREEN_PREVIEW_MESSAGE) return
		const value = this.webrtc.screenPreviewEncryptionRequired || this.webrtc.screenPreviewEncryption
			? this.webrtc.screenPreviewEncryption?.decryptScreenPreview(message.from, message.payload)
			: message.payload
		if (value?.version !== 1 || typeof value.shareId !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(value.shareId) || !Number.isSafeInteger(value.revision) || value.revision < 1) return
		let state = this.received.get(message.from)
		if (!state) { state = { id: null, revision: 0, retired: [] }; this.received.set(message.from, state) }
		if (state.retired.includes(value.shareId)) return
		if (value.ended === true) {
			if (!state.id || state.id === value.shareId) this.retire(message.from, model, value.shareId)
			return
		}
		if (!validPreviewImage(value) || (state.id === value.shareId && state.revision > value.revision)) return
		if (state.id && state.id !== value.shareId) this.retire(message.from, model)
		state.id = value.shareId
		state.revision = value.revision
		model.set('screenPreview', { image: value.image, width: value.width, height: value.height, shareId: value.shareId, revision: value.revision })
	}

	retire(peerId, model, id = this.received.get(peerId)?.id) {
		const state = this.received.get(peerId)
		if (state && id) { state.retired.push(id); state.retired = state.retired.slice(-8); state.id = null; state.revision = 0 }
		model.set('screenPreview', null)
	}

	destroy() {
		if (this.destroyed) return
		this.stop()
		this.destroyed = true
		this.webrtc.off('localScreenAdded', this.onStart)
		this.webrtc.off('localScreenStopped', this.onStop)
		this.signaling.off('message', this.onMessage)
		this.participants.off('add', this.onAdd)
		this.participants.off('remove', this.onRemove)
		for (const model of this.participants.callParticipantModels) this.remove(model)
	}
}
