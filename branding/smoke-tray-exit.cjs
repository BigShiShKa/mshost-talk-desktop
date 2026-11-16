/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { app, BrowserWindow, ipcMain } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
// Only the unused icon loader is replaced; Electron app/window/unload are real.
new Function('require', 'module', 'exports', fs.readFileSync(path.join(__dirname, '../src/app/app.tray.js'), 'utf8'))(name => name.includes('icons.utils') ? {} : require(name), { exports: {} }, {})
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-exit-check-'))
app.setPath('userData', profile)
let unloaded = 0, closed = 0
ipcMain.on('test:unloaded', event => { unloaded++; event.returnValue = true })
const timer = setTimeout(() => { console.error('FAIL: Quit was blocked by beforeunload'); app.exit(1) }, 8000)
app.on('will-quit', () => {
	clearTimeout(timer)
	try { assert.equal(unloaded, 2); assert.equal(closed, 2); console.log('PASS: explicit Quit closes both call/menu windows and runs unload cleanup') }
	catch (error) { console.error(error); process.exitCode = 1 }
})
app.whenReady().then(async () => {
	const preload = path.join(profile, 'preload.cjs')
	fs.writeFileSync(preload, "const {ipcRenderer}=require('electron');window.addEventListener('beforeunload',e=>{e.returnValue=false});window.addEventListener('unload',()=>ipcRenderer.sendSync('test:unloaded'))")
	for (const title of ['Synthetic call', 'Synthetic open menu']) {
		const win = new BrowserWindow({ show: false, webPreferences: { preload, sandbox: true, contextIsolation: true } })
		win.once('closed', () => closed++)
		await win.loadURL('data:text/html,<!doctype html><title>' + title + '</title>')
	}
	app.quit()
}).catch(error => { console.error(error); app.exit(1) })
