/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
// Two loopback connections, synthetic canvas/audio; no real account, mic or speakers.
const { app, BrowserWindow, protocol } = require('electron')
const esbuild = require('esbuild')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const root = path.resolve(__dirname, '..')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-screen-rtp-')))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
protocol.registerSchemesAsPrivileged([{ scheme: 'mshost-rtp', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
app.whenReady().then(async () => {
	let win, failed = false
	try {
		protocol.handle('mshost-rtp', () => new Response('<!doctype html><title>Synthetic RTP check</title>', { headers: { 'Content-Type': 'text/html' } }))
		win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } })
		await win.loadURL('mshost-rtp://test/index.html')
		const bundle = esbuild.buildSync({ stdin: { resolveDir: root, contents: `export {applyScreenReceiverState} from './branding/talk-patches/files/src/utils/media/ScreenReceiverPolicy.js'; export {awaitScreenFrame} from './branding/talk-patches/files/src/utils/media/awaitScreenFrame.js';` }, bundle: true, write: false, format: 'iife', globalName: 'screenPolicy' }).outputFiles[0].text
		await win.webContents.executeJavaScript(bundle)
		const result = await win.webContents.executeJavaScript(`(async()=>{
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const require=(condition,message)=>{if(!condition)throw Error(message)};
const context=new AudioContext({sampleRate:48000});await context.resume();
const destination=context.createMediaStreamDestination(),tone=context.createOscillator();tone.connect(destination);tone.start();
const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;const painter=canvas.getContext('2d');
let frame=0;const paint=setInterval(()=>{painter.fillStyle=frame++%2?'red':'blue';painter.fillRect(0,0,320,180)},40);
const screen=canvas.captureStream(25);screen.addTrack(destination.stream.getAudioTracks()[0].clone());
const pcs=[],errors=[];
async function pair(stream){
 const publisher=new RTCPeerConnection(),viewer=new RTCPeerConnection();pcs.push(publisher,viewer);
 publisher.onicecandidate=event=>{if(event.candidate)viewer.addIceCandidate(event.candidate).catch(e=>errors.push(e.message))};
 viewer.onicecandidate=event=>{if(event.candidate)publisher.addIceCandidate(event.candidate).catch(e=>errors.push(e.message))};
 stream.getTracks().forEach(track=>publisher.addTrack(track,stream));
 await publisher.setLocalDescription(await publisher.createOffer());await viewer.setRemoteDescription(publisher.localDescription);
 await viewer.setLocalDescription(await viewer.createAnswer());await publisher.setRemoteDescription(viewer.localDescription);
 return {publisher,viewer};
}
async function received(pc){const values=[...(await pc.getStats()).values()].filter(s=>s.type==='inbound-rtp');return values.reduce((sum,s)=>sum+(s.bytesReceived||0),0)}
try{
 const demonstration=await pair(screen),voice=await pair(destination.stream);
 const peer={type:'screen',sharemyscreen:false,receiverOnly:false,pc:demonstration.viewer,send(type,payload){
  require(type==='offer','unexpected control');
  (async()=>{await demonstration.publisher.setRemoteDescription(payload);await demonstration.publisher.setLocalDescription(await demonstration.publisher.createAnswer());await demonstration.viewer.setRemoteDescription(demonstration.publisher.localDescription)})().catch(e=>errors.push(e.stack));
 }};
 await sleep(1000);const initial=await received(demonstration.viewer);require(initial>0,'no initial screen RTP');
 screenPolicy.applyScreenReceiverState(peer,false);await sleep(800);
 const paused=await received(demonstration.viewer),voiceBefore=await received(voice.viewer);await sleep(650);
 const afterPause=await received(demonstration.viewer),voiceAfter=await received(voice.viewer);
 require(afterPause===paused,'screen RTP continues after exit: '+paused+' -> '+afterPause);
 require(voiceAfter>voiceBefore,'voice RTP was interrupted');require(screen.getTracks().every(t=>t.readyState==='live'),'publisher stopped');
 screenPolicy.applyScreenReceiverState(peer,true);await screenPolicy.awaitScreenFrame(new MediaStream(demonstration.viewer.getReceivers().map(r=>r.track)));await sleep(800);const resumed=await received(demonstration.viewer);
 require(resumed>afterPause,'screen RTP did not resume');require(errors.length===0,errors.join(';'));
 return {status:'passed',initial,paused,afterPause,resumed,voiceBytesDuringPause:voiceAfter-voiceBefore,firstFrameProbe:true,scope:'real loopback RTP, synthetic media only'};
}finally{pcs.forEach(pc=>pc.close());clearInterval(paint);screen.getTracks().forEach(t=>t.stop());destination.stream.getTracks().forEach(t=>t.stop());tone.stop();await context.close()}
})()`)
		if (process.env.MSHOST_RECEIVING_RESULT) fs.writeFileSync(process.env.MSHOST_RECEIVING_RESULT, JSON.stringify(result, null, 2))
		console.log(JSON.stringify(result))
	} catch (error) { failed = true; console.error(error); if (process.env.MSHOST_RECEIVING_RESULT) fs.writeFileSync(process.env.MSHOST_RECEIVING_RESULT, JSON.stringify({ status: 'failed', error: error.stack })) }
	finally { win?.destroy(); app.exit(failed ? 1 : 0) }
})
