import { validReceipt } from '../core-protocol/ingress.mjs'

export async function postAction(url, action, params, signal) {
  const response = await fetch(url + '/' + action, {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params), signal: signal ?? AbortSignal.timeout(5000),
  })
  return response.ok ? response.json() : null
}

export const confirmedReceipt = receipt => receipt?.status === 'ok' &&
  receipt.retcode === 0 && validReceipt(receipt.data?.message_id)
