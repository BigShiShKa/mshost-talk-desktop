/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const esbuild = require('esbuild')
const root = path.resolve(__dirname, '..')
const resultFile = process.env.MSHOST_SENDER_RESULT ?? path.join(root, '.superpowers/fps-sender/runtime.json')
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-screen-sender-')))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.on('window-all-closed', () => {})

app.whenReady().then(async () => {
	let win
	try {
		const bundle = (await esbuild.build({
			entryPoints: [path.join(root, 'spreed/src/utils/webrtc/simplewebrtc/peer.js')],
			bundle: true, write: false, format: 'iife', globalName: 'ScreenPeer', platform: 'browser', logLevel: 'silent',
			plugins: [{ name: 'browser-util', setup(build) {
				build.onResolve({ filter: /^util$/ }, () => ({ path: 'util', namespace: 'browser-util' }))
				build.onLoad({ filter: /.*/, namespace: 'browser-util' }, () => ({ contents: 'export default { inherits(Child, Parent) { Object.setPrototypeOf(Child.prototype, Parent.prototype) } }' }))
				// This Chromium-only fixture needs no dialog/UI imports from browserCheck.
				build.onResolve({ filter: /browserCheck\.ts$/ }, () => ({ path: 'flags', namespace: 'browser-flags' }))
				build.onLoad({ filter: /.*/, namespace: 'browser-flags' }, () => ({ contents: 'export const isSafari = false' }))
			} }],
		})).outputFiles[0].text
		const results = []
		for (const enabled of [false, true]) {
			win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } })
			await win.loadURL('data:text/html,<!doctype html><canvas id="c" width="1920" height="1080"></canvas><video id="v" autoplay muted></video>')
			await win.webContents.executeJavaScript(bundle)
			const result = await win.webContents.executeJavaScript(`(async () => {
				const enabled = ${JSON.stringify(enabled)};
				const canvas=document.getElementById('c'), ctx=canvas.getContext('2d');
				const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
				let frame=0;
				const timer=setInterval(()=>{
					ctx.fillStyle='#e9eef4';ctx.fillRect(0,0,1920,1080);
					ctx.font='24px monospace';ctx.fillStyle='#18335a';
					for(let y=30;y<1080;y+=40)for(let x=0;x<1920;x+=340)ctx.fillText('Synthetic screen '+y,x,y);
					for(let i=0;i<12;i++){ctx.fillStyle='hsl('+((frame*3+i*31)%360)+',80%,45%)';ctx.fillRect((frame*13+i*173)%1920,(i*127)%1080,260,200);}
					frame++;
				},1000/60);
				const stream=canvas.captureStream(60), track=stream.getVideoTracks()[0];
				await track.applyConstraints({frameRate:{ideal:60,max:60}});track.contentHint='detail';
				const a=new RTCPeerConnection(), b=new RTCPeerConnection();
				a.onicecandidate=e=>e.candidate&&b.addIceCandidate(e.candidate).catch(()=>{});
				b.onicecandidate=e=>e.candidate&&a.addIceCandidate(e.candidate).catch(()=>{});
				b.ontrack=e=>{document.getElementById('v').srcObject=e.streams[0]};
				const sender=a.addTrack(track,stream);
				a.getTransceivers()[0].setCodecPreferences(RTCRtpSender.getCapabilities('video').codecs.filter(c=>c.mimeType==='video/VP8'));
				const peer=Object.create(ScreenPeer.default.prototype);
				Object.assign(peer,{type:'screen',sharemyscreen:true,pc:a,parent:{config:{}},enableSimulcast:false,sendVideoIfAvailable:false});
				if(!enabled)peer._configureScreenSenders=async()=>{};
				let negotiation;
				peer.send=(type,offer)=>{if(type==='offer')negotiation=(async()=>{await b.setRemoteDescription(offer);await b.setLocalDescription(await b.createAnswer());peer.handleAnswer(b.localDescription)})()};
				async function negotiate(){peer.offer();for(let n=0;n<100&&!negotiation;n++)await wait(20);await negotiation;for(let n=0;n<100;n++){if(a.connectionState==='connected'&&(!enabled||sender.getParameters().encodings[0]?.maxBitrate===20000000))return;await wait(50)}throw Error('negotiation timeout')}
				try {
					await negotiate();await wait(10000);
					const samples=[];
					for(let n=0;n<5;n++){
						const all=[...await a.getStats()].map(([,s])=>s), inbound=[...await b.getStats()].map(([,s])=>s).find(s=>s.type==='inbound-rtp'&&s.kind==='video');
						const out=all.find(s=>s.type==='outbound-rtp'&&s.kind==='video'),source=all.find(s=>s.type==='media-source'&&s.kind==='video');
						samples.push({sourceFPS:source?.framesPerSecond,encodedFPS:out?.framesPerSecond,receivedFPS:inbound?.framesPerSecond,width:out?.frameWidth,height:out?.frameHeight,targetBitrate:out?.targetBitrate,bytesSent:out?.bytesSent,timestamp:out?.timestamp,reason:out?.qualityLimitationReason});await wait(1000);
					}
					const parameters=sender.getParameters();
					let replacement;
					if(enabled){await track.applyConstraints({frameRate:{ideal:30,max:30}});negotiation=null;await negotiate();for(let n=0;n<40&&sender.getParameters().encodings[0].maxFramerate!==30;n++)await wait(25);replacement=sender.getParameters().encodings;}
					return {enabled,encodings:parameters.encodings,hint:track.contentHint,samples,replacement};
				}finally{clearInterval(timer);a.close();b.close();stream.getTracks().forEach(t=>t.stop());}
			})()`)
			assert.equal(result.hint, 'detail')
			assert(result.samples.some(s => s.width === 1920 && s.height === 1080), 'screen resolution must reach 1080p')
			if (enabled) {
				assert.equal(result.encodings[0].maxBitrate, 20000000)
				assert.equal(result.encodings[0].maxFramerate, 60)
				assert.equal(result.replacement[0].maxFramerate, 30)
				assert.equal(result.replacement[0].maxBitrate, 20000000)
			}
			results.push(result)
			win.destroy(); win = null
		}
		fs.writeFileSync(resultFile, JSON.stringify({ passed: true, scope: 'Synthetic 1080p canvas, real Chromium peers and patched Peer offer/answer; no account, server or user screen', results }, null, 2))
		console.log('PASS: native screen sender ceiling, profile FPS and renegotiation', resultFile)
	} catch (error) {
		fs.writeFileSync(resultFile, JSON.stringify({ passed: false, error: error.stack }, null, 2))
		console.error(error); process.exitCode = 1
	} finally { win?.destroy(); app.exit(process.exitCode || 0) }
})
