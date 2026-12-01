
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

const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

export const handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return reply(405, { error: 'Method not allowed' });
  }

  try {
    if ((event.body || '').length > 10000) {
      return reply(400, {
        error: 'Request too large'
      });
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

      const sendEmail = async (to, subject, text, label, html) => {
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
                text,
                ...(html ? { html } : {})
              })
            }
          );

          if (response.ok) {
            console.log(label, 'email sent:', number);
          } else {
            console.error(
              label,
              'email failed:',
              response.status
            );
          }

        } catch {
          console.error(label, 'email request failed');
        }
      };

      const dashboardUrl =
        'https://supabase.com/dashboard/project/lphamdhyulsgzedbeqae/editor';

      // OWNER EMAIL — PLAIN TEXT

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
${dashboardUrl}
`;

      // CUSTOMER EMAIL — PLAIN TEXT

      const customerMessage = `
SAN TELMO FOODS

Thank you for your order, ${p.name}!

Order number: ${number}

${orderDetails}

Total empanadas: ${totalQty}
Subtotal: $${total}

Method: ${method}
Requested date: ${p.date || 'To be arranged'}
${p.method === 'delivery' ? `Delivery address: ${p.address}` : ''}

Your order is pending confirmation.

We'll be in touch to confirm availability,
pickup or delivery, and payment details.

No upfront payment is required.

Stock your freezer. Bake whenever.

Instagram: @santelmofoods
Email: ${ORDER_EMAIL}
Phone: (347) 603-2838

https://santelmofoods.shop

BUENOS AIRES — NEW YORK
`;

      // SHARED ORDER TABLE

      const orderRows = flavors
        .map((flavor, i) => q[i] > 0 ? `
          <tr>
            <td style="padding:14px 0;border-bottom:1px solid #ddd;">
              ${escapeHtml(flavor)}
            </td>

            <td align="center" style="padding:14px 8px;border-bottom:1px solid #ddd;">
              ${q[i]}
            </td>

            <td align="right" style="padding:14px 0;border-bottom:1px solid #ddd;">
              $${(q[i] * 3.5).toFixed(2)}
            </td>
          </tr>
        ` : '')
        .join('');

      // SHARED HTML EMAIL DESIGN

      const buildEmail = (isOwner = false) => `
<!DOCTYPE html>
<html lang="en">

<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>San Telmo Foods</title>
</head>

<body style="margin:0;padding:0;background-color:#eeeeec;color:#111111;font-family:Arial,Helvetica,sans-serif;">

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">

<tr>
<td align="center" style="padding:24px 12px;">

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:580px;background:#ffffff;">

<!-- LOGO -->

<tr>
<td align="center" style="padding:35px 25px 20px;background-color:#ffffff;">

<img
src="https://san-telmo-foods.netlify.app/santelmologo.png"
alt="SAN TELMO FOODS"
width="360"
style="display:block;width:100%;max-width:360px;height:auto;margin:0 auto;"
>

<p style="font-size:10px;letter-spacing:3px;margin:18px 0 0;">
HOLIDAY BATCH 2026
</p>

</td>
</tr>

<!-- HEADER -->

<tr>
<td align="center" bgcolor="#111111" style="background-color:#111111;color:#ffffff;padding:13px;font-size:13px;font-weight:bold;letter-spacing:3px;">

${isOwner ? 'NEW CUSTOMER ORDER' : 'ORDER RECEIVED'}

</td>
</tr>

<!-- MAIN CONTENT -->

<tr>
<td style="padding:32px 28px;">

<h1 style="font-family:Georgia,serif;font-size:36px;font-weight:normal;line-height:1.15;margin:0 0 20px;text-align:center;">

${isOwner
  ? 'New order<br>received.'
  : 'Thank you<br>for your order.'
}

</h1>

${isOwner ? `

<p style="font-size:15px;line-height:1.7;text-align:center;">
A new order has been placed through your online shop.
</p>

` : `

<p style="font-size:15px;line-height:1.7;">
Hi ${escapeHtml(p.name)},
</p>

<p style="font-size:15px;line-height:1.7;">
A little taste of Buenos Aires is coming your way.
We've received your order and will be in touch shortly
to confirm the details.
</p>

`}

<!-- ORDER NUMBER -->

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:28px;border-top:2px solid #111111;border-bottom:1px solid #111111;">

<tr>

<td style="padding:14px 0;font-weight:bold;font-size:12px;letter-spacing:1px;">
ORDER NUMBER
</td>

<td align="right" style="font-size:16px;font-weight:bold;">
${escapeHtml(number)}
</td>

</tr>

</table>

<!-- CUSTOMER DETAILS — OWNER ONLY -->

${isOwner ? `

<div style="background-color:#f3f3f0;padding:20px;margin-top:24px;">

<p style="font-size:12px;font-weight:bold;letter-spacing:2px;margin:0 0 15px;">
CUSTOMER DETAILS
</p>

<p style="font-size:16px;font-weight:bold;margin:0 0 12px;">
${escapeHtml(p.name)}
</p>

<p style="font-size:14px;line-height:1.8;margin:0;overflow-wrap:anywhere;">

<strong>Phone:</strong>
${escapeHtml(p.phone)}
<br>

<strong>Email:</strong>
${escapeHtml(p.email || 'Not provided')}

</p>

</div>

` : ''}

