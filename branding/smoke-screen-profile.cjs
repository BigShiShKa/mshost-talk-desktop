/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { app, BrowserWindow, desktopCapturer, session } = require('electron')
const esbuild = require('esbuild')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const resultFile = path.resolve(root, '../../Builds/TalkDesktop/screen-profile-smoke.json')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-screen-check-')))
app.whenReady().then(async () => {
	let win
	try {
		const partition = session.fromPartition('mshost-screen-profile-fixture')
		partition.protocol.handle('https', () => new Response('<!doctype html><title>MSHost synthetic screen fixture</title><canvas id="c" width="1280" height="720"></canvas><script>const ctx=c.getContext("2d"); let x=0; setInterval(()=>{ctx.fillStyle="blue";ctx.fillRect(0,0,1280,720);ctx.fillStyle="white";ctx.fillRect((x+=8)%1200,30,80,80)},16)</script>'))
		win = new BrowserWindow({ title: 'MSHost synthetic screen fixture', width: 1280, height: 720, x: -32000, y: -32000, show: true, webPreferences: { session: partition, sandbox: true, contextIsolation: true, backgroundThrottling: false } })
		await win.loadURL('https://mshost.invalid/screen-fixture')
		const source = (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })).find(item => item.name === 'MSHost synthetic screen fixture')
		assert(source, 'isolated synthetic window must be enumerable')
		const bundle = (await esbuild.build({ stdin: { contents: `export { captureDesktopMedia } from './src/talk/renderer/screensharing/captureDesktopMedia.ts'`, resolveDir: root }, bundle: true, write: false, format: 'iife', globalName: 'CaptureCheck', platform: 'browser', logLevel: 'silent', plugins: [{ name: 'no-account-boundaries', setup(build) {
			build.onResolve({ filter: /@nextcloud\/dialogs|audioCaptureClient.ts$/ }, () => ({ path: 'boundary', namespace: 'screen-check' }))
			build.onLoad({ filter: /.*/, namespace: 'screen-check' }, () => ({ contents: `export const showError=console.error; export const createApplicationAudio=()=>{throw new Error('Audio not requested in this test')}` }))
		} }] })).outputFiles[0].text
		await win.webContents.executeJavaScript(bundle)
		const profiles = await win.webContents.executeJavaScript(`(async()=>{
			const results=[];
			for(const fps of [30,60]) for(const height of [360,480,720,1080]) {
				const stream=await CaptureCheck.captureDesktopMedia({sourceId:${JSON.stringify(source.id)},profile:{fps,height},audioMode:'none'});
				const video=stream.getVideoTracks()[0]; const settings=video.getSettings();
				results.push({fps,height,actual:settings,audioTracks:stream.getAudioTracks().length}); stream.getTracks().forEach(track=>track.stop());
			} return results;
		})()`)
		for (const profile of profiles) {
			assert(profile.actual.height <= profile.height)
			assert(profile.actual.frameRate <= profile.fps && profile.actual.frameRate > 0)
			assert.equal(profile.audioTracks, 0)
		}
		fs.writeFileSync(resultFile, JSON.stringify({ passed: true, profiles, scope: 'Real Chromium capture of an isolated synthetic window; track settings, not sent/viewer FPS or live call' }, null, 2))
		console.log('PASS: actual Chromium capture for all eight profiles', JSON.stringify(profiles.map(({ fps, height, actual }) => ({ fps, height, actual }))))
	} catch (error) { console.error(error); fs.writeFileSync(resultFile, JSON.stringify({ passed: false, error: error.stack })); process.exitCode = 1 }
	finally { win?.destroy(); app.exit(process.exitCode || 0) }
})
