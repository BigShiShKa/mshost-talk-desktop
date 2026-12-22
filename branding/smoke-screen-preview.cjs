/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
// Actual canvas/MediaStream/JPEG capture and two clients; synthetic signaling, no account/devices.
const { app, BrowserWindow, protocol } = require('electron')
const esbuild = require('esbuild'), fs = require('node:fs'), path = require('node:path'), os = require('node:os')
const root = path.resolve(__dirname, '..')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-preview-')))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
protocol.registerSchemesAsPrivileged([{ scheme: 'mshost-preview', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
app.whenReady().then(async () => {
	let win, failed = false
	try {
		protocol.handle('mshost-preview', () => new Response('<!doctype html><title>Preview fixture</title>', { headers: { 'Content-Type': 'text/html' } }))
		win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } })
		await win.loadURL('mshost-preview://test/index.html')
		const bundle = esbuild.buildSync({ stdin: { resolveDir: root, contents: `export * from './branding/talk-patches/files/src/utils/media/ScreenPreviewService.js';export * from './branding/talk-patches/files/src/utils/media/captureScreenPreview.js';` }, bundle: true, write: false, format: 'iife', globalName: 'previewApi' }).outputFiles[0].text
		await win.webContents.executeJavaScript(bundle)
		const result = await win.webContents.executeJavaScript(`(async()=>{
const require=(c,m)=>{if(!c)throw Error(m)},sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<200;i++){if(fn())return;await sleep(20)}throw Error('preview timed out')}
class Events{constructor(){this.handlers=new Map()}on(name,fn){const a=this.handlers.get(name)||[];a.push(fn);this.handlers.set(name,a)}off(name,fn){this.handlers.set(name,(this.handlers.get(name)||[]).filter(f=>f!==fn))}emit(name,...args){for(const fn of [...this.handlers.get(name)||[]])fn(...args)}}
const clients=new Map(),wire=[],intervals=new Map();let next=1,captures=0,color='#d12b2b';
const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;const painter=canvas.getContext('2d');
const paint=setInterval(()=>{painter.fillStyle=color;painter.fillRect(0,0,1280,720);painter.fillStyle='#fff';painter.font='50px sans-serif';painter.fillText('Selected window preview',100,260)},40);
const stream=canvas.captureStream(25);
function model(peerId){return Object.assign(new Events(),{attributes:{peerId,screenPreview:null},get(key){return this.attributes[key]},set(key,value){this.attributes[key]=value},setScreenReceiving(){throw Error('preview must not activate media')}})}
function client(id,ids,localStream){const signaling=new Events(),models=ids.map(model),participants=Object.assign(new Events(),{callParticipantModels:models,get:peerId=>models.find(m=>m.get('peerId')===peerId)});
const deliver=(to,type,payload)=>{wire.push({from:id,to,type,size:JSON.stringify(payload).length});clients.get(to)?.signaling.emit('message',{from:id,type,payload})};
signaling.on('message',m=>{if(m.to)deliver(m.to,m.type,m.payload)});
const webrtc=Object.assign(new Events(),{getLocalScreen:()=>localStream,sendToAll:(type,payload)=>models.forEach(m=>deliver(m.get('peerId'),type,payload))});
const value={id,signaling,participants,webrtc};clients.set(id,value);
value.service=new previewApi.ScreenPreviewService({webrtc,signaling,participants,isInCall:()=>true,capture:async(...args)=>{captures++;return previewApi.captureScreenPreview(...args)},clock:{now:()=>Date.now(),setInterval:(fn,ms)=>{require(ms===60000,'wrong interval');const id=next++;intervals.set(id,fn);return id},clearInterval:id=>intervals.delete(id),setTimeout:(...a)=>setTimeout(...a),clearTimeout:id=>clearTimeout(id)}});return value}
let publisher,viewer,late;
try{
 viewer=client('viewer',['publisher'],null);publisher=client('publisher',['viewer'],stream);
 await until(()=>viewer.participants.get('publisher').get('screenPreview'));
 const first=viewer.participants.get('publisher').get('screenPreview');require(first.width===640&&first.height===360&&previewApi.validPreviewImage(first),'invalid capture');
 const decoded=new Image();decoded.src=first.image;await decoded.decode();require(decoded.naturalWidth===640,'JPEG did not decode');
 color='#2563aa';await sleep(100);for(const fn of intervals.values())fn();
 await until(()=>viewer.participants.get('publisher').get('screenPreview')?.revision===2);
 const second=viewer.participants.get('publisher').get('screenPreview');require(second.image!==first.image,'minute did not update image');
 const lateModel=model('late');publisher.participants.callParticipantModels.push(lateModel);publisher.participants.emit('add',publisher.participants,lateModel);
 late=client('late',['publisher'],null);await until(()=>late.participants.get('publisher').get('screenPreview'));
 require(late.participants.get('publisher').get('screenPreview').image===second.image&&captures===2,'late join did not use cached snapshot');
 publisher.webrtc.emit('localScreenStopped');require(viewer.participants.get('publisher').get('screenPreview')===null&&late.participants.get('publisher').get('screenPreview')===null,'stop did not clear previews');
 require(stream.getTracks().every(t=>t.readyState==='live'),'preview stopped selected source');
 return {status:'passed',width:first.width,height:first.height,urlBytes:first.image.length,captures,minuteUpdate:true,lateJoinCached:true,clearedOnStop:true,noViewerSubscription:true,largestMessage:Math.max(...wire.map(m=>m.size)),sampleImage:first.image};
}finally{publisher?.service.destroy();viewer?.service.destroy();late?.service.destroy();clearInterval(paint);stream.getTracks().forEach(t=>t.stop())}
})()`)
		if (process.env.MSHOST_PREVIEW_IMAGE) fs.writeFileSync(process.env.MSHOST_PREVIEW_IMAGE, Buffer.from(result.sampleImage.slice(23), 'base64'))
		delete result.sampleImage
		if (process.env.MSHOST_PREVIEW_RESULT) fs.writeFileSync(process.env.MSHOST_PREVIEW_RESULT, JSON.stringify(result, null, 2))
		console.log(JSON.stringify(result))
	} catch (error) { failed = true; console.error(error); if (process.env.MSHOST_PREVIEW_RESULT) fs.writeFileSync(process.env.MSHOST_PREVIEW_RESULT, JSON.stringify({ status: 'failed', error: error.stack })) }
	finally { win?.destroy(); app.exit(failed ? 1 : 0) }
})
