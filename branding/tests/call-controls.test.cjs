/* SPDX-FileCopyrightText: 2026 MSHost contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const esbuild = require('esbuild')
const { parse, compileTemplate } = require('@vue/compiler-sfc')
const Vue = require('vue')

test('unload from the home page leaves the active call room and closes signaling', () => {
	const ts = require('typescript')
	const source = parse(fs.readFileSync(path.join(__dirname, '../../spreed/src/App.vue'), 'utf8')).descriptor.script.content
	const ast = ts.createSourceFile('App.js', source, ts.ScriptTarget.Latest, true)
	let callback
	function visit(node) { if (ts.isCallExpression(node) && node.expression.getText(ast) === 'window.addEventListener' && node.arguments[0]?.text === 'unload') callback = node.arguments[1].getText(ast); ts.forEachChild(node, visit) }
	visit(ast)
	assert(callback)
	const leaves = []; let closed = 0
	const handler = new Function('SessionStorage', 'signalingKill', 'leaveConversationSync', 'activeCallState', 'console', `return (${callback})`).call({ token: '', isLeavingAfterSessionIssue: false }, { removeItem() {} }, () => closed++, token => leaves.push(token), { token: 'call-a' }, { info() {} })
	handler()
	assert.deepEqual(leaves, ['call-a'])
	assert.equal(closed, 1)
})

test('explicit Quit overrides unload vetoes while ordinary window close keeps its veto', () => {
	const app = new EventEmitter()
	const exports = {}
	new Function('require', 'module', 'exports', fs.readFileSync(path.join(__dirname, '../../src/app/app.tray.js'), 'utf8'))(name => name === 'electron' ? { app } : name.includes('icons.utils') ? {} : require(name), { exports }, exports)
	const contents = new EventEmitter()
	app.emit('web-contents-created', {}, contents)
	let prevented = 0
	contents.emit('will-prevent-unload', { preventDefault() { prevented++ } })
	assert.equal(prevented, 0)
	app.emit('before-quit')
	contents.emit('will-prevent-unload', { preventDefault() { prevented++ } })
	assert.equal(prevented, 1, 'Quit must ignore open call/dialog beforeunload veto')
})

test('active share icon stops sharing directly, independently of hidden preview or menu boundaries', () => {
	const file = path.join(__dirname, '../../spreed/src/components/TopBar/TopBarMediaControls.vue')
	const descriptor = parse(fs.readFileSync(file, 'utf8')).descriptor
	const button = { inheritAttrs: false, setup(_props, { attrs }) { return () => Vue.h('button', attrs) } }
	const invisible = { render: () => null }
	const dependency = name => {
		if (name === 'vue') return Vue
		if (name === '@nextcloud/l10n') return { t: (_app, text) => text }
		if (name.includes('useIsInCall')) return { useIsInCall: () => Vue.ref(true) }
		if (name.includes('constants.ts')) return { PARTICIPANT: { PERMISSIONS: { PUBLISH_SCREEN: 1 } } }
		if (name.includes('browserCheck')) return { supportsScreenSharing: true }
		if (name.includes('PeerConnectionAnalyzer')) return { CONNECTION_QUALITY: {} }
		if (name.endsWith('/webrtc/index.js')) return { callAnalyzer: null }
		if (name === '@nextcloud/event-bus') return { emit() {} }
		if (name === '@nextcloud/dialogs') return { showMessage() {} }
		return { __esModule: true, default: /NcButton$|NcActions$/.test(name) ? button : invisible }
	}
	function evaluate(source) { const mod = { exports: {} }; new Function('require', 'module', 'exports', esbuild.transformSync(source, { format: 'cjs' }).code)(dependency, mod, mod.exports); return mod.exports }
	const component = evaluate(descriptor.script.content).default
	component.render = evaluate(compileTemplate({ source: descriptor.template.content, filename: file, id: 'share-controls' }).code).render
	const node = type => ({ type, children: [], props: {}, parent: null })
	const renderer = Vue.createRenderer({ createElement: node, createText: text => ({ ...node('text'), text }), createComment: text => ({ ...node('comment'), text }), setText: (el, text) => { el.text = text }, setElementText: (el, text) => { el.text = text }, parentNode: el => el.parent, nextSibling: () => null, patchProp: (el, key, _old, value) => { el.props[key] = value }, insert: (el, parent) => { parent.children.push(el); el.parent = parent }, remove() {} })
	const previous = global.document
	global.document = { querySelector: () => null }
	let stops = 0
	const model = { attributes: { localScreen: {} }, stopSharingScreen() { stops++ } }
	const root = node('root')
	const app = renderer.createApp(component, { token: 'a', model, localCallParticipantModel: { attributes: {} } })
	app.config.globalProperties.$store = { getters: { conversation: () => ({ permissions: 1 }) } }
	try {
		app.mount(root)
		function find(el) { if (el.props.id === 'screensharing-button') return el; for (const child of el.children) { const found = find(child); if (found) return found } }
		const control = find(root)
		assert(control, 'active share control exists')
		control.props.onClick?.({ stopPropagation() {} })
		assert.equal(stops, 1, 'clicking active share icon must stop the capture without opening a menu')
	} finally { app.unmount(); global.document = previous }
})