<!-- ORDER ITEMS -->

<table width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;margin-top:26px;">

<thead>

<tr style="font-size:10px;letter-spacing:1px;">

<th align="left" style="padding-bottom:12px;">
FLAVOR
</th>

<th align="center" style="padding-bottom:12px;">
QTY
</th>

<th align="right" style="padding-bottom:12px;">
PRICE
</th>

</tr>

</thead>

<tbody>

${orderRows}

</tbody>

</table>

<!-- SUBTOTAL -->

<table role="presentation" width="100%" cellspacing="0" cellpadding="0">

<tr>

<td style="padding:20px 0;font-size:13px;">

${totalQty} empanadas
<br>
<span style="font-size:11px;color:#666666;">
SUBTOTAL
</span>

</td>

<td align="right" style="padding:20px 0;font-size:28px;font-weight:bold;">
$${total}
</td>

</tr>

</table>

<!-- FULFILLMENT -->

<div style="border-top:2px solid #111111;padding-top:20px;">

<p style="font-weight:bold;font-size:12px;letter-spacing:2px;">
ORDER DETAILS
</p>

<p style="font-size:14px;line-height:1.8;overflow-wrap:anywhere;">

<strong>Method:</strong> ${method}
<br>

<strong>Requested date:</strong>
${escapeHtml(p.date || 'To be arranged')}
<br>

${p.method === 'delivery' ? `
<strong>Address:</strong> ${escapeHtml(p.address)}
<br>
` : ''}

<strong>Status:</strong> Pending confirmation
<br>

<strong>Payment:</strong> Pending

</p>

</div>

<!-- CUSTOMER NOTES — OWNER ONLY -->

${isOwner ? `

<div style="border-top:1px solid #dddddd;padding-top:15px;margin-top:20px;">

<p style="font-weight:bold;font-size:12px;letter-spacing:2px;">
CUSTOMER NOTES
</p>

<p style="font-size:14px;line-height:1.7;overflow-wrap:anywhere;">
${escapeHtml(p.notes || 'None').replace(/\r?\n/g, '<br>')}
</p>

</div>

` : ''}

<!-- NEXT STEPS -->

<div style="background-color:#f3f3f0;padding:18px;margin-top:22px;">

<p style="font-size:13px;line-height:1.7;margin:0;">

${isOwner ? `
Please contact the customer to confirm availability,
pickup or delivery arrangements, and payment details.
` : `
We'll contact you to confirm availability,
pickup or delivery arrangements, and payment details.
No upfront payment is required.
`}

</p>

</div>

<!-- ADMIN BUTTON — OWNER ONLY -->

${isOwner ? `

<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:22px;">

<tr>
<td align="center" bgcolor="#111111" style="background-color:#111111;padding:16px;">

<a href="${dashboardUrl}"
style="display:block;color:#ffffff;text-decoration:none;font-size:13px;font-weight:bold;letter-spacing:2px;">

MANAGE ORDERS

</a>

</td>
</tr>

</table>

` : ''}

</td>
</tr>

<!-- BRAND BANNER -->

<tr>
<td align="center" bgcolor="#111111" style="background-color:#111111;color:#ffffff;padding:28px 15px;">

<p style="font-size:10px;font-weight:bold;letter-spacing:2px;margin:0 0 16px;">

FROZEN &amp; READY TO BAKE

</p>

<p style="font-family:Georgia,serif;font-size:26px;margin:0;line-height:1.3;">

Stock your freezer.<br>

<strong><em>Bake whenever.</em></strong>

</p>

</td>
</tr>

<!-- FOOTER -->

<tr>
<td align="center" style="padding:30px 20px;">

<p style="font-size:12px;line-height:1.8;">

Handmade in small batches.<br>
Inspired by Buenos Aires. Made in Brooklyn.

</p>

<p style="font-size:13px;line-height:1.8;">

<a href="https://www.instagram.com/santelmofoods/"
style="color:#111111;font-weight:bold;">
@santelmofoods
</a>

<br>

<a href="mailto:${escapeHtml(ORDER_EMAIL)}"
style="color:#111111;">
${escapeHtml(ORDER_EMAIL)}
</a>

<br>

(347) 603-2838

</p>

<p>

<a href="https://santelmofoods.shop"
style="color:#111111;font-size:12px;">
santelmofoods.shop
</a>

</p>

<div style="border-top:1px solid #111111;margin:25px auto 0;padding-top:20px;font-size:11px;letter-spacing:2px;">

BUENOS AIRES — NEW YORK

</div>

</td>
</tr>

</table>

</td>
</tr>

</table>

</body>
</html>
`;

      // GENERATE BOTH HTML EMAILS

      const ownerHtml = buildEmail(true);
      const customerHtml = buildEmail(false);

      // SEND OWNER EMAIL

      const emails = [
        sendEmail(
          ORDER_EMAIL,
          `New order ${number} — $${total}`,
          ownerMessage,
          'Owner',
          ownerHtml
        )
      ];

      // SEND CUSTOMER EMAIL

      const customerEmail = p.email.trim();

      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {

        emails.push(
          sendEmail(
            customerEmail,
            `San Telmo Foods — Order ${number}`,
            customerMessage,
            'Customer',
            customerHtml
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
