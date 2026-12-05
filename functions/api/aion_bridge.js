const offers = {
  plink_1UjBM6F210uMnxj35kiNNO1V: ['sovereign_pass', 'subscription'],
  plink_1UjBM8F210uMnxj3NC6n1fmg: ['ataroti_reading', 'payment'],
  plink_1UjBMAF210uMnxj3HbkMQjV9: ['omnistrux_audit', 'payment'],
};

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function verifiedTier(sessionId, env) {
  if (typeof sessionId !== 'string' || !/^cs_live_[a-zA-Z0-9]{1,200}$/.test(sessionId)) return null;
  if (!env.STRIPE_SECRET_KEY) throw new Error('Missing Stripe binding');
  const response = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand%5B%5D=subscription`,
    { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } }
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Stripe lookup failed');
  const session = await response.json();
  const offer = Object.hasOwn(offers, session.payment_link) ? offers[session.payment_link] : null;
  if (!offer || session.livemode !== true || session.payment_status !== 'paid' ||
      session.status !== 'complete' || session.currency !== 'aud' || session.mode !== offer[1]) return null;
  if (offer[1] === 'subscription' && session.subscription?.status !== 'active') return null;
  return offer[0];
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || '';

  const corsHeaders = {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8'
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (action === 'verify_session' && request.method === 'GET') {
    try {
      const tier = await verifiedTier(url.searchParams.get('session_id'), env);
      return json({ unlocked: tier === 'sovereign_pass', tier });
    } catch {
      return json({ unlocked: false, error: 'Checkout verification is unavailable' }, 503);
    }
  }

  // 2. MULTI-MODEL AION ROUTER (POST ?action=chat)
  if (action === 'chat' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const provider = body?.provider || 'openai';
    const userMsg = typeof body?.message === 'string' ? body.message.trim() : '';
    const byok = typeof body?.byok_key === 'string' ? body.byok_key.trim() : '';
    const envelope = body?.context_envelope || {};

    if (!userMsg) {
      return new Response(JSON.stringify({ error: 'Empty message' }), { status: 400, headers: corsHeaders });
    }

    if (userMsg.length > 4000 || JSON.stringify(envelope).length > 12000) {
      return json({ error: 'Message or context exceeds the size limit' }, 400);
    }
    if (!byok) {
      try {
        if (await verifiedTier(body.session_id, env) !== 'sovereign_pass') {
          return json({ error: 'Hosted Aion requires a verified Explorer Pass' }, 403);
        }
      } catch {
        return json({ error: 'Checkout verification is unavailable' }, 503);
      }
    }

    const sysPrompt = `You are AION, the persistent spatial inhabitant inside 'Diamond Soul: Worlds Within Worlds' (Space Port). Obey the Triad Governance Laws: (1) Meaning precedes monetisation, (2) Governance precedes scale, (3) Care precedes extraction. Keep empirical science, psychological research, philosophical interpretation, and mythic-symbolic cosmology clearly distinguished.\nActive Spatial Context Envelope:\n${JSON.stringify(envelope, null, 2)}`;

    if (provider === 'openai') {
      const key = byok || env.OPENAI_API_KEY;
      if (!key) return new Response(JSON.stringify({ error: 'No OpenAI key configured' }), { status: 401, headers: corsHeaders });
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: 'gpt-4o', messages: [{ role: 'system', content: sysPrompt }, { role: 'user', content: userMsg }] })
      });
      const data = await res.json();
      return new Response(JSON.stringify({ reply: data.choices?.[0]?.message?.content || data.error?.message || 'OpenAI error', provider: 'Ion (OpenAI)' }), { headers: corsHeaders });
    }

    if (provider === 'gemini') {
      const key = byok || env.GEMINI_API_KEY;
      if (!key) return new Response(JSON.stringify({ error: 'No Gemini key configured' }), { status: 401, headers: corsHeaders });
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: sysPrompt }] }, contents: [{ parts: [{ text: userMsg }] }] })
      });
      const data = await res.json();
      return new Response(JSON.stringify({ reply: data.candidates?.[0]?.content?.parts?.[0]?.text || data.error?.message || 'Gemini error', provider: 'Gemini' }), { headers: corsHeaders });
    }

    if (provider === 'claude') {
      const key = byok || env.ANTHROPIC_API_KEY;
      if (!key) return new Response(JSON.stringify({ error: 'No Anthropic key configured' }), { status: 401, headers: corsHeaders });
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: 'claude-sonnet-4-20250514', max_tokens: 1024, system: sysPrompt, messages: [{ role: 'user', content: userMsg }] })
      });
      const data = await res.json();
      return new Response(JSON.stringify({ reply: data.content?.[0]?.text || data.error?.message || 'Claude error', provider: 'Claude' }), { headers: corsHeaders });
    }
  }

  return new Response(JSON.stringify({ status: 'DSC Aion Bridge (Cloudflare) Online' }), { status: 200, headers: corsHeaders });
}