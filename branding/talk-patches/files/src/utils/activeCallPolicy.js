/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
export function conversationTransition(from, to, activeCallToken) {
	if (activeCallToken) return { leave: null, join: null, fetchParticipants: to || null }
	return { leave: from && from !== to ? from : null, join: to && from !== to ? to : null, fetchParticipants: null }
}
export function navigateAfterCallEnd(viewedToken, endedToken, voiceRoom) {
	return !!voiceRoom && viewedToken === endedToken
}
/** Server-requested call transfers deliberately move signaling, unlike chat browsing. */
export async function transferConversation(state, target, operations) {
	const previous = state.token
	if (previous === target) return operations.navigate(target)
	await operations.prepare(target, previous)
	if (!previous) return operations.navigate(target)
	state.transferTarget = target
	try {
		await operations.leave(previous)
		await operations.join(target)
		await operations.navigate(target)
	} finally { state.transferTarget = null }
}
