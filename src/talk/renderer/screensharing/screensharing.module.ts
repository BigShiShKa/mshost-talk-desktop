/**
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

export { getDesktopMediaSource } from './getDesktopMediaSource.ts'

/** Globals are registered before setupWebPage applies the authenticated user.
 * Keep user-dependent capture libraries unloaded until capture is requested.
 */
export async function captureDesktopMedia(...args: Parameters<typeof import('./captureDesktopMedia.ts').captureDesktopMedia>) {
	const capture = await import('./captureDesktopMedia.ts')
	return capture.captureDesktopMedia(...args)
}
