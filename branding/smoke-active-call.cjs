/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { app, BrowserWindow } = require('electron')
const esbuild = require('esbuild')
const { parse, compileScript } = require('@vue/compiler-sfc')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const resultFile = path.resolve(root, '../../Builds/TalkDesktop/active-call-smoke.json')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-call-check-')))
app.whenReady().then(async () => {
	let win
	try {
		const vue = require.resolve('vue/dist/vue.esm-bundler.js')
		const sfcPath = path.join(root, 'branding/talk-patches/files/src/components/CallView/ActiveCallHost.vue')
		const code = compileScript(parse(fs.readFileSync(sfcPath, 'utf8')).descriptor, { id: 'call-check', inlineTemplate: true }).content
		const fixture = `import { reactive, h, inject, onMounted, onUnmounted } from 'vue';
export const state = reactive({ mounts:0, unmounts:0, audioEnabled:true, viewed:'a', calls:[], routes:[] });
export const useStore = () => ({ getters: { conversation: token => ({ displayName:'Call '+token }) }, dispatch: async (...args) => { state.calls.push(args) } });
export const useRouter = () => ({ push: route => { state.routes.push(route); state.viewed=route.params.token } });
export const useActorStore = () => ({ participantIdentifier:'actor-a' });
export const ACTIVE_CALL_TOKEN = Symbol.for('mshost-active-call-token');
export const localMediaModel = { attributes:state, disableAudio:()=>state.audioEnabled=false, enableAudio:()=>state.audioEnabled=true };
export default { setup() { const token=inject(ACTIVE_CALL_TOKEN); onMounted(()=>state.mounts++); onUnmounted(()=>state.unmounts++); return ()=>h('div', {id:'call-fixture'}, token.value) } };`
		const bundle = (await esbuild.build({ stdin: { contents: `import { createApp, h, nextTick } from 'vue'; import Host from 'host'; import { state } from 'fixture'; window.check={state,nextTick}; window.check.app=createApp({render:()=>h(Host,{token:'a',expanded:state.viewed==='a'})}); window.check.app.mount('#app');`, resolveDir: root }, bundle: true, write: false, format: 'iife', platform: 'browser', logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' }, plugins: [{ name: 'isolated-call-boundaries', setup(build) {
			build.onResolve({ filter: /^vue$/ }, () => ({ path: vue }))
			build.onResolve({ filter: /^(host|fixture|vue-router|vuex)$|stores\/(actor.ts|activeCall.js)$|webrtc\/index.js$|CallView.vue$|TopBar.vue$/ }, args => ({ path: args.path === 'host' ? 'host' : args.path.endsWith('TopBar.vue') ? 'topbar' : 'fixture', namespace: 'call-check' }))
			build.onLoad({ filter: /.*/, namespace: 'call-check' }, args => ({ contents: args.path === 'host' ? code : args.path === 'topbar' ? `import {h,inject} from 'vue'; export default {setup(){const token=inject(Symbol.for('mshost-active-call-token'));return()=>h('div',{id:'top-bar-fixture'},token.value)}}` : fixture, resolveDir: root }))
		} }] })).outputFiles[0].text
		win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
		await win.loadURL('data:text/html,<!doctype html><title>Call host test</title><div id="app"></div>')
		await win.webContents.executeJavaScript(bundle)
		const result = await win.webContents.executeJavaScript(`(async()=>{
			const {state,nextTick,app}=check; const topbar=document.querySelector('#top-bar-fixture')?.textContent; state.viewed='b'; await nextTick();
			const before={mounts:state.mounts,unmounts:state.unmounts,callToken:document.querySelector('#call-fixture').textContent,hidden:document.querySelector('.mshost-active-call__view').style.display};
			let buttons=document.querySelectorAll('button'); buttons[0].click(); await nextTick(); const muted=!state.audioEnabled && buttons[0].textContent==='Включить микрофон';
			buttons[1].click(); await nextTick(); const returned=state.viewed==='a';
			state.viewed='c'; await nextTick(); document.querySelectorAll('button')[2].click(); await nextTick();
			const calls=JSON.parse(JSON.stringify(state.calls)); const routes=JSON.parse(JSON.stringify(state.routes)); const stable=state.mounts===1 && state.unmounts===0;
			app.unmount(); return {topbar,before,muted,returned,calls,routes,stable,unmounts:state.unmounts};
		})()`)
		assert.deepEqual(result.before, { mounts: 1, unmounts: 0, callToken: 'a', hidden: 'none' })
		assert(result.muted && result.returned && result.stable)
		assert.deepEqual(result.calls, [['leaveCall', { token: 'a', participantIdentifier: 'actor-a' }]])
		assert.equal(result.unmounts, 1)
		assert.equal(result.topbar, 'a', 'existing call top bar must remain available under call A context')
		fs.writeFileSync(resultFile, JSON.stringify({ passed: true, ...result, scope: 'Real Vue component in Electron; router/store/media boundaries simulated, no live account or call' }, null, 2))
		console.log('PASS: persistent Vue call host, token A while viewing B/C, microphone/return/end controls')
	} catch (error) { console.error(error); process.exitCode = 1; fs.writeFileSync(resultFile, JSON.stringify({ passed: false, error: error.stack })) }
	finally { win?.destroy(); app.exit(process.exitCode || 0) }
})
