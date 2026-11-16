/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
export function conversationTransition(from, to, activeCallToken) {
	if (activeCallToken) return { leave: null, join: null, fetchParticipants: to || null }
	return { leave: from && from !== to ? from : null, join: to && from !== to ? to : null, fetchParticipants: null }
}
export function navigateAfterCallEnd(viewedToken, endedToken, voiceRoom) {
	return !!voiceRoom && viewedToken === endedToken
}
