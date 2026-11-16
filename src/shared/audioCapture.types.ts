/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
export type AudioCaptureSelection = { sourceId: string, audioMode: 'application' | 'system-excluding-talk' }
export type AudioCaptureRead = { data: Uint8Array, ended: boolean, error?: string }
export type AudioCaptureStarted = { captureId: string, sampleRate: 48000, channels: 2 }
