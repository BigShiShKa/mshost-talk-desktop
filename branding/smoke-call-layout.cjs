/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { app, BrowserWindow } = require('electron')
const esbuild = require('esbuild')
const { parse, compileScript, compileStyleAsync } = require('@vue/compiler-sfc')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const output = path.join(root, '.superpowers/call-polish')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-call-layout-')))

app.whenReady().then(async () => {
	let win
	try {
		const read = file => fs.readFileSync(path.join(root, file), 'utf8')
		const upstream = file => {
			let source = read('spreed/' + file).replaceAll('\r\n', '\n')
			// Allow verification before the root agent integrates the proposed manifest edits.
			if (process.env.MSHOST_UI_PATCH_PREVIEW === '1') {
				for (const patch of JSON.parse(read('.superpowers/call-polish/ui-patches.json'))) {
					if (patch.path === file && source.includes(patch.find)) source = source.replace(patch.find, patch.replace)
				}
			}
			return source
		}
		const appSource = upstream('src/App.vue')
		const appContent = appSource.match(/<NcAppContent>([\s\S]*?)<\/NcAppContent>/)[1]
		const components = {
			host: read('branding/talk-patches/files/src/components/CallView/ActiveCallHost.vue'),
			layout: `<script setup>import Host from 'host'; import {state} from 'fixture'; const activeCallState=state.activeCall; const token={value:''};</script><template>${appContent.replaceAll('ActiveCallHost', 'Host').replaceAll(' === token', ' === state.viewed').replaceAll(' !== token', ' !== state.viewed')}</template>`,
			dialog: upstream('src/components/MediaSettings/AdvancedAudioDialog.vue'),
			volume: read('branding/talk-patches/files/src/components/CallView/shared/ParticipantVolumeMenu.vue'),
		}
		let css = ''
		const sources = {}
		for (const [name, source] of Object.entries(components)) {
			const descriptor = parse(source).descriptor
			const compiled = compileScript(descriptor, { id: name, inlineTemplate: true })
			sources[name] = compiled.content
			for (const style of descriptor.styles) {
				const result = await compileStyleAsync({ source: style.content, filename: name + '.vue', id: 'data-v-' + name, scoped: false, preprocessLang: style.lang })
				assert.equal(result.errors.length, 0)
				css += result.code
			}
		}
		for (const style of parse(appSource).descriptor.styles) {
			const result = await compileStyleAsync({ source: style.content, filename: 'App.vue', id: 'data-v-app', scoped: false, preprocessLang: style.lang })
			assert.equal(result.errors.length, 0)
			css += result.code
		}
		const fixture = `import {reactive,h,inject,onMounted,onUnmounted} from 'vue';
export const state=reactive({activeCall:{token:'a'},viewed:'a',mounts:0,unmounts:0,audioEnabled:true,calls:[],routes:[],mic:70,participant:130,screen:80});
export const useStore=()=>({getters:{conversation:token=>({displayName:'A very long ongoing call title '+token+' '.repeat(3)+'x'.repeat(160)})},dispatch:async(...args)=>state.calls.push(args)});
export const useRouter=()=>({push:route=>{state.routes.push(route);state.viewed=route.params.token}});
export const useActorStore=()=>({participantIdentifier:{sessionId:'session-a',actorId:'actor-a'}});
export const ACTIVE_CALL_TOKEN=Symbol.for('mshost-active-call-token');
export const localMediaModel={attributes:state,disableAudio:()=>state.audioEnabled=false,enableAudio:()=>state.audioEnabled=true,getWebRtc:()=>null};
export const mediaPreferences=()=>({getMicrophoneVolume:()=>state.mic,getParticipantVolume:()=>state.participant,getScreenVolume:()=>state.screen});
export const setMicrophoneVolume=value=>state.mic=value;
export const setParticipantVolume=(_actor,value)=>state.participant=value;
export const setScreenVolume=(_actor,value)=>state.screen=value;
export const useDevices=()=>({audioPreviewAvailable:{value:false},updateAudioStream:()=>{}});
export const useSettingsStore=()=>({noiseSuppression:false,noiseSuppressionWithModel:'none',echoCancellation:false,autoGainControl:false});
export const isSafari=false; export const isNoiseSuppressionModelSupported=false; export const t=(_app,text)=>text;
export default {setup(){const token=inject(ACTIVE_CALL_TOKEN);onMounted(()=>state.mounts++);onUnmounted(()=>state.unmounts++);return()=>h('div',{id:'call-fixture'},token.value)}};`
		const bundle = (await esbuild.build({ stdin: { contents: `import {createApp,h,nextTick} from 'vue'; import Layout from 'layout'; import Dialog from 'dialog'; import Volume from 'volume'; import {state} from 'fixture';
const Slot={setup:(_props,{slots})=>()=>h('div',slots.default?.())};
const app=createApp({render:()=>h(Layout)});app.component('router-view',{render:()=>h('div',{class:'main-view'},[h('header','Viewed chat '+state.viewed),h('div',{class:'chat-scroll'},[h('div',{style:'height:1600px'},'Messages'),h('button',{id:'chat-end'},'Latest message')])])});app.mount('#app-content-vue');
createApp({render:()=>h(Dialog)}).component('NcDialog',Slot).component('NcFormBox',Slot).component('NcFormBoxSwitch',Slot).component('NcRadioGroup',Slot).component('NcRadioGroupButton',Slot).mount('#dialog');
createApp({render:()=>h(Volume,{actor:{actorType:'users',actorId:'actor-a'},x:20,y:250})}).mount('#volume');
createApp({render:()=>h(Volume,{actor:{actorType:'users',actorId:'actor-a'},kind:'screen',x:340,y:250})}).mount('#screen-volume');
window.check={state,nextTick,app};`, resolveDir: root }, bundle: true, write: false, format: 'iife', platform: 'browser', logLevel: 'silent', define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' }, plugins: [{ name: 'call-layout-boundaries', setup(build) {
			build.onResolve({ filter: /^vue$/ }, () => ({ path: require.resolve('vue/dist/vue.esm-bundler.js') }))
			build.onResolve({ filter: /^(host|layout|dialog|volume|fixture|vue-router|vuex)$|^@nextcloud\/|stores\/(actor.ts|activeCall.js|settings.ts)$|webrtc\/index.js$|CallView.vue$|TopBar.vue$|mshostMediaSettings.js$|useDevices.js$|browserCheck.ts$|suppressNoise.ts$/ }, args => ({ path: sources[args.path] ? args.path : args.path.endsWith('TopBar.vue') ? 'topbar' : args.path.includes('@nextcloud/vue/') ? 'slot' : 'fixture', namespace: 'call-layout' }))
			build.onLoad({ filter: /.*/, namespace: 'call-layout' }, args => ({ contents: sources[args.path] || (args.path === 'topbar' ? `import {h} from 'vue';export default {render:()=>h('div',{id:'topbar'},'Call topbar')}` : args.path === 'slot' ? `import {h} from 'vue';export default {setup:(_props,{slots})=>()=>h('div',slots.default?.())}` : fixture), loader: 'ts', resolveDir: root }))
		} }] })).outputFiles[0].text
		win = new BrowserWindow({ show: false, width: 1100, height: 800, webPreferences: { sandbox: true, contextIsolation: true } })
		const baseCss = `:root{--default-clickable-area:44px;--default-grid-baseline:4px;--app-navigation-padding:8px}*{box-sizing:border-box}body{margin:0;font:14px sans-serif}#app-content-vue{position:relative;width:650px;height:380px;overflow:auto}.main-view{height:100%;display:flex;flex-direction:column;min-height:0}.chat-scroll{overflow:auto;flex:1;min-height:0}.navigation-toggle{position:absolute;left:8px;top:8px;width:44px;height:44px;z-index:2000}#dialog{width:620px;margin-top:30px}input[type=range]{height:20px}button{font:inherit}`
		await win.loadURL('data:text/html,' + encodeURIComponent(`<!doctype html><style>${baseCss}${css}</style><div id="app-content-vue"></div><button class="navigation-toggle">Nav</button><div id="dialog"></div><div id="volume"></div><div id="screen-volume"></div>`))
		await win.webContents.executeJavaScript(bundle)
		const result = await win.webContents.executeJavaScript(`(async()=>{const {state,nextTick}=check;state.viewed='b';await nextTick();const end=document.querySelector('#chat-end');end.scrollIntoView({block:'end'});await nextTick();
const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,centerY:r.top+r.height/2,width:r.width}};
const bar=rect(document.querySelector('.mshost-active-call__bar')),title=rect(document.querySelector('.mshost-active-call__bar strong')),nav=rect(document.querySelector('.navigation-toggle'));
const row=document.querySelector('.mshost-microphone-volume');const mic={label:row.querySelector('span')&&rect(row.querySelector('span')),slider:rect(row.querySelector('input')),output:row.querySelector('output')&&rect(row.querySelector('output'))};
const percent=document.querySelector('#volume input');percent.value='145';percent.dispatchEvent(new Event('input',{bubbles:true}));const screen=document.querySelector('#screen-volume input');screen.value='55';screen.dispatchEvent(new Event('input',{bubbles:true}));await nextTick();
return {bar,title,nav,mic,mounts:state.mounts,unmounts:state.unmounts,token:document.querySelector('#call-fixture').textContent,scrollTop:document.querySelector('#app-content-vue').scrollTop,chatHeight:rect(document.querySelector('.chat-scroll')).bottom,resetButtons:[...document.querySelectorAll('button')].filter(b=>b.textContent.includes('100%')).length,participant:state.participant,screen:state.screen,screenLabel:document.querySelector('#screen-volume').textContent};})()`)
		fs.mkdirSync(output, { recursive: true })
		fs.writeFileSync(path.join(output, 'ui-layout-smoke.json'), JSON.stringify(result, null, 2))
		fs.writeFileSync(path.join(output, 'ui-layout-smoke.png'), (await win.webContents.capturePage()).toPNG())
		assert(result.bar.top >= 0, 'chat autoscroll must keep the active call bar visible')
		assert.equal(result.scrollTop, 0, 'app content must not scroll away the call bar')
		assert(result.title.left >= result.nav.right, 'call title must clear the navigation toggle')
		assert(result.bar.right <= 650, 'long call name must not overflow the content')
		assert(result.chatHeight <= 380.1, 'chat scroll area must fit under the call bar')
		assert.equal(result.mounts, 1)
		assert.equal(result.unmounts, 0)
		assert.equal(result.token, 'a')
		assert(result.mic.label && result.mic.output, 'microphone control must have label, range, percentage')
		assert(result.mic.label.right < result.mic.slider.left && result.mic.slider.right < result.mic.output.left)
		assert(Math.abs(result.mic.label.centerY - result.mic.slider.centerY) <= 1)
		assert(Math.abs(result.mic.output.centerY - result.mic.slider.centerY) <= 1)
		assert.equal(result.resetButtons, 0)
		assert.equal(result.participant, 145)
		assert.equal(result.screen, 55)
		assert(result.screenLabel.includes('Громкость демонстрации'))
		console.log('PASS: real Vue call layout, chat autoscroll, navigation spacing, aligned microphone range, separate voice/screen controls')
	} catch (error) { console.error(error); process.exitCode = 1 }
	finally { win?.destroy(); app.exit(process.exitCode || 0) }
})
