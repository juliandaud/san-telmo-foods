
const reply = (statusCode, data) => ({
  statusCode,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store'
  },
  body: JSON.stringify(data)
});

export const handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return reply(405, { error: 'Method not allowed' });
  }

  try {
    if ((event.body || '').length > 10000) {
      return reply(400, { error: 'Request too large' });
    }

    const p = JSON.parse(event.body || '{}');
    const q = p.quantities;
    const s = (x, max) => typeof x === 'string' && x.length <= max;

    if (
      !Array.isArray(q) ||
      q.length !== 5 ||
      !q.every(x => Number.isInteger(x) && x >= 0 && x <= 500) ||
      q.reduce((a, b) => a + b, 0) < 10 ||
      !s(p.name, 100) ||
      !p.name.trim() ||
      !s(p.phone, 40) ||
      !p.phone.trim() ||
      !s(p.email, 150) ||
      !s(p.address, 250) ||
      !s(p.notes, 500) ||
      !s(p.date, 10) ||
      !['pickup', 'delivery'].includes(p.method) ||
      (p.method === 'delivery' && !p.address.trim()) ||
      typeof p.key !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.key)
    ) {
      return reply(400, {
        error: 'Please check your order and contact details.'
      });
    }

    const {
      SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY,
      RESEND_API_KEY,
      ORDER_EMAIL,
      FROM_EMAIL
    } = process.env;

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error('Missing Supabase environment variables');
      return reply(503, {
        error: 'Ordering is not configured yet.'
      });
    }

    const url = SUPABASE_URL.trim().replace(/\/+$/, '');
    const key = SUPABASE_SERVICE_ROLE_KEY.trim();

    const headers = {
      'Content-Type': 'application/json',
      apikey: key
    };

    const r = await fetch(
      `${url}/rest/v1/rpc/create_order`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          p_key: p.key,
          p_name: p.name,
          p_phone: p.phone,
          p_email: p.email,
          p_method: p.method,
          p_address: p.method === 'delivery' ? p.address : '',
          p_date: p.date || null,
          p_notes: p.notes,
          p_quantities: q
        })
      }
    );

    if (!r.ok) {
      console.error('Order database error', r.status);
      return reply(503, {
        error: 'Could not save your order. Please retry.'
      });
    }

    const data = await r.json();
    const number = 'ST-' + String(data.id).padStart(4, '0');

    if (RESEND_API_KEY && ORDER_EMAIL && FROM_EMAIL && data.created) {
      try {
        const flavors = [
          'Beef',
          'Chicken',
          'Corn & Cheese',
          'Mushroom, Zucchini & Cheese',
          'Lentil (Vegan)'
        ];

        const email = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${RESEND_API_KEY}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            from: FROM_EMAIL,
            to: [ORDER_EMAIL],
            subject: `New San Telmo order ${number}`,
            text: [
              number,
              p.name,
              p.phone,
              p.email,
              p.method,
              p.address,
              p.date,
              p.notes,
              ...flavors.map((f, i) => `${f}: ${q[i]}`),
              `Subtotal: $${(q.reduce((a, b) => a + b, 0) * 3.5).toFixed(2)}`
            ].join('\n')
          })
        });

        if (!email.ok) {
          console.error('Notification failed', email.status);
        }
      } catch {
        console.error('Notification failed');
      }
    }

    return reply(200, { number });

  } catch (e) {
    console.error(
      'Order error',
      e.name,
      e.cause?.code || 'No cause code'
    );

    return reply(503, {
      error: 'Could not submit your order. Please retry.'
    });
  }
};
