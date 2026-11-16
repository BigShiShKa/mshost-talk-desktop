/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
export type CaptureSourceIdentity = { pid?: number, created?: string }
export function assertCaptureSender(registered: boolean, mainFrame: boolean, actualUrl: string, expectedUrl: string) {
	if (!registered || !mainFrame) throw new Error('Untrusted audio capture sender')
	const actual = new URL(actualUrl)
	const expected = new URL(expectedUrl)
	if (actual.origin !== expected.origin || actual.pathname !== expected.pathname) throw new Error('Untrusted audio capture page')
}
export function captureArguments(sourceId: string, mode: string, sources: Map<string, CaptureSourceIdentity>, ownPid: number): string[] {
	if (typeof sourceId !== 'string' || !sources.has(sourceId)) throw new Error('Capture source is no longer available')
	if (mode === 'application') {
		const window = /^window:(\d+):\d+$/.exec(sourceId)
		const source = sources.get(sourceId)!
		if (!window || !source.pid || source.pid === ownPid || !source.created || !/^\d+$/.test(source.created)) throw new Error('Application audio source is unavailable')
		return ['--capture', mode, window[1], String(source.pid), String(ownPid), source.created]
	}
	if (mode === 'system-excluding-talk' && /^(screen:\d+:\d+|entire-desktop:0:0)$/.test(sourceId)) return ['--capture', mode, '0', '0', String(ownPid), '0']
	throw new Error('Audio mode does not match source')
}
