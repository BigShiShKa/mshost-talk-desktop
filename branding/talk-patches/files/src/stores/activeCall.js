/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import { reactive } from 'vue'
export const ACTIVE_CALL_TOKEN = Symbol.for('mshost-active-call-token')
export const activeCallState = reactive({ token: null, transferTarget: null })
export function startActiveCall(token) { activeCallState.token = token }
export function endActiveCall(token) { if (activeCallState.token === token) activeCallState.token = null }
