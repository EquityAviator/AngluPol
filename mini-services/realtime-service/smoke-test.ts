/**
 * Dependency-free smoke test for the realtime-service.
 * Connects as a raw engine.io websocket client and verifies the fail-closed
 * auth path with bogus tokens (the Next.js internal auth endpoint decides).
 *
 *   bun smoke-test.ts
 *
 * Expected: monitor:join -> error, mirror:publish -> mirror:rejected(unauthorized)
 */
const ws = new WebSocket('ws://127.0.0.1:3003/?EIO=4&transport=websocket')
let nsConnected = false
let sawJoinError = false
let sawPublishRejected = false

const timeout = setTimeout(() => {
  console.log('SMOKE:FAIL timeout')
  process.exit(1)
}, 20000)

function send(frame: string): void {
  console.log('>>', frame)
  ws.send(frame)
}

function finish(): void {
  clearTimeout(timeout)
  const pass = sawJoinError && sawPublishRejected
  console.log(pass ? 'SMOKE:PASS fail-closed auth verified' : 'SMOKE:FAIL unexpected behavior')
  ws.close()
  process.exit(pass ? 0 : 1)
}

ws.onmessage = (ev: MessageEvent) => {
  const data = typeof ev.data === 'string' ? ev.data : '(binary)'
  console.log('<<', data)
  if (data.startsWith('0{')) {
    send('40') // connect to default namespace
  } else if (data.startsWith('40')) {
    if (!nsConnected) {
      nsConnected = true
      send('42["monitor:join",{"teacherToken":"smoke-bogus-teacher-token","sessionId":"smoke-session-1"}]')
    }
  } else if (data.startsWith('42')) {
    try {
      const packet = JSON.parse(data.slice(2)) as [string, unknown]
      const [event, payload] = packet
      if (event === 'error') {
        sawJoinError = true
        console.log('SMOKE: monitor:join error ->', JSON.stringify(payload))
        send('42["mirror:publish",{"token":"smoke-bogus-student-token","sessionId":"smoke-session-1","activityType":"vocab-quiz","version":1,"state":{"currentItem":0}}]')
      } else if (event === 'mirror:rejected') {
        sawPublishRejected = true
        console.log('SMOKE: mirror:publish rejected ->', JSON.stringify(payload))
        finish()
      } else if (event === 'mirror:snapshot') {
        console.log('SMOKE: unexpected snapshot (auth endpoint may have accepted a bogus token!)')
        finish()
      }
    } catch {
      console.log('SMOKE: unparseable event frame')
    }
  }
}

ws.onopen = () => console.log('ws open')
ws.onerror = (e) => console.log('ws error', String(e))
ws.onclose = () => console.log('ws closed')
