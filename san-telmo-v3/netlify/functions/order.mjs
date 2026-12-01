
const reply = (statusCode, data) => ({
  statusCode,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store'
  },
  body: JSON.stringify(data)
});

const flavors = [
  'Beef',
  'Chicken',
  'Corn & Cheese',
  'Mushroom, Zucchini & Cheese',
  'Lentil (Vegan)'
];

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
      return reply(503, {
        error: 'Ordering is not configured yet.'
      });
    }

    const url = SUPABASE_URL.trim().replace(/\/+$/, '');
    const key = SUPABASE_SERVICE_ROLE_KEY.trim();

    const r = await fetch(
      `${url}/rest/v1/rpc/create_order`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: key
        },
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
      console.error('Database error:', r.status);

      return reply(503, {
        error: 'Could not save your order. Please retry.'
      });
    }

    const data = await r.json();

    if (!data || !data.id) {
      return reply(503, {
        error: 'Could not confirm your order. Please retry.'
      });
    }

    const number = 'ST-' + String(data.id).padStart(4, '0');

    const totalQty = q.reduce((a, b) => a + b, 0);
    const total = (totalQty * 3.5).toFixed(2);

    const orderDetails = flavors
      .map((flavor, i) =>
        q[i] > 0
          ? `${q[i]} x ${flavor} — $${(q[i] * 3.5).toFixed(2)}`
          : null
      )
      .filter(Boolean)
      .join('\n');

    const method = p.method === 'delivery'
      ? 'Local delivery'
      : 'Local pickup';

    console.log('Order saved:', number);

    if (
      RESEND_API_KEY &&
      ORDER_EMAIL &&
      FROM_EMAIL &&
      data.created
    ) {
      const sendEmail = async (to, subject, text, label) => {
        try {
          const response = await fetch(
            'https://api.resend.com/emails',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${RESEND_API_KEY.trim()}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                from: FROM_EMAIL,
                to: [to],
                reply_to: ORDER_EMAIL,
                subject,
                text
              })
            }
          );

          if (response.ok) {
            console.log(label, 'email sent:', number);
          } else {
            console.error(label, 'email failed:', response.status);
          }
        } catch {
          console.error(label, 'email request failed');
        }
      };

      // EMAIL TO SAN TELMO FOODS

      const ownerMessage = `
SAN TELMO FOODS
HOLIDAY BATCH 2026

NEW ORDER: ${number}

CUSTOMER DETAILS

Name: ${p.name}
Phone: ${p.phone}
Email: ${p.email || 'Not provided'}

ORDER DETAILS

${orderDetails}

Total empanadas: ${totalQty}
Subtotal: $${total}

FULFILLMENT

Method: ${method}
Address: ${p.method === 'delivery' ? p.address : 'Local pickup'}
Requested date: ${p.date || 'To be arranged'}
Notes: ${p.notes || 'None'}

Status: Pending confirmation
Payment: Pending

Manage orders:
https://supabase.com/dashboard/project/lphamdhyulsgzedbeqae/editor
`;

      // EMAIL TO CUSTOMER

      const customerMessage = `
SAN TELMO FOODS
HOLIDAY BATCH 2026

Thank you for your order, ${p.name}!

Your order number is ${number}.

ORDER SUMMARY

${orderDetails}

Total empanadas: ${totalQty}
Subtotal: $${total}

Method: ${method}
Requested date: ${p.date || 'To be arranged'}
${p.method === 'delivery' ? `Delivery address: ${p.address}` : ''}

STATUS: PENDING CONFIRMATION

We have received your order request and will contact you to confirm availability, pickup or delivery arrangements, and payment details.

No upfront payment is required.

Thank you for supporting our small local business!

Stock your freezer. Bake whenever.

SAN TELMO FOODS

Instagram: @santelmofoods
Email: santelmofoods@gmail.com
Phone: (347) 603-2838

https://santelmofoods.shop

BUENOS AIRES — NEW YORK
`;

      const emails = [
        sendEmail(
          ORDER_EMAIL,
          `New order ${number} — $${total}`,
          ownerMessage,
          'Owner'
        )
      ];

      const customerEmail = p.email.trim();

      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
        emails.push(
          sendEmail(
            customerEmail,
            `Order received ${number} — San Telmo Foods`,
            customerMessage,
            'Customer'
          )
        );
      }

      await Promise.allSettled(emails);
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
