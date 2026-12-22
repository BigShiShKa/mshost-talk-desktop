/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */

export function updateScreenAvailability(state, id, available) {
	const exists = state.screens.includes(id)
	if (exists === !!available) return state
	const screens = available ? [...state.screens, id] : state.screens.filter(peer => peer !== id)
	let watchedScreenId = state.watchedScreenId
	if (available && watchedScreenId === null) watchedScreenId = id
	if (!available && watchedScreenId === id) watchedScreenId = screens[0] ?? null
	return { screens, watchedScreenId }
}

export function selectScreen(state, id) {
	return state.screens.includes(id) ? { screens: state.screens, watchedScreenId: id } : state
}

export function exitScreen(state) {
	return { screens: state.screens, watchedScreenId: null }
}

export const SCREEN_VIEWING_EVENT = 'mshost-screen-viewing'
export const SCREEN_EXIT_EVENT = 'mshost-screen-exit'
const watchedScreens = new Map()
const watchedOwners = new Map()
const screenJoins = new Map()

export function setScreenJoinState(token, peerId, status) {
	if (status === 'idle') screenJoins.delete(token)
	else screenJoins.set(token, { peerId, status })
	window.dispatchEvent(new Event(SCREEN_VIEWING_EVENT))
}

export function getScreenJoinState(token, peerId) {
	const state = screenJoins.get(token)
	return state && state.peerId === peerId ? state.status : 'idle'
}

export function clearScreenJoinError(token, peerId) {
	if (getScreenJoinState(token, peerId) === 'error') setScreenJoinState(token, peerId, 'idle')
}

export function setWatchedScreen(token, peerId, owner) {
	if (peerId === null) { watchedScreens.delete(token); watchedOwners.delete(token) }
	else {
		if (owner) watchedOwners.set(token, { peerId, actor: owner })
		else if (watchedOwners.get(token)?.peerId !== peerId) watchedOwners.delete(token)
		watchedScreens.set(token, peerId)
	}
	window.dispatchEvent(new Event(SCREEN_VIEWING_EVENT))
}

export function isScreenWatched(token, peerId) {
	return typeof token === 'string' && token.length > 0 && typeof peerId === 'string' && peerId.length > 0 && watchedScreens.get(token) === peerId
}

export function canExitScreenForActor(token, actor) {
	const peerId = getWatchedScreen(token)
	if (!peerId || !actor) return false
	const owner = watchedOwners.get(token)
	if (owner && (owner.actor.actorId !== actor.actorId || owner.actor.actorType !== actor.actorType)) return false
	if (actor.peerId) return isScreenWatched(token, actor.peerId)
	return !!owner && !!actor.actorId && !!actor.actorType
}

export function requestExitScreenForActor(token, actor) {
	if (canExitScreenForActor(token, actor)) requestExitScreen(token, getWatchedScreen(token))
}

export function getWatchedScreen(token) {
	return watchedScreens.get(token) ?? null
}

export function requestExitScreen(token, peerId) {
	if (!isScreenWatched(token, peerId)) return
	window.dispatchEvent(new CustomEvent(SCREEN_EXIT_EVENT, { detail: { token, peerId } }))
}
