/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
// Actual card controls, toolbar and context menu; hidden window, synthetic call only.
const { app, BrowserWindow } = require('electron')
const { parse, compileScript, compileTemplate, compileStyle } = require('@vue/compiler-sfc')
const esbuild = require('esbuild'), fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const root = path.resolve(__dirname, '..')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-viewing-')))
app.whenReady().then(async () => {
	let win, failed = false
	try {
		const read = file => fs.readFileSync(path.join(root, file), 'utf8')
		const call = parse(read('spreed/src/components/CallView/CallView.vue')).descriptor
		const tile = parse(read('spreed/src/components/CallView/shared/VideoVue.vue')).descriptor
		const joinButton = tile.template.content.match(/<div v-if="model.attributes.screen[\s\S]*?<\/div>/)[0]
		const screen = tile.template.content.match(/<ScreenShare\s[\s\S]*?\/>/)[0]
		const getter = name => tile.script.content.match(new RegExp(name + '\\(\\) \\{([\\s\\S]*?)\\n\\t\\t\\},'))[1]
		const script = esbuild.transformSync(call.script.content, { format: 'cjs' }).code
		const fixture = `const storage=new Map();export default {getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};export const getCurrentUser=()=>({uid:'synthetic'});export const emit=(name,id)=>window.check.vm._switchScreenToId(id);`
		const card = `<script setup>
import {computed,ref,onMounted,onUnmounted} from 'vue';import {getScreenJoinState,clearScreenJoinError,SCREEN_VIEWING_EVENT} from './spreed/src/utils/media/ScreenShareViewing.js';import {emit} from 'fixture';import {openParticipantVolume} from './spreed/src/utils/media/openParticipantVolume.js';
const props=defineProps(['model','sharedData','token','stripe']);const isBig=false,isPresenterOverlay=false;const screenJoinState=ref('idle');function refresh(){screenJoinState.value=getScreenJoinState(props.token,props.model.attributes.peerId)};onMounted(()=>{window.addEventListener(SCREEN_VIEWING_EVENT,refresh);refresh()});onUnmounted(()=>window.removeEventListener(SCREEN_VIEWING_EVENT,refresh));function clearScreenJoinFailure(){clearScreenJoinError(props.token,props.model.attributes.peerId)}
const hasSharedScreen=computed(()=>function(){${getter('hasSharedScreen')}}.call({model:props.model,sharedData:props.sharedData}));
const showSharedScreen=computed(()=>function(){${getter('showSharedScreen')}}.call({model:props.model,sharedData:props.sharedData,isBig:false,isStripe:props.stripe,isPresenterOverlay:false,isSharedScreenPromoted:props.sharedData.screenVisible,isSelected:false,isPromoted:false,hasSharedScreen:hasSharedScreen.value}));
function watchScreen(){emit('switch-screen-to-id',props.model.attributes.peerId)}
</script><template><article class="video-container" :class="{'mshost-screen-card':model.attributes.screen && !sharedData.screenVisible}" :data-peer="model.attributes.peerId" @contextmenu="openParticipantVolume($event,model.attributes,token)"><div class="avatar-container">Avatar</div><div class="videoWrapper">Camera</div>${screen}${joinButton}</article></template><style>${tile.styles[0].content.slice(tile.styles[0].content.indexOf('.video-container.mshost-screen-card'))}</style>`
		let css = ''
		function compileVue(source, filename) {
			const descriptor = parse(source).descriptor
			for (const style of descriptor.styles) { const result = compileStyle({ source: style.content, filename, id: 'viewing', scoped: false }); if (result.errors.length) throw result.errors[0]; css += result.code }
			const compiled = compileScript(descriptor, { id: 'viewing', inlineTemplate: true })
			if (descriptor.scriptSetup) return compiled.content
			const template = compileTemplate({ source: descriptor.template.content, filename, id: 'viewing' })
			if (template.errors.length) throw template.errors[0]
			return compiled.content.replace('export default', 'const component =') + '\n' + template.code.replace('export function render', 'function render') + '\ncomponent.render=render;export default component;'
		}
		const plugin = { name: 'viewing-fixture', setup(build) {
			build.onResolve({ filter: /^vue$/ }, () => ({ path: require.resolve('vue/dist/vue.esm-bundler.js') }))
			build.onResolve({ filter: /^card$|^fixture$|^@nextcloud\/auth$|BrowserStorage.js$/ }, args => ({ path: args.path === 'card' ? 'card' : 'fixture', namespace: 'fixture' }))
			build.onResolve({ filter: /^@nextcloud\/vue\/components\/NcButton$/ }, () => ({ path: 'button', namespace: 'fixture' }))
			build.onLoad({ filter: /.*/, namespace: 'fixture' }, args => {
				if (args.path === 'card') return { contents: compileVue(card, 'card'), resolveDir: root }
				if (args.path === 'button') return { contents: `import {h} from 'vue';export default {inheritAttrs:false,props:['variant'],setup:(props,{attrs,slots})=>()=>h('button',{...attrs,'data-variant':props.variant},[slots.icon?.(),slots.default?.()])}` }
				return { contents: fixture, resolveDir: root }
			})
			build.onLoad({ filter: /\.vue$/ }, args => ({ contents: compileVue(fs.readFileSync(args.path, 'utf8'), args.path), resolveDir: path.dirname(args.path) }))
		} }
		const bundle = (await esbuild.build({ stdin: { resolveDir: root, contents: `
import * as Vue from 'vue';import Card from 'card';import {openParticipantVolume} from './spreed/src/utils/media/openParticipantVolume.js';import {mediaPreferences} from './spreed/src/utils/media/mshostMediaSettings.js';import Exit from './spreed/src/components/CallView/shared/ScreenViewingExitButton.vue';import * as policy from './spreed/src/utils/media/ScreenShareViewing.js';import {applyScreenReceiverState} from './spreed/src/utils/media/ScreenReceiverPolicy.js';
const local={attributes:{peerId:'local'}},mod={exports:{}},frames=[],errors=[];
new Function('require','module','exports',${JSON.stringify(script)})(name=>name.endsWith('ScreenShareViewing.js')?policy:name.endsWith('awaitScreenFrame.js')?{awaitScreenFrame:(stream,{signal})=>new Promise((resolve,reject)=>frames.push({resolve,reject,signal}))}:name==='@nextcloud/dialogs'?{showError:message=>errors.push(message)}:name==='@nextcloud/initial-state'?{loadState:()=>({})}:name.endsWith('webrtc/index.js')?{localCallParticipantModel:local}:{},mod,mod.exports);
const original=mod.exports.default,methods={};for(const key of ['_applyScreenViewing','_setScreenAvailable','_setScreenVisible','_switchScreenToId','_cancelScreenJoin','exitScreenViewing','_handleScreenExit'])methods[key]=original.methods[key];methods._setPromotedParticipant=()=>{};
const messages=[],models=['A','B','C'].map(peerId=>{const peer={type:'screen',receiverOnly:true,pc:{getReceivers:()=>[]},send:(type,payload)=>messages.push({peerId,type,payload})};return {attributes:{peerId,actorType:'users',actorId:peerId,screen:null},setScreenReceiving(enabled){applyScreenReceiverState(peer,enabled)}}});
const vm=Vue.createApp({data:()=>({token:'synthetic',screens:[],watchedScreenId:null,localCallParticipantModel:local,localSharedData:{},sharedDatas:{A:{},B:{},C:{}},callParticipantModels:models,isSidebar:false,stripe:false,callViewStore:{setSelectedVideoPeerId(){},startPresentation(){},stopPresentation(){},presentationStarted:false}}),methods,render(){return Vue.h('main',[Vue.h(Exit,{token:this.token}),...this.callParticipantModels.map(model=>Vue.h(Card,{model,sharedData:this.sharedDatas[model.attributes.peerId],token:this.token,stripe:this.stripe}))])}}).component('ScreenShare',{render:()=>Vue.h('div',{class:'screen-preview'},'Synthetic screen')}).mount('#root');
window.addEventListener(policy.SCREEN_EXIT_EVENT,vm._handleScreenExit);window.check={vm,nextTick:Vue.nextTick,policy,messages,frames,errors,openParticipantVolume,mediaPreferences};` }, bundle: true, write: false, format: 'iife', platform: 'browser', plugins: [plugin], define: { 'process.env.NODE_ENV': '"production"', __VUE_OPTIONS_API__: 'true', __VUE_PROD_DEVTOOLS__: 'false', __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false' }, logLevel: 'silent' })).outputFiles[0].text
		win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } })
		await win.loadURL('data:text/html,' + encodeURIComponent(`<style>:root{--color-error:#e9322d}article{height:180px;width:280px;position:relative}main{display:flex;flex-wrap:wrap;gap:8px}button{margin:0 !important}</style><style>${css}</style><div id="root"></div>`))
		await win.webContents.executeJavaScript(bundle)
		const result = await win.webContents.executeJavaScript(`(async()=>{
const {vm,nextTick,policy,messages,frames,errors,openParticipantVolume,mediaPreferences}=check,require=(condition,message)=>{if(!condition)throw Error(message)};
const card=id=>document.querySelector('[data-peer="'+id+'"]'),join=id=>card(id).querySelector('button');
function available(id,on=true){vm.callParticipantModels.find(m=>m.attributes.peerId===id).attributes.screen=on?{}:null;vm._setScreenAvailable(id,on)}
available('A');available('B');await nextTick();require(vm.watchedScreenId==='A','B stole A');require(join('B')?.textContent==='Смотреть трансляцию','B has no join button before explicit exit');
const exit=document.querySelector('#screen-viewing-exit-button');require(exit?.dataset.variant==='error'&&exit.querySelector('svg'),'missing red MonitorOff button');exit.click();await nextTick();
require(vm.watchedScreenId===null&&!document.querySelector('.screen-preview'),'grid redisplays share after exit');require(join('A')&&join('B'),'cards lost join buttons');
vm.stripe=true;await nextTick();require(!document.querySelector('.screen-preview'),'stripe redisplays share after exit');
const stopped=messages.filter(m=>m.peerId==='A').at(-1);require(stopped.payload.video===false&&stopped.payload.audio===false,'exit did not pause HPB media');
available('B');await nextTick();require(vm.watchedScreenId===null,'old share reopened');const rect=el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height].join(',')};
const normal=join('B'),before=rect(normal),box=card('B').getBoundingClientRect(),buttonBox=normal.getBoundingClientRect();require(Math.abs(buttonBox.x+buttonBox.width/2-box.x-box.width/2)<1&&Math.abs(buttonBox.y+buttonBox.height/2-box.y-box.height/2)<1,'join button is not centered in participant card');require(getComputedStyle(normal).backgroundColor==='rgb(68, 68, 68)'&&getComputedStyle(normal).color==='rgb(255, 255, 255)','wrong button palette');require(getComputedStyle(card('B')).backgroundColor==='rgb(40, 40, 40)'&&getComputedStyle(card('B').querySelector('.avatar-container')).display==='none','avatar/background not replaced');
normal.click();await nextTick();require(vm.watchedScreenId===null&&join('B').disabled&&join('B').getAttribute('aria-busy')==='true','missing persistent pending state');require(rect(join('B'))===before&&getComputedStyle(join('B')).color==='rgb(170, 170, 170)','pending button moved or turned white');
frames[0].reject(Error('synthetic timeout'));await nextTick();await nextTick();require(vm.watchedScreenId===null&&!join('B').disabled&&getComputedStyle(join('B')).color==='rgb(255, 255, 255)'&&errors.length===1,'error did not restore white retry button');
join('B').click();await nextTick();frames[1].resolve();await nextTick();await nextTick();require(vm.watchedScreenId==='B','card join failed');
const resumed=messages.filter(m=>m.peerId==='B').at(-1);require(resumed.payload.video&&resumed.payload.audio,'card did not resume HPB media');
card('B').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:20,clientY:30}));await nextTick();
const menu=document.querySelector('.mshost-participant-volume'),action=menu?.querySelector('.mshost-exit-screen');require(menu?.textContent.includes('Громкость голоса')&&action?.textContent==='Выйти с трансляции','missing context-menu action alongside volume');
require(getComputedStyle(action).color==='rgb(255, 87, 87)','context exit text is not red');action.click();await nextTick();
require(vm.watchedScreenId===null&&!document.querySelector('.screen-preview')&&!document.querySelector('.mshost-participant-volume'),'context exit did not close viewing/menu');
const actor=vm.callParticipantModels.find(m=>m.attributes.peerId==='A').attributes,event=()=>new MouseEvent('contextmenu',{cancelable:true,clientX:20,clientY:30});
openParticipantVolume(event(),actor,'synthetic','screen');await nextTick();require(!document.querySelector('.mshost-exit-screen'),'exit appears on unselected publisher');
const selected=vm.callParticipantModels.find(m=>m.attributes.peerId==='B').attributes;
join('B').click();await nextTick();frames[2].resolve();await nextTick();await nextTick();
openParticipantVolume(event(),selected,'other-chat','screen');await nextTick();require(!document.querySelector('.mshost-exit-screen'),'exit appears in other chat');
const row={actorType:selected.actorType,actorId:selected.actorId};openParticipantVolume(event(),row,'synthetic','screen');await nextTick();
let inputs=[...document.querySelectorAll('.mshost-participant-volume input')];require(inputs.length===2&&document.querySelector('.mshost-exit-screen'),'owner screen menu lacks voice/exit');
for(const [label,value] of [['Громкость демонстрации',35],['Громкость голоса',145]]){const slider=inputs.find(i=>i.getAttribute('aria-label')===label);require(slider,'missing '+label);slider.value=value;slider.dispatchEvent(new Event('input',{bubbles:true}));}await nextTick();
require(mediaPreferences().getScreenVolume({...row,token:'synthetic'})===35&&mediaPreferences().getParticipantVolume({...row,token:'synthetic'})===145,'volume sliders are coupled');
document.querySelector('.mshost-exit-screen').click();await nextTick();require(vm.watchedScreenId===null,'participant row cannot exit selected stream');
available('C');await nextTick();require(vm.watchedScreenId==='C','new share did not open');available('C',false);await nextTick();require(vm.watchedScreenId==='A','fallback failed');
return {status:'passed',gridAndStripeHide:true,cardJoin:true,toolbarMonitorOff:true,contextMenuRedExit:true,hpbPauseResume:true,persistentPending:true,whiteRetryAfterFailure:true,stationaryGrayButton:true,centeredInCard:true,darkCardNoAvatar:true,ownerAndCallScopedExit:true,independentVoiceAndScreenSliders:true,selected:vm.watchedScreenId};
})()`)
		const bounds = await win.webContents.executeJavaScript(`(async()=>{check.vm.exitScreenViewing();await check.nextTick();const r=document.querySelector('[data-peer="B"] button').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),width:r.width,height:r.height}})()`)
		win.webContents.sendInputEvent({ type: 'mouseMove', x: bounds.x, y: bounds.y })
		await new Promise(resolve => setTimeout(resolve, 50))
		const hover = await win.webContents.executeJavaScript(`(()=>{const el=document.querySelector('[data-peer="B"] button'),s=getComputedStyle(el),r=el.getBoundingClientRect();return {color:s.color,border:s.borderTopColor,width:r.width,height:r.height}})()`)
		if (hover.color !== 'rgb(170, 170, 170)' || hover.border !== hover.color || hover.width !== bounds.width || hover.height !== bounds.height) throw new Error('Hover palette or geometry changed unexpectedly: ' + JSON.stringify(hover))
		await win.webContents.executeJavaScript(`check.policy.setScreenJoinState('synthetic','B','pending')`)
		win.webContents.sendInputEvent({ type: 'mouseMove', x: 0, y: 0 })
		await new Promise(resolve => setTimeout(resolve, 50))
		const pending = await win.webContents.executeJavaScript(`getComputedStyle(document.querySelector('[data-peer="B"] button')).color`)
		if (pending !== hover.color) throw new Error('Pending loses its selected state when pointer leaves')
		result.realHoverAndPersistentSelection = true
		if (process.env.MSHOST_PREVIEW_IMAGE) {
			const url = 'data:image/jpeg;base64,' + fs.readFileSync(process.env.MSHOST_PREVIEW_IMAGE).toString('base64')
			const visual = await win.webContents.executeJavaScript(`(async()=>{for(const model of check.vm.callParticipantModels)model.attributes.screenPreview={image:${JSON.stringify(url)}};await check.nextTick();const img=document.querySelector('[data-peer="B"] .mshost-screen-preview');await img.decode();const style=getComputedStyle(img),button=document.querySelector('[data-peer="B"] button').getBoundingClientRect(),box=document.querySelector('[data-peer="B"]').getBoundingClientRect();document.querySelector('[data-peer="C"]').style.display='none';return {filter:style.filter,opacity:style.opacity,centered:Math.abs(button.x+button.width/2-box.x-box.width/2)<1&&Math.abs(button.y+button.height/2-box.y-box.height/2)<1,loaded:img.naturalWidth>0}})()`)
			if (visual.filter !== 'grayscale(1)' || visual.opacity !== '0.3' || !visual.centered || !visual.loaded) throw new Error('Muted preview/centering failed: '+JSON.stringify(visual))
			result.mutedImageBackground = true
		}
		if (process.env.MSHOST_VIEWING_PREVIEW) {
			await win.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
			fs.writeFileSync(process.env.MSHOST_VIEWING_PREVIEW, (await win.webContents.capturePage()).toPNG())
		}
		if (process.env.MSHOST_VIEWING_RESULT) fs.writeFileSync(process.env.MSHOST_VIEWING_RESULT, JSON.stringify(result, null, 2))
		console.log(JSON.stringify(result))
	} catch (error) { failed = true; console.error(error); if (process.env.MSHOST_VIEWING_RESULT) fs.writeFileSync(process.env.MSHOST_VIEWING_RESULT, JSON.stringify({ status: 'failed', error: error.stack })) }
	finally { win?.destroy(); app.exit(failed ? 1 : 0) }
})
