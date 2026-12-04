export function normalizeWhatsAppRecipient(phone) {
  let number = phone.trim().replace(/[\s().-]/g, '');
  if (/^0[1-9]\d{7,8}$/.test(number)) number = '+972' + number.slice(1);
  else if (number.startsWith('00')) number = '+' + number.slice(2);
  else if (/^972[1-9]\d{7,8}$/.test(number)) number = '+' + number;
  if (!/^\+[1-9]\d{7,14}$/.test(number)) throw new Error('WHATSAPP_RECIPIENT');
  return number.slice(1);
}

export function whatsappContractMessage(contract, token) {
  const text = value => ({ type: 'text', text: value });
  if (!/^[a-f0-9]{64}$/.test(token) || !/^\d{4}-\d{2}-\d{2}$/.test(contract.date)) {
    throw new Error('WHATSAPP_TEMPLATE_INPUT');
  }
  return {
    messaging_product: 'whatsapp',
    to: normalizeWhatsAppRecipient(contract.phone),
    type: 'template',
    template: {
      name: 'dj_tamano_contract',
      language: { code: 'he' },
      components: [
        { type: 'body', parameters: [text(contract.names.trim().replace(/\s+/g, ' ')), text(contract.date.split('-').reverse().join('/'))] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [text(token)] },
      ],
    },
  };
}

// The CRM passes dryRun explicitly while live delivery is disabled.
export async function sendWhatsAppContract(message, { dryRun = true, fetcher = fetch } = {}) {
  if (dryRun) return { simulated: true };
  const { WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_GRAPH_API_VERSION } = process.env;
  if (!WHATSAPP_ACCESS_TOKEN?.trim() || !/^\d+$/.test(WHATSAPP_PHONE_NUMBER_ID ?? '') ||
      !/^v\d+\.\d+$/.test(WHATSAPP_GRAPH_API_VERSION ?? '')) throw new Error('WHATSAPP_CONFIGURATION');
  const response = await fetcher(
    `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}/${WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(10000),
      redirect: 'error',
    },
  );
  if (!response.ok) throw new Error('WHATSAPP_SEND_FAILED');
  const data = await response.json();
  if (!data.messages?.[0]?.id) throw new Error('WHATSAPP_SEND_FAILED');
  return { messageId: data.messages[0].id };
}
