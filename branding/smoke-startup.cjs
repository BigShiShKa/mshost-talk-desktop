/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
// Boot the complete packaged authenticated renderer against synthetic local APIs.
const { app, BrowserWindow, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const root = path.resolve(__dirname, '..')
const scratch = path.join(root, '.superpowers/startup-regression')
const resultFile = process.env.MSHOST_STARTUP_RESULT || path.join(scratch, 'result.json')
const asar = process.env.MSHOST_STARTUP_ASAR || path.join(root, 'out/MSHost Talk-win32-x64/resources/app.asar')
fs.mkdirSync(scratch, { recursive: true })
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mshost-startup-check-'))
app.setPath('userData', profile)
app.whenReady().then(async () => {
	let win
	let stage = 'setup', assets = 0
	const errors = [], requests = []
	const timeout = setTimeout(() => { console.error(JSON.stringify({ timeout: true, stage, assets, errors, requests })); app.exit(1) }, 25000)
	try {
		const capabilities = { core: { 'mod-rewrite-working': true }, theming: { name: 'Fixture', color: '#00679e' }, spreed: { features: ['chat-v2', 'conversation-creation-all', 'read-only-rooms', 'listable-rooms', 'dashboard-event-rooms'], version: '25.0.2', config: { call: { enabled: true }, conversations: { 'can-create': true }, chat: { 'read-privacy': 0, 'typing-privacy': 0 } } } }
		const user = { id: 'fixture-user', displayname: 'Fixture User', groups: [], language: 'en', locale: 'en_US', quota: { free: 1000000000 } }
		const data = { serverUrl: 'https://fixture.invalid', userMetadata: user, capabilities, version: { nextcloud: { major: 32, minor: 0, micro: 2, string: '32.0.2' }, talk: '25.0.2', desktop: JSON.parse(fs.readFileSync(path.join(asar, 'package.json'), 'utf8')).version }, credentials: { user: 'fixture-user', server: 'https://fixture.invalid' }, talkHash: null, talkHashDirty: false }
		const preload = path.join(profile, 'preload.cjs')
		fs.writeFileSync(preload, `window.__startupErrors=[];window.addEventListener('error',e=>window.__startupErrors.push(e.error?.stack||e.message));window.addEventListener('unhandledrejection',e=>window.__startupErrors.push(e.reason?.stack||String(e.reason)));const data=${JSON.stringify(data)}; window.TALK_DESKTOP=new Proxy({packageInfo:{license:'AGPL-3.0-or-later',repository:'https://example.invalid'},getAppData:async()=>data,getAppConfig:async()=>({theme:'dark',highContrast:'default',zoomFactor:1,accounts:[],playSound:false}),getSystemL10n:async()=>({language:'en',locale:'en_US'}),getSystemInfo:async()=>({isWindows:true,isMac:false,isLinux:false}),getPrefersContrastMore:()=>false,buildTitle:async title=>title||'MSHost Talk',audioCaptureSupport:async()=>({supported:false})},{get:(target,key)=>key in target?target[key]:String(key).startsWith('on')?()=>()=>{}:async()=>undefined});`)
		fs.appendFileSync(preload, `window.__authReads=[];const read=Element.prototype.getAttribute;Element.prototype.getAttribute=function(name){const value=read.call(this,name);if(name==='data-user')window.__authReads.push({value,stack:new Error().stack});return value};`)
		const partition = session.fromPartition('startup-fixture')
		partition.protocol.handle('https', async request => {
			const url = new URL(request.url)
			if (url.pathname.startsWith('/talk_desktop__')) {
				assets++
				const file = path.join(asar, '.webpack/renderer', url.pathname)
				const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.json': 'application/json' }[path.extname(file)] || 'application/octet-stream'
				return new Response(fs.readFileSync(file), { headers: { 'content-type': mime } })
			}
			requests.push({ method: request.method, path: url.pathname })
			let payload = []
			if (url.pathname.endsWith('/cloud/capabilities')) payload = { capabilities, version: data.version.nextcloud }
			else if (url.pathname.endsWith('/cloud/user')) payload = user
			else if (url.pathname.includes('/spreed/api/v4/room')) {
				const conversation = { id: 1, token: 'fixture1', type: 2, name: 'Synthetic discussion', displayName: 'Synthetic discussion', participantType: 1, actorType: 'users', actorId: user.id, permissions: 255, attendeePermissions: 255, unreadMessages: 0, hasCall: false, lastActivity: 1, lastMessage: {}, sessionId: 'fixture-session', objectType: '', objectId: '', attributes: 0 }
				payload = request.method === 'POST' ? { ...conversation, id: 2, token: 'created1', name: 'Created discussion', displayName: 'Created discussion' } : [conversation]
			}
			else if (url.pathname.includes('/spreed/api/v4/dashboard/events')) payload = [{ calendars: [], eventName: 'Synthetic calendar event', eventDescription: null, eventAttachments: {}, eventLink: 'https://fixture.invalid/event/1', start: Math.floor(Date.now() / 1000) + 3600, end: Math.floor(Date.now() / 1000) + 7200, roomToken: 'fixture1', roomType: 2, roomName: 'Synthetic discussion', roomDisplayName: 'Synthetic discussion', roomAvatarVersion: '0', roomActiveSince: null, invited: 1, accepted: 1, tentative: 0, declined: 0 }]
			else if (url.pathname.includes('/user_status/api/v1/status')) payload = { userId: user.id, status: 'online', message: '', icon: '', clearAt: null }
			else if (url.pathname.includes('/avatar/')) return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"/>', { headers: { 'content-type': 'image/svg+xml' } })
			return Response.json({ ocs: { meta: { status: 'ok', statuscode: 200, message: 'OK' }, data: payload } }, { headers: { 'X-Nextcloud-Talk-Hash': 'fixture', 'X-Nextcloud-Talk-Proxy-Hash': 'fixture' } })
		})
		win = new BrowserWindow({ show: false, webPreferences: { session: partition, preload, sandbox: false, contextIsolation: false, nodeIntegration: false } })
		win.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message) })
		stage = 'load'
		await win.loadURL('https://fixture.invalid/talk_desktop__window_talk/index.html#/apps/spreed')
		stage = 'loaded'
		await new Promise(resolve => setTimeout(resolve, 7000))
		const actions = await win.webContents.executeJavaScript(`(async()=>{
			const wait=ms=>new Promise(r=>setTimeout(r,ms));
			let captureModuleLoaded=false;try{await window.OCA.Talk.Desktop.captureDesktopMedia({sourceId:''})}catch(error){captureModuleLoaded=error.name==='NotAllowedError'}
			document.querySelector('button[aria-label="Join a conversation or start a new one"]')?.click(); await wait(200);
			[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Create a new conversation')?.click(); await wait(300);
			const createDialog=!!document.querySelector('.new-group-conversation');
			let created=false; if(window.OCA?.Talk?.instance?.actorStore?.userId){const conversation=await window.OCA.Talk.instance.$store.dispatch('createGroupConversation',{roomName:'Created discussion',participants:[],roomType:2});created=conversation?.token==='created1'}
			return {captureModuleLoaded,createDialog,created};
		})()`)
		errors.push(...await win.webContents.executeJavaScript('window.__startupErrors || []'))
		const state = await win.webContents.executeJavaScript(`({initialized:!!window.OCA?.Talk?.instance,hasDiscussion:!!document.querySelector('[aria-label="Conversation list"]')?.textContent.includes('Synthetic discussion'),actorUserId:window.OCA?.Talk?.instance?.actorStore?.userId,headUser:document.head.getAttribute('data-user'),authReads:window.__authReads,buttons:[...document.querySelectorAll('button')].map(b=>b.getAttribute('aria-label')||b.textContent).filter(Boolean).slice(0,15)})`)
		const hasEvent = await win.webContents.executeJavaScript("document.body.textContent.includes('Synthetic calendar event')")
		const result = { ...state, ...actions, hasEvent, errors, requests, scope: 'Complete packaged renderer with isolated synthetic account and local protocol; no real account/server accessed' }
		fs.writeFileSync(resultFile, JSON.stringify(result, null, 2))
		console.log(JSON.stringify({ initialized: state.initialized, hasDiscussion: state.hasDiscussion, userRecognized: state.actorUserId === user.id, ...actions, hasEvent, earlyAnonymousRead: state.authReads.some(read => read.value === null), errors }, null, 2))
		if (!state.initialized || !state.hasDiscussion || state.actorUserId !== user.id || !actions.captureModuleLoaded || !actions.createDialog || !actions.created || !hasEvent || errors.length || state.authReads.some(read => read.value === null)) process.exitCode = 1
	} catch (error) { console.error(error); process.exitCode = 1 }
	finally { clearTimeout(timeout); win?.destroy(); app.exit(process.exitCode || 0) }
})
