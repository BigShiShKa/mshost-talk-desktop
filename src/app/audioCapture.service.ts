/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { AudioCaptureSelection, AudioCaptureRead } from '../shared/audioCapture.types.ts'
import type { CaptureSourceIdentity } from './audioCapture.policy.ts'
import { app, ipcMain } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { assertCaptureSender, captureArguments } from './audioCapture.policy.ts'
import { CaptureAudioBuffer } from './audioCapture.protocol.ts'
const execute = promisify(execFile)
const trusted = new Map<number, { window: BrowserWindow, url: string, generation: number }>()
const snapshots = new Map<number, Map<string, CaptureSourceIdentity>>()
type Capture = { owner: number, child: ChildProcessWithoutNullStreams, buffer: CaptureAudioBuffer, ended: boolean, error?: string }
const captures = new Map<string, Capture>()
const starting = new Set<number>()
const helperPath = () => app.isPackaged ? path.join(process.resourcesPath, 'MSHostAudioCapture.exe') : path.join(app.getAppPath(), 'native/audio-capture/bin/MSHostAudioCapture.exe')

function authorize(event: IpcMainInvokeEvent) {
	const registration = trusted.get(event.sender.id)
	assertCaptureSender(!!registration && !registration.window.isDestroyed(), event.senderFrame === event.sender.mainFrame, event.senderFrame?.url ?? '', registration?.url ?? 'about:blank')
	return registration!
}
function stopCapture(id: string) {
	const entry = captures.get(id)
	if (!entry) return
	captures.delete(id)
	entry.child.stdin.on('error', () => {})
	entry.child.stdin.end('stop')
	const timer = setTimeout(() => entry.child.kill(), 2000)
	timer.unref()
	entry.child.once('close', () => clearTimeout(timer))
}
function stopOwner(owner: number) { for (const [id, entry] of captures) if (entry.owner === owner) stopCapture(id) }
export function registerAudioCaptureWindow(window: BrowserWindow, url: string) {
	const id = window.webContents.id
	const registration = { window, url, generation: 0 }
	trusted.set(id, registration)
	const invalidate = () => { registration.generation++; stopOwner(id); snapshots.delete(id) }
	window.webContents.on('will-navigate', invalidate)
	window.webContents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => { if (mainFrame && !inPlace) invalidate() })
	window.webContents.on('render-process-gone', invalidate)
	window.webContents.once('destroyed', () => { stopOwner(id); snapshots.delete(id); trusted.delete(id) })
}
async function support() {
	if (process.platform !== 'win32' || !fs.existsSync(helperPath())) return { supported: false }
	try {
		const { stdout } = await execute(helperPath(), ['--check'], { windowsHide: true, timeout: 3000, maxBuffer: 8192 })
		return { supported: (JSON.parse(stdout) as { supported?: unknown } | null)?.supported === true }
	} catch { return { supported: false } }
}
export async function rememberAudioCaptureSources(event: IpcMainInvokeEvent, sources: { id: string }[]) {
	authorize(event)
	let windows: { handle: string, pid: number, created: string }[] = []
	if ((await support()).supported) {
		try {
			const values = JSON.parse((await execute(helperPath(), ['--windows'], { windowsHide: true, timeout: 5000, maxBuffer: 512000 })).stdout)
			if (Array.isArray(values)) windows = values.filter((value): value is { handle: string, pid: number, created: string } => {
				if (!value || typeof value !== 'object') return false
				const item = value as { handle?: unknown, pid?: unknown, created?: unknown }
				return typeof item.handle === 'string' && typeof item.pid === 'number' && Number.isInteger(item.pid) && typeof item.created === 'string'
			})
		} catch { /* Screen-only capture remains available. */ }
	}
	const identities = new Map(windows.map(value => [value.handle, value]))
	const snapshot = new Map<string, CaptureSourceIdentity>()
	for (const source of sources) snapshot.set(source.id, identities.get(source.id.split(':')[1]) ?? {})
	snapshot.set('entire-desktop:0:0', {})
	authorize(event)
	snapshots.set(event.sender.id, snapshot)
}
export function setupAudioCaptureIPC() {
	ipcMain.handle('audioCapture:support', async event => { authorize(event); return support() })
	ipcMain.handle('audioCapture:start', async (event, selection: AudioCaptureSelection) => {
		const registration = authorize(event)
		const generation = registration.generation
		const stillCurrent = () => { authorize(event); if (registration.generation !== generation) throw new Error('Audio capture was cancelled') }
		if (starting.has(event.sender.id)) throw new Error('Audio capture is already starting')
		const args = captureArguments(selection?.sourceId, selection?.audioMode, snapshots.get(event.sender.id) ?? new Map(), process.pid)
		starting.add(event.sender.id)
		const id = randomUUID()
		try {
			if (!(await support()).supported) throw new Error('Selective audio capture is unsupported')
			stillCurrent()
			stopOwner(event.sender.id)
			const child = spawn(helperPath(), args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
			const entry: Capture = { owner: event.sender.id, child, buffer: new CaptureAudioBuffer(), ended: false }
			captures.set(id, entry)
			await new Promise<void>((resolve, reject) => {
				const timer = setTimeout(() => { stopCapture(id); reject(new Error('Audio capture initialization timed out')) }, 12000)
				child.stdout.on('data', (bytes: Buffer) => {
					try { entry.buffer.append(bytes); if (entry.buffer.ready) { clearTimeout(timer); resolve() } }
					catch { clearTimeout(timer); stopCapture(id); reject(new Error('Invalid audio capture protocol')) }
				})
				child.stderr.resume()
				child.once('error', () => { entry.ended = true; entry.error = 'AUDIO_CAPTURE_START_FAILED'; clearTimeout(timer); reject(new Error(entry.error)) })
				child.once('close', code => { entry.ended = true; if (code) entry.error = `AUDIO_CAPTURE_EXIT_${code}`; clearTimeout(timer); if (!entry.buffer.ready) reject(new Error('Application audio source is unavailable')) })
			})
			stillCurrent()
			if (!captures.has(id)) throw new Error('Audio capture was cancelled')
			return { captureId: id, sampleRate: 48000, channels: 2 }
		} catch (error) { stopCapture(id); throw error }
		finally { starting.delete(event.sender.id) }
	})
	ipcMain.handle('audioCapture:read', (event, id: string): AudioCaptureRead => {
		authorize(event)
		const entry = captures.get(id)
		if (!entry || entry.owner !== event.sender.id) throw new Error('Unknown audio capture')
		return { data: entry.buffer.read(), ended: entry.ended, error: entry.error }
	})
	ipcMain.handle('audioCapture:stop', (event, id: string) => {
		authorize(event)
		const entry = captures.get(id)
		if (entry && entry.owner !== event.sender.id) throw new Error('Unknown audio capture')
		stopCapture(id)
	})
	ipcMain.handle('audioCapture:cancel', event => {
		const registration = authorize(event)
		registration.generation++
		stopOwner(event.sender.id)
	})
	app.on('before-quit', () => { for (const id of captures.keys()) stopCapture(id) })
}
